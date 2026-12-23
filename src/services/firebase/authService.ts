/**
 * Firebase Authentication Service.
 *
 * Registration flow (strictly preserves frontend rule: NEVER auto-logs in!):
 *   1. Create Firebase Auth user (`createUserWithEmailAndPassword`).
 *   2. Obtain UID.
 *   3. Create `businesses` document.
 *   4. Create `businessMemberships` document (`${uid}__${businessId}`).
 *   5. Create `users` document (doc ID = UID).
 *   6. If warehouse_operator or transporter role selected, provision starter
 *      `warehouses` / `transporters` record.
 *   7. Write `auditLogs` entry.
 *   8. Sign out immediately so the user navigates to RegisterSuccess -> Login.
 */

import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile as updateAuthProfile,
  type Unsubscribe,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { RoleSpecificDetails, StakeholderRole } from '../../types';
import type { BusinessDoc, BusinessMembershipDoc, UserDoc } from '../../types/firestore';
import { COLLECTIONS } from './collections';
import { getFirebaseAuth, getFirebaseDb } from './config';
import { createBusiness } from './businessService';
import { createMembership, getMembershipsForUser } from './membershipService';
import { createUserProfile, getUserProfile } from './userService';
import { createWarehouse } from './warehouseService';
import { createTransporterProfile } from './transporterService';
import { recordAuditLog } from './auditService';
import { roleToBusinessType } from './mappers';

export interface FirebaseRegisterInput {
  fullName: string;
  email: string;
  mobile: string;
  password: string;
  businessName: string;
  registrationNumber?: string;
  address: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  description: string;
  roles: StakeholderRole[];
  roleDetails?: RoleSpecificDetails;
}

export interface AuthSessionBundle {
  firebaseUser: FirebaseUser;
  userDoc: UserDoc;
  memberships: BusinessMembershipDoc[];
}

export function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please check your credentials.';
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please try again in a few minutes.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    case 'permission-denied':
      return 'Missing or insufficient Firestore permissions. Deploy firestore.rules to Firebase Console (supplysyncai-fb81d) and verify Email/Password Auth is enabled.';
    default:
      return err instanceof Error ? err.message : 'Authentication request failed.';
  }
}

export async function registerWithFirebase(input: FirebaseRegisterInput): Promise<{
  uid: string;
  userDoc: UserDoc;
  businessDoc: BusinessDoc;
  membershipDoc: BusinessMembershipDoc;
}> {
  if (!input.roles.length) {
    throw new Error('Select at least one stakeholder role.');
  }

  const auth = getFirebaseAuth();
  const emailNorm = input.email.trim().toLowerCase();
  const phoneNorm = input.mobile.trim();

  // 1. Create Auth account and ensure fresh ID token is ready for Firestore
  const credential = await createUserWithEmailAndPassword(auth, emailNorm, input.password);
  const uid = credential.user.uid;

  await credential.user.getIdToken(true).catch(() => {});
  await updateAuthProfile(credential.user, { displayName: input.fullName.trim() }).catch(
    () => {}
  );

  let step = 'businesses.create';
  try {
    // 2. Create Business
    const businessDoc = await createBusiness({
      ownerUserId: uid,
      businessName: input.businessName,
      businessType: roleToBusinessType(input.roles[0]),
      street: input.address,
      city: input.city,
      state: input.state,
      country: input.country,
      postalCode: input.postalCode,
      phone: phoneNorm.startsWith('+') ? phoneNorm : `+91 ${phoneNorm}`,
      email: emailNorm,
      contactPerson: input.fullName,
      description: input.description,
      registrationNumber: input.registrationNumber,
      roles: input.roles,
      roleDetails: input.roleDetails ?? null,
    });

    // 3. Create deterministic Membership
    step = 'businessMemberships.create';
    const membershipDoc = await createMembership({
      userId: uid,
      businessId: businessDoc.businessId,
      roles: input.roles,
    });

    // 4. Create Users profile doc (ID = Auth UID)
    step = 'users.create';
    const userDoc = await createUserProfile({
      uid,
      fullName: input.fullName,
      email: emailNorm,
      phone: phoneNorm,
      activeBusinessId: businessDoc.businessId,
      activeRole: input.roles[0],
    });

    // 5. Optional starter records for specialized roles
    if (input.roles.includes('warehouse_operator')) {
      await createWarehouse({
        actorUserId: uid,
        businessId: businessDoc.businessId,
        warehouseName:
          input.roleDetails?.warehouseName || `${input.businessName.trim()} Warehouse`,
        operatorName: input.businessName.trim(),
        address: businessDoc.address,
        capacity: input.roleDetails?.storageCapacityTonnes || 300,
        contactDetails: businessDoc.contactDetails,
        storageType: 'Ambient',
      }).catch(() => {});
    }

    if (input.roles.includes('transporter')) {
      await createTransporterProfile({
        actorUserId: uid,
        businessId: businessDoc.businessId,
        transporterName: input.businessName.trim(),
        contactDetails: businessDoc.contactDetails,
        headquartersCity: input.city,
        state: input.state,
        serviceAreas: input.roleDetails?.serviceAreas ?? [input.state],
        description: input.description,
      }).catch(() => {});
    }

    await recordAuditLog({
      actorUserId: uid,
      actorBusinessId: businessDoc.businessId,
      action: 'auth.register',
      relatedCollection: COLLECTIONS.USERS,
      relatedDocumentId: uid,
      newValues: {
        email: emailNorm,
        businessId: businessDoc.businessId,
        roles: input.roles,
      },
    }).catch(() => {});

    // 6. STRICT FRONTEND RULE: Registration NEVER auto-logs in!
    await signOut(auth);

    return { uid, userDoc, businessDoc, membershipDoc };
  } catch (err) {
    // Never leave a half-registered Auth user signed in if Firestore setup failed
    await signOut(auth).catch(() => {});
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'permission-denied') {
      throw new Error(
        `Missing or insufficient permissions while writing '${step}'. Publish firestore.rules in Firebase Console (Firestore Database -> Rules) and try again.`
      );
    }
    throw err;
  }
}

