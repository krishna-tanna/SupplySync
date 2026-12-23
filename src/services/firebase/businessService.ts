/**
 * Business Service (`businesses` collection).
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
import type { RoleSpecificDetails, StakeholderRole } from '../../types';
import type { BusinessDoc, CanonicalBusinessType } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { recordAuditLog } from './auditService';
import { verifyBusinessMembership } from './permissionService';

export interface CreateBusinessInput {
  ownerUserId: string;
  businessName: string;
  businessType: CanonicalBusinessType;
  street: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  phone: string;
  email: string;
  contactPerson: string;
  operatingHours?: string;
  description?: string | null;
  registrationNumber?: string | null;
  roles: StakeholderRole[];
  certifications?: string[];
  roleDetails?: RoleSpecificDetails | null;
}

export async function createBusiness(input: CreateBusinessInput): Promise<BusinessDoc> {
  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.BUSINESSES));
  const now = serverTimestamp() as unknown as BusinessDoc['createdAt'];

  const business: BusinessDoc = {
    businessId: ref.id,
    businessName: input.businessName.trim(),
    businessType: input.businessType,
    address: {
      street: input.street.trim(),
      city: input.city.trim(),
      state: input.state.trim(),
      country: input.country.trim(),
      postalCode: input.postalCode.trim(),
    },
    contactDetails: {
      phone: input.phone.trim(),
      email: input.email.trim().toLowerCase(),
      contactPerson: input.contactPerson.trim(),
      operatingHours: input.operatingHours ?? 'Mon–Sat, 9:00 AM – 6:30 PM IST',
    },
    description: input.description?.trim() || null,
    businessStatus: 'active',
    ownerUserId: input.ownerUserId,
    registrationNumber: input.registrationNumber?.trim() || null,
    roles: input.roles,
    certifications: input.certifications ?? [],
    roleDetails: input.roleDetails ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(business));
  return business;
}

export async function getBusinessById(businessId: string): Promise<BusinessDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.BUSINESSES, businessId));
  return snap.exists() ? (snap.data() as BusinessDoc) : null;
}

export async function getAllActiveBusinesses(): Promise<BusinessDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.BUSINESSES),
    where('businessStatus', '==', 'active')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as BusinessDoc);
}

export async function updateBusinessProfile(
  actorUserId: string,
  businessId: string,
  patch: Partial<
    Pick<
      BusinessDoc,
      | 'businessName'
      | 'businessType'
      | 'address'
      | 'contactDetails'
      | 'description'
      | 'registrationNumber'
      | 'certifications'
      | 'roleDetails'
    >
  >
): Promise<void> {
  await verifyBusinessMembership(actorUserId, businessId, 'business:update');
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.BUSINESSES, businessId);
  const prevSnap = await getDoc(ref);
  const previousValues = prevSnap.exists()
    ? (prevSnap.data() as Record<string, unknown>)
    : null;

  await updateDoc(
    ref,
    stripUndefined({
      ...patch,
      updatedAt: serverTimestamp(),
    })
  );

  await recordAuditLog({
    actorUserId,
    actorBusinessId: businessId,
    action: 'business.update',
    relatedCollection: COLLECTIONS.BUSINESSES,
    relatedDocumentId: businessId,
    previousValues: previousValues
      ? { businessName: previousValues.businessName, description: previousValues.description }
      : null,
    newValues: patch as Record<string, unknown>,
  }).catch(() => {});
}

export function subscribeToActiveBusinesses(
  onData: (items: BusinessDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.BUSINESSES),
    where('businessStatus', '==', 'active')
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as BusinessDoc)),
    (err) => onError?.(err)
  );
}
