/**
 * Products Service (`products` collection).
 *
 * Enforces:
 * - Business membership + `products:create`/`products:update` permissions
 * - Ownership verification (business can only modify its own products)
 * - MOQ <= availableQuantity validation
 * - Never mutates confirmed order price snapshots when product prices change!
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { MeasurementUnit, ProductCategory, StakeholderRole } from '../../types';
import type { ListingStatus, ProductDoc } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { recordAuditLog } from './auditService';

export interface CreateProductInput {
  actorUserId: string;
  businessId: string;
  businessName: string;
  ownerRole: StakeholderRole;
  productName: string;
  category: ProductCategory | string;
  description?: string | null;
  price: number;
  unit: MeasurementUnit | string;
  availableQuantity: number;
  MOQ: number;
  dispatchTime: number | string;
  locationCity?: string;
  locationState?: string;
  sku?: string;
  additionalInfo?: string | null;
  specifications?: string | null;
  packaging?: string | null;
  storageConditions?: string | null;
  certifications?: string | null;
}

export async function createProduct(input: CreateProductInput): Promise<ProductDoc> {
  await verifyBusinessMembership(input.actorUserId, input.businessId, 'products:create');

  if (!Number.isFinite(input.price) || input.price <= 0) {
    throw new Error('Product price must be greater than zero.');
  }
  if (!Number.isFinite(input.availableQuantity) || input.availableQuantity < 0) {
    throw new Error('Available quantity cannot be negative.');
  }
  if (!Number.isFinite(input.MOQ) || input.MOQ <= 0) {
    throw new Error('MOQ must be greater than zero.');
  }
  if (input.MOQ > input.availableQuantity) {
    throw new Error('MOQ cannot exceed available quantity.');
  }

  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.PRODUCTS));
  const now = serverTimestamp() as unknown as ProductDoc['createdAt'];

  const product: ProductDoc = {
    productId: ref.id,
    businessId: input.businessId,
    ownerId: input.actorUserId,
    businessName: input.businessName,
    ownerRole: input.ownerRole,
    productName: input.productName.trim(),
    category: input.category,
    description: input.description?.trim() || null,
    price: input.price,
    unit: input.unit,
    availableQuantity: input.availableQuantity,
    reservedQuantity: 0,
    physicalQuantity: input.availableQuantity,
    MOQ: input.MOQ,
    dispatchTime: input.dispatchTime,
    listingStatus: input.availableQuantity > 0 ? 'active' : 'out_of_stock',
    sku:
      input.sku ||
      `${input.productName.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`,
    locationCity: input.locationCity ?? '',
    locationState: input.locationState ?? '',
    additionalInfo: input.additionalInfo ?? null,
    specifications: input.specifications ?? null,
    packaging: input.packaging ?? null,
    storageConditions: input.storageConditions ?? null,
    certifications: input.certifications ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(product));
  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorBusinessId: input.businessId,
    action: 'product.create',
    relatedCollection: COLLECTIONS.PRODUCTS,
    relatedDocumentId: product.productId,
    newValues: {
      productName: product.productName,
      price: product.price,
      availableQuantity: product.availableQuantity,
      MOQ: product.MOQ,
    },
  }).catch(() => {});

  return product;
}

export async function getProductById(productId: string): Promise<ProductDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.PRODUCTS, productId));
  return snap.exists() ? (snap.data() as ProductDoc) : null;
}

export async function getProductsByBusiness(businessId: string): Promise<ProductDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.PRODUCTS),
    where('businessId', '==', businessId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as ProductDoc);
}

export async function updateProduct(params: {
  actorUserId: string;
  businessId: string;
  productId: string;
  patch: Partial<{
    productName: string;
    category: string;
    description: string | null;
    price: number;
    unit: string;
    availableQuantity: number;
    MOQ: number;
    dispatchTime: number | string;
    listingStatus: ListingStatus;
    additionalInfo: string | null;
    specifications: string | null;
    packaging: string | null;
    storageConditions: string | null;
    certifications: string | null;
  }>;
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'products:update');
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.PRODUCTS, params.productId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Product not found.');

  const existing = snap.data() as ProductDoc;
  if (existing.businessId !== params.businessId) {
    throw new Error('Permission denied: cannot modify another business product.');
  }

  const nextAvailable = params.patch.availableQuantity ?? existing.availableQuantity;
  const nextMoq = params.patch.MOQ ?? existing.MOQ;
  const nextPrice = params.patch.price ?? existing.price;

  if (nextPrice <= 0) throw new Error('Price must be greater than zero.');
  if (nextAvailable < 0) throw new Error('Available quantity cannot be negative.');
  if (nextMoq > nextAvailable && nextAvailable > 0) {
    throw new Error(`MOQ (${nextMoq}) cannot exceed available quantity (${nextAvailable}).`);
  }

  const nextPhysical =
    params.patch.availableQuantity !== undefined
      ? Math.max(existing.reservedQuantity, nextAvailable + existing.reservedQuantity)
      : existing.physicalQuantity ?? existing.availableQuantity + existing.reservedQuantity;

  const nextStatus: ListingStatus =
    params.patch.listingStatus ?? (nextAvailable > 0 ? 'active' : 'out_of_stock');

  // IMPORTANT: Never mutate existing confirmed order price snapshots!
  await updateDoc(
    ref,
    stripUndefined({
      ...params.patch,
      availableQuantity: nextAvailable,
      physicalQuantity: nextPhysical,
      listingStatus: nextStatus,
      updatedAt: serverTimestamp(),
    })
  );

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.businessId,
    action: 'product.update',
    relatedCollection: COLLECTIONS.PRODUCTS,
    relatedDocumentId: params.productId,
    previousValues: {
      price: existing.price,
      availableQuantity: existing.availableQuantity,
      MOQ: existing.MOQ,
    },
    newValues: params.patch as Record<string, unknown>,
  }).catch(() => {});
}

export function subscribeToMarketplaceProducts(
  onData: (items: ProductDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.PRODUCTS),
    where('listingStatus', 'in', ['active', 'out_of_stock'])
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as ProductDoc)),
    (err) => onError?.(err)
  );
}
