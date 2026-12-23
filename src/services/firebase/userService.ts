/**
 * User Profile Service (`users` collection).
 * Document ID is strictly the Firebase Authentication UID.
 */

import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import type { StakeholderRole } from '../../types';
import type { UserDoc } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { recordAuditLog } from './auditService';

export async function getUserProfile(uid: string): Promise<UserDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.USERS, uid));
  return snap.exists() ? (snap.data() as UserDoc) : null;
}

export async function createUserProfile(input: {
  uid: string;
  fullName: string;
  email: string;
  phone?: string | null;
  activeBusinessId?: string | null;
  activeRole?: StakeholderRole | null;
}): Promise<UserDoc> {
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.USERS, input.uid);
  const now = serverTimestamp() as unknown as UserDoc['createdAt'];
  const docData: UserDoc = {
    uid: input.uid,
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone?.trim() || null,
    activeBusinessId: input.activeBusinessId ?? null,
    activeRole: input.activeRole ?? null,
    accountStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, stripUndefined(docData));
  return docData;
}

export async function updateUserProfile(
  uid: string,
  patch: Partial<Pick<UserDoc, 'fullName' | 'phone' | 'accountStatus'>>
): Promise<void> {
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.USERS, uid);
  await updateDoc(
    ref,
    stripUndefined({
      ...patch,
      updatedAt: serverTimestamp(),
    })
  );
}

/**
 * Switch the user's active role inside their active (or specified) business.
 * Strictly verifies the user actually holds that role in `businessMemberships`.
 */
export async function switchActiveRoleInFirestore(
  uid: string,
  businessId: string,
  role: StakeholderRole
): Promise<void> {
  const membership = await verifyBusinessMembership(uid, businessId);
  if (!membership.roles.includes(role)) {
    throw new Error(
      `Cannot switch to role '${role}': not assigned in your membership for business ${businessId}.`
    );
  }
  const db = getFirebaseDb();
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), {
    activeBusinessId: businessId,
    activeRole: role,
    updatedAt: serverTimestamp(),
  });
  await recordAuditLog({
    actorUserId: uid,
    actorBusinessId: businessId,
    action: 'user.switch_role',
    relatedCollection: COLLECTIONS.USERS,
    relatedDocumentId: uid,
    newValues: { activeBusinessId: businessId, activeRole: role },
  }).catch(() => {});
}

/**
 * Switch the user's active business without logging out.
 * Strictly verifies the user has an active membership in `targetBusinessId`.
 */
export async function switchActiveBusinessInFirestore(
  uid: string,
  targetBusinessId: string,
  preferredRole?: StakeholderRole
): Promise<StakeholderRole> {
  const membership = await verifyBusinessMembership(uid, targetBusinessId);
  const nextRole =
    preferredRole && membership.roles.includes(preferredRole)
      ? preferredRole
      : membership.roles[0];

  const db = getFirebaseDb();
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), {
    activeBusinessId: targetBusinessId,
    activeRole: nextRole,
    updatedAt: serverTimestamp(),
  });
  await recordAuditLog({
    actorUserId: uid,
    actorBusinessId: targetBusinessId,
    action: 'user.switch_business',
    relatedCollection: COLLECTIONS.USERS,
    relatedDocumentId: uid,
    newValues: { activeBusinessId: targetBusinessId, activeRole: nextRole },
  }).catch(() => {});
  return nextRole;
}
