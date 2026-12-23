/**
 * Transporter Service (`transporters` collection).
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
import type { Vehicle } from '../../types';
import type { ContactDetailsMap, TransporterDoc } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';

export async function createTransporterProfile(input: {
  actorUserId: string;
  businessId: string;
  transporterName: string;
  contactDetails: ContactDetailsMap;
  headquartersCity?: string;
  state?: string;
  serviceAreas?: string[];
  description?: string;
  vehicleInformation?: Vehicle[];
}): Promise<TransporterDoc> {
  await verifyBusinessMembership(input.actorUserId, input.businessId, 'transporters:manage');
  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.TRANSPORTERS));
  const now = serverTimestamp() as unknown as TransporterDoc['createdAt'];

  const docData: TransporterDoc = {
    transporterId: ref.id,
    businessId: input.businessId,
    transporterName: input.transporterName.trim(),
    contactDetails: input.contactDetails,
    vehicleInformation: input.vehicleInformation ?? [],
    transporterStatus: 'active',
    headquartersCity: input.headquartersCity ?? '',
    state: input.state ?? '',
    serviceAreas: input.serviceAreas ?? [],
    description: input.description ?? '',
    completedTripsCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(docData));
  return docData;
}

export async function getTransporterById(transporterId: string): Promise<TransporterDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.TRANSPORTERS, transporterId));
  return snap.exists() ? (snap.data() as TransporterDoc) : null;
}

export async function addVehicleToTransporter(params: {
  actorUserId: string;
  businessId: string;
  transporterId: string;
  vehicle: Omit<Vehicle, 'id' | 'transporterId'>;
}): Promise<Vehicle> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'transporters:manage');
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.TRANSPORTERS, params.transporterId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Transporter profile not found.');

  const existing = snap.data() as TransporterDoc;
  if (existing.businessId !== params.businessId) {
    throw new Error('Permission denied: cannot edit another transporter fleet.');
  }

  const newVehicle: Vehicle = {
    ...params.vehicle,
    id: `veh-${Date.now().toString(36)}`,
    transporterId: params.transporterId,
  };

  await updateDoc(ref, {
    vehicleInformation: stripUndefined([newVehicle, ...(existing.vehicleInformation ?? [])]),
    updatedAt: serverTimestamp(),
  });
  return newVehicle;
}

export function subscribeToActiveTransporters(
  onData: (items: TransporterDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.TRANSPORTERS),
    where('transporterStatus', '==', 'active')
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as TransporterDoc)),
    (err) => onError?.(err)
  );
}
