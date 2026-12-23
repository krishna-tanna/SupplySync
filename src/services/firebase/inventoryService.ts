/**
 * Inventory Service (`inventory` collection) with Firestore transactions.
 *
 * Logical uniqueness: doc ID = `${businessId}__${warehouseId}__${productId}`
 *
 * Inventory rules enforced atomically via `runTransaction`:
 *   - Initial stock: 5,000 kg
 *   - Confirmed order: 500 kg -> reserved/deducted safely -> 4,500 kg available
 *   - Add stock: +1,000 kg -> 5,500 kg total (ALWAYS adds, never overwrites!)
 *   - Never allows negative stock or overselling under concurrent requests.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { MeasurementUnit, ProductCategory } from '../../types';
import type { InventoryDoc, ProductDoc } from '../../types/firestore';
import { COLLECTIONS, inventoryDocId, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { recordAuditLog } from './auditService';

export async function upsertOpeningInventory(input: {
  actorUserId: string;
  businessId: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  sku: string;
  category: ProductCategory | string;
  quantity: number;
  unit: MeasurementUnit | string;
  unitCost: number;
  batchCode?: string;
}): Promise<InventoryDoc> {
  await verifyBusinessMembership(input.actorUserId, input.businessId, 'inventory:write');
  if (input.quantity < 0) throw new Error('Opening quantity cannot be negative.');

  const db = getFirebaseDb();
  const id = inventoryDocId(input.businessId, input.warehouseId, input.productId);
  const ref = doc(db, COLLECTIONS.INVENTORY, id);

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) {
      throw new Error(
        `Duplicate inventory record rejected for business/warehouse/product (${id}). Use addInventoryStock instead.`
      );
    }
    const payload: InventoryDoc = {
      inventoryId: id,
      businessId: input.businessId,
      warehouseId: input.warehouseId,
      productId: input.productId,
      currentQuantity: input.quantity,
      reservedQuantity: 0,
      availableQuantity: input.quantity,
      unit: input.unit,
      productName: input.productName,
      sku: input.sku,
      category: input.category,
      warehouseName: input.warehouseName,
      incomingStock: 0,
      outgoingStock: 0,
      reorderLevel: Math.max(10, Math.round(input.quantity * 0.25)),
      safetyStock: Math.max(5, Math.round(input.quantity * 0.15)),
      unitCost: input.unitCost,
      batches: input.batchCode
        ? [
            {
              id: `bat-${Date.now().toString(36)}`,
              batchCode: input.batchCode,
              productName: input.productName,
              quantity: input.quantity,
              unit: input.unit as MeasurementUnit,
              manufacturedDate: new Date().toISOString().split('T')[0],
              qualityGrade: 'Standard',
              warehouseId: input.warehouseId,
              status: 'available',
            },
          ]
        : [],
      lastUpdatedAt: serverTimestamp() as unknown as InventoryDoc['lastUpdatedAt'],
    };
    tx.set(ref, stripUndefined(payload));
    return payload;
  });

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorBusinessId: input.businessId,
    action: 'inventory.create_opening',
    relatedCollection: COLLECTIONS.INVENTORY,
    relatedDocumentId: id,
    newValues: { currentQuantity: input.quantity, unit: input.unit },
  }).catch(() => {});

  return result;
}

/**
 * Transaction-safe stock addition (e.g., 4,500 + 1,000 = 5,500 kg).
 * Syncs the corresponding `products` document marketplace availability atomically.
 */
