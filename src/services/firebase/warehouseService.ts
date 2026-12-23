/**
 * Warehouse Service (`warehouses` collection).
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
import type { ProductCategory } from '../../types';
import type { AddressMap, ContactDetailsMap, LocationMap, WarehouseDoc } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';

export interface CreateWarehouseInput {
  actorUserId: string;
  businessId: string;
  warehouseName: string;
  operatorName: string;
  address: AddressMap;
  location?: LocationMap | null;
  capacity: number;
  contactDetails: ContactDetailsMap;
  storageType?: WarehouseDoc['storageType'];
  productCategories?: ProductCategory[];
}

export async function createWarehouse(input: CreateWarehouseInput): Promise<WarehouseDoc> {
  await verifyBusinessMembership(input.actorUserId, input.businessId, 'warehouses:manage');
  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.WAREHOUSES));
  const now = serverTimestamp() as unknown as WarehouseDoc['createdAt'];

  const warehouse: WarehouseDoc = {
    warehouseId: ref.id,
    businessId: input.businessId,
    warehouseName: input.warehouseName.trim(),
    operatorName: input.operatorName,
    address: input.address,
    location: input.location ?? {
      label: input.warehouseName.trim(),
      address: input.address.street,
      city: input.address.city,
      state: input.address.state,
      country: input.address.country,
    },
    capacity: input.capacity,
    usedCapacityTonnes: 0,
    availableCapacityTonnes: input.capacity,
    storageType: input.storageType ?? 'Ambient',
    productCategories: input.productCategories ?? ['Raw Cotton & Textiles'],
    contactDetails: input.contactDetails,
    warehouseStatus: 'active',
    incomingCount: 0,
    outgoingCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(warehouse));
  return warehouse;
}

export async function getWarehouseById(warehouseId: string): Promise<WarehouseDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.WAREHOUSES, warehouseId));
  return snap.exists() ? (snap.data() as WarehouseDoc) : null;
}

export async function getWarehousesByBusiness(businessId: string): Promise<WarehouseDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.WAREHOUSES),
    where('businessId', '==', businessId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as WarehouseDoc);
}

export async function updateWarehouse(params: {
  actorUserId: string;
  businessId: string;
  warehouseId: string;
  patch: Partial<Omit<WarehouseDoc, 'warehouseId' | 'businessId' | 'createdAt'>>;
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'warehouses:manage');
  const db = getFirebaseDb();
  await updateDoc(
    doc(db, COLLECTIONS.WAREHOUSES, params.warehouseId),
    stripUndefined({
      ...params.patch,
      updatedAt: serverTimestamp(),
    })
  );
}

export function subscribeToActiveWarehouses(
  onData: (items: WarehouseDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.WAREHOUSES),
    where('warehouseStatus', '==', 'active')
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as WarehouseDoc)),
    (err) => onError?.(err)
  );
}