export async function loginWithFirebase(
  email: string,
  password: string
): Promise<AuthSessionBundle> {
  const auth = getFirebaseAuth();
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim().toLowerCase(),
    password
  );
  await credential.user.getIdToken(true).catch(() => {});
  const uid = credential.user.uid;
  let userDoc: UserDoc | null;
  let memberships: BusinessMembershipDoc[];
  try {
    [userDoc, memberships] = await Promise.all([
      getUserProfile(uid),
      getMembershipsForUser(uid),
    ]);
  } catch (err) {
    await signOut(auth).catch(() => {});
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'permission-denied') {
      throw new Error(
        'Missing or insufficient permissions while reading your profile from Firestore. Publish firestore.rules in Firebase Console (Firestore Database -> Rules).'
      );
    }
    throw err;
  }

  if (!userDoc) {
    throw new Error(
      'Authenticated account is missing its Firestore `users` profile document.'
    );
  }
  if (userDoc.accountStatus !== 'active') {
    await signOut(auth);
    throw new Error(`Account is currently '${userDoc.accountStatus}'. Contact support.`);
  }

  return { firebaseUser: credential.user, userDoc, memberships };
}

export async function logoutFromFirebase(): Promise<void> {
  await signOut(getFirebaseAuth());
}

export async function requestPasswordResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(getFirebaseAuth(), email.trim().toLowerCase());
}

export function subscribeToAuthState(
  callback: (bundle: AuthSessionBundle | null) => void
): Unsubscribe {
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      callback(null);
      return;
    }
    try {
      const [userDoc, memberships] = await Promise.all([
        getUserProfile(fbUser.uid),
        getMembershipsForUser(fbUser.uid),
      ]);
      if (!userDoc || userDoc.accountStatus !== 'active') {
        callback(null);
        return;
      }
      callback({ firebaseUser: fbUser, userDoc, memberships });
    } catch {
      callback(null);
    }
  });
}

export async function getCurrentFirebaseUser(): Promise<FirebaseUser | null> {
  return getFirebaseAuth().currentUser;
}

/**
 * Safe account deactivation/deletion handler.
 * Preserves historical orders, shipments, and audit logs by deactivating the
 * profile first; optionally deletes the Firebase Auth credential if requested.
 */
export async function deactivateOrDeleteAccount(
  uid: string,
  hardDeleteAuth = false
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), {
    accountStatus: 'deactivated',
    updatedAt: serverTimestamp(),
  });
  if (hardDeleteAuth) {
    const current = getFirebaseAuth().currentUser;
    if (current && current.uid === uid) {
      await deleteUser(current);
    }
  }
  await signOut(getFirebaseAuth()).catch(() => {});
}