export async function addInventoryStock(params: {
  actorUserId: string;
  businessId: string;
  inventoryId: string;
  quantityToAdd: number;
  note?: string;
  batchCode?: string;
}): Promise<{ previousQuantity: number; newQuantity: number; newAvailable: number }> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'inventory:write');
  if (!Number.isFinite(params.quantityToAdd) || params.quantityToAdd <= 0) {
    throw new Error('Quantity to add must be greater than zero.');
  }

  const db = getFirebaseDb();
  const invRef = doc(db, COLLECTIONS.INVENTORY, params.inventoryId);

  const outcome = await runTransaction(db, async (tx) => {
    const invSnap = await tx.get(invRef);
    if (!invSnap.exists()) throw new Error('Inventory record not found.');
    const inv = invSnap.data() as InventoryDoc;
    if (inv.businessId !== params.businessId) {
      throw new Error('Permission denied: cannot modify another business inventory.');
    }

    const prodRef = doc(db, COLLECTIONS.PRODUCTS, inv.productId);
    const prodSnap = await tx.get(prodRef);

    const previousQuantity = inv.currentQuantity;
    const newQuantity = previousQuantity + params.quantityToAdd;
    const newAvailable = Math.max(0, newQuantity - inv.reservedQuantity);

    const nextBatches = params.batchCode
      ? [
          {
            id: `bat-${Date.now().toString(36)}`,
            batchCode: params.batchCode,
            productName: inv.productName ?? 'Product',
            quantity: params.quantityToAdd,
            unit: (inv.unit as MeasurementUnit) || 'kg',
            manufacturedDate: new Date().toISOString().split('T')[0],
            qualityGrade: 'Verified',
            warehouseId: inv.warehouseId,
            status: 'available' as const,
          },
          ...(inv.batches ?? []),
        ]
      : inv.batches ?? [];

    tx.update(invRef, {
      currentQuantity: newQuantity,
      availableQuantity: newAvailable,
      batches: stripUndefined(nextBatches),
      lastUpdatedAt: serverTimestamp(),
    });

    if (prodSnap.exists()) {
      const prod = prodSnap.data() as ProductDoc;
      const prodPhysical = (prod.physicalQuantity ?? prod.availableQuantity + prod.reservedQuantity) + params.quantityToAdd;
      const prodAvailable = Math.max(0, prodPhysical - prod.reservedQuantity);
      tx.update(prodRef, {
        physicalQuantity: prodPhysical,
        availableQuantity: prodAvailable,
        listingStatus: prodAvailable > 0 ? 'active' : 'out_of_stock',
        updatedAt: serverTimestamp(),
      });
    }

    return { previousQuantity, newQuantity, newAvailable };
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.businessId,
    action: 'inventory.add_stock',
    relatedCollection: COLLECTIONS.INVENTORY,
    relatedDocumentId: params.inventoryId,
    previousValues: { currentQuantity: outcome.previousQuantity },
    newValues: {
      currentQuantity: outcome.newQuantity,
      availableQuantity: outcome.newAvailable,
      quantityAdded: params.quantityToAdd,
      note: params.note ?? null,
      batchCode: params.batchCode ?? null,
    },
  }).catch(() => {});

  return outcome;
}

/**
 * Record incoming warehouse receipt or outgoing dispatch safely inside a transaction.
 */
export async function recordWarehouseStockMovement(params: {
  actorUserId: string;
  businessId: string;
  inventoryId: string;
  direction: 'incoming' | 'outgoing';
  quantity: number;
  note?: string;
}): Promise<{ previousQuantity: number; newQuantity: number }> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'inventory:write');
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new Error('Movement quantity must be greater than zero.');
  }

  const db = getFirebaseDb();
  const invRef = doc(db, COLLECTIONS.INVENTORY, params.inventoryId);

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(invRef);
    if (!snap.exists()) throw new Error('Inventory record not found.');
    const inv = snap.data() as InventoryDoc;
    if (inv.businessId !== params.businessId) {
      throw new Error('Permission denied: unauthorized warehouse inventory.');
    }

    const previousQuantity = inv.currentQuantity;
    if (params.direction === 'outgoing' && params.quantity > inv.currentQuantity) {
      throw new Error(
        `Insufficient stock: requested outgoing ${params.quantity} ${inv.unit}, available physical ${inv.currentQuantity} ${inv.unit}.`
      );
    }

    const newQuantity =
      params.direction === 'incoming'
        ? previousQuantity + params.quantity
        : previousQuantity - params.quantity;
    const newReserved = Math.min(inv.reservedQuantity, newQuantity);
    const newAvailable = Math.max(0, newQuantity - newReserved);

    tx.update(invRef, {
      currentQuantity: newQuantity,
      reservedQuantity: newReserved,
      availableQuantity: newAvailable,
      lastUpdatedAt: serverTimestamp(),
    });

    return { previousQuantity, newQuantity };
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.businessId,
    action: `inventory.${params.direction}`,
    relatedCollection: COLLECTIONS.INVENTORY,
    relatedDocumentId: params.inventoryId,
    previousValues: { currentQuantity: outcome.previousQuantity },
    newValues: { currentQuantity: outcome.newQuantity, quantity: params.quantity, note: params.note ?? null },
  }).catch(() => {});

  return outcome;
}

export async function getInventoryByBusiness(businessId: string): Promise<InventoryDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.INVENTORY),
    where('businessId', '==', businessId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as InventoryDoc);
}

export async function getInventoryByWarehouse(warehouseId: string): Promise<InventoryDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.INVENTORY),
    where('warehouseId', '==', warehouseId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as InventoryDoc);
}

export function subscribeToBusinessInventory(
  businessId: string,
  onData: (items: InventoryDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.INVENTORY),
    where('businessId', '==', businessId)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as InventoryDoc)),
    (err) => onError?.(err)
  );
}
