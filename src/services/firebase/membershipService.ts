/**
 * Business Memberships Service (`businessMemberships` collection).
 *
 * Uses deterministic document ID `${userId}__${businessId}` to guarantee
 * zero duplicate memberships for the same (user, business) combination.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { StakeholderRole } from '../../types';
import type { BusinessMembershipDoc, Permission } from '../../types/firestore';
import { COLLECTIONS, membershipDocId, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { derivePermissionsForRoles, verifyBusinessMembership } from './permissionService';
import { recordAuditLog } from './auditService';

export async function createMembership(input: {
  userId: string;
  businessId: string;
  roles: StakeholderRole[];
  permissions?: Permission[];
}): Promise<BusinessMembershipDoc> {
  const db = getFirebaseDb();
  const id = membershipDocId(input.userId, input.businessId);
  const ref = doc(db, COLLECTIONS.BUSINESS_MEMBERSHIPS, id);
  const permissions =
    input.permissions && input.permissions.length > 0
      ? Array.from(new Set(input.permissions))
      : derivePermissionsForRoles(input.roles);

  const now = serverTimestamp() as unknown as BusinessMembershipDoc['joinedAt'];
  const payload: BusinessMembershipDoc = {
    membershipId: id,
    userId: input.userId,
    businessId: input.businessId,
    roles: Array.from(new Set(input.roles)),
    permissions,
    membershipStatus: 'active',
    joinedAt: now,
    updatedAt: now,
  };

  // Write directly without a pre-create `tx.get(ref)` read on a non-existent doc:
  // Firestore Security Rules evaluate `resource == null` as permission-denied on
  // `allow read` checks that dereference `resource.data`, whereas `allow create`
  // atomically enforces `!exists(membershipPath(uid, businessId))` server-side.
  await setDoc(ref, stripUndefined(payload));

  return payload;
}

export async function getMembership(
  userId: string,
  businessId: string
): Promise<BusinessMembershipDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(
    doc(db, COLLECTIONS.BUSINESS_MEMBERSHIPS, membershipDocId(userId, businessId))
  );
  return snap.exists() ? (snap.data() as BusinessMembershipDoc) : null;
}

export async function getMembershipsForUser(
  userId: string
): Promise<BusinessMembershipDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.BUSINESS_MEMBERSHIPS),
    where('userId', '==', userId),
    where('membershipStatus', '==', 'active')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as BusinessMembershipDoc);
}

export async function getMembersForBusiness(
  businessId: string
): Promise<BusinessMembershipDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.BUSINESS_MEMBERSHIPS),
    where('businessId', '==', businessId),
    where('membershipStatus', '==', 'active')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as BusinessMembershipDoc);
}

export async function updateMembershipRoles(params: {
  actorUserId: string;
  businessId: string;
  targetUserId: string;
  roles: StakeholderRole[];
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.businessId, 'members:manage');
  const db = getFirebaseDb();
  const id = membershipDocId(params.targetUserId, params.businessId);
  const ref = doc(db, COLLECTIONS.BUSINESS_MEMBERSHIPS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error('Membership record not found.');
  }
  const previous = snap.data() as BusinessMembershipDoc;
  const nextRoles = Array.from(new Set(params.roles));
  const nextPermissions = derivePermissionsForRoles(nextRoles);

  await updateDoc(ref, {
    roles: nextRoles,
    permissions: nextPermissions,
    updatedAt: serverTimestamp(),
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.businessId,
    action: 'membership.update_roles',
    relatedCollection: COLLECTIONS.BUSINESS_MEMBERSHIPS,
    relatedDocumentId: id,
    previousValues: { roles: previous.roles },
    newValues: { roles: nextRoles },
  }).catch(() => {});
}
