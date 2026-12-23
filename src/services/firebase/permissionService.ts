/**
 * Role- and permission-aware authorization helper service.
 *
 * IMPORTANT SECURITY NOTE:
 * A user's `activeRole` or `activeBusinessId` selection in the UI is NEVER
 * treated as proof of authorization. Every operation verifies the actual
 * `businessMemberships` record stored in Firestore (and Firestore Security
 * Rules re-enforce these checks server-side).
 */

import { doc, getDoc } from 'firebase/firestore';
import type { StakeholderRole } from '../../types';
import type { BusinessMembershipDoc, Permission } from '../../types/firestore';
import { COLLECTIONS, membershipDocId } from './collections';
import { getFirebaseDb } from './config';

export const ROLE_PERMISSIONS: Record<StakeholderRole, Permission[]> = {
  buyer: [
    'business:read',
    'business:update',
    'products:read',
    'orders:create',
    'orders:read',
    'orders:confirm',
    'orders:cancel',
    'inventory:read',
    'warehouses:read',
    'shipments:read',
    'shipments:receive',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  supplier: [
    'business:read',
    'business:update',
    'members:manage',
    'products:create',
    'products:read',
    'products:update',
    'products:delete',
    'orders:create',
    'orders:read',
    'orders:respond',
    'orders:confirm',
    'orders:cancel',
    'inventory:read',
    'inventory:write',
    'warehouses:read',
    'warehouses:manage',
    'shipments:create',
    'shipments:read',
    'shipments:dispatch',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  manufacturer: [
    'business:read',
    'business:update',
    'members:manage',
    'products:create',
    'products:read',
    'products:update',
    'products:delete',
    'orders:create',
    'orders:read',
    'orders:respond',
    'orders:confirm',
    'orders:cancel',
    'inventory:read',
    'inventory:write',
    'warehouses:read',
    'warehouses:manage',
    'shipments:create',
    'shipments:read',
    'shipments:dispatch',
    'shipments:receive',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  wholesaler: [
    'business:read',
    'business:update',
    'products:create',
    'products:read',
    'products:update',
    'orders:create',
    'orders:read',
    'orders:respond',
    'orders:confirm',
    'orders:cancel',
    'inventory:read',
    'inventory:write',
    'warehouses:read',
    'shipments:create',
    'shipments:read',
    'shipments:dispatch',
    'shipments:receive',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  retailer: [
    'business:read',
    'business:update',
    'products:read',
    'orders:create',
    'orders:read',
    'orders:confirm',
    'orders:cancel',
    'inventory:read',
    'inventory:write',
    'warehouses:read',
    'shipments:read',
    'shipments:receive',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  transporter: [
    'business:read',
    'business:update',
    'transporters:manage',
    'orders:read',
    'shipments:read',
    'shipments:update',
    'shipments:dispatch',
    'warehouses:read',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
  warehouse_operator: [
    'business:read',
    'business:update',
    'warehouses:read',
    'warehouses:manage',
    'inventory:read',
    'inventory:write',
    'orders:read',
    'shipments:read',
    'shipments:update',
    'shipments:dispatch',
    'shipments:receive',
    'disputes:create',
    'disputes:read',
    'notifications:read',
    'notifications:write',
    'ai:read',
    'ai:action',
    'audit:read',
  ],
};

/** Computes the deduplicated union of permissions for a user's assigned roles. */
export function derivePermissionsForRoles(roles: StakeholderRole[]): Permission[] {
  const set = new Set<Permission>();
  for (const role of roles) {
    const perms = ROLE_PERMISSIONS[role];
    if (perms) {
      for (const p of perms) set.add(p);
    }
  }
  return Array.from(set);
}

/** Pure helper: check membership doc grants a given permission. */
export function membershipHasPermission(
  membership: BusinessMembershipDoc | null | undefined,
  permission: Permission
): boolean {
  if (!membership || membership.membershipStatus !== 'active') return false;
  if (membership.permissions.includes(permission)) return true;
  return derivePermissionsForRoles(membership.roles).includes(permission);
}

/**
 * Queries Firestore directly for the user's real active membership in `businessId`.
 * Throws an explicit Error if unauthorized — never trusts UI state.
 */
export async function verifyBusinessMembership(
  userId: string,
  businessId: string,
  requiredPermission?: Permission
): Promise<BusinessMembershipDoc> {
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.BUSINESS_MEMBERSHIPS, membershipDocId(userId, businessId));
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    throw new Error(
      `Authorization failed: user ${userId} has no membership for business ${businessId}.`
    );
  }

  const membership = snap.data() as BusinessMembershipDoc;
  if (membership.membershipStatus !== 'active') {
    throw new Error(
      `Authorization failed: membership status is '${membership.membershipStatus}'.`
    );
  }

  if (requiredPermission && !membershipHasPermission(membership, requiredPermission)) {
    throw new Error(
      `Permission denied: missing '${requiredPermission}' on business ${businessId}.`
    );
  }

  return membership;
}

/** Verify the user holds at least one of the listed roles within the business. */
export async function verifyAnyRole(
  userId: string,
  businessId: string,
  allowedRoles: StakeholderRole[]
): Promise<BusinessMembershipDoc> {
  const membership = await verifyBusinessMembership(userId, businessId);
  const ok = membership.roles.some((r) => allowedRoles.includes(r));
  if (!ok) {
    throw new Error(
      `Role denied: requires one of [${allowedRoles.join(', ')}] in business ${businessId}.`
    );
  }
  return membership;
}
