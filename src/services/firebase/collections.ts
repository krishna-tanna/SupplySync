/**
 * Canonical Firestore collection names (the exact 14 primary collections)
 * and deterministic document ID builders for logical uniqueness.
 */

export const COLLECTIONS = {
  USERS: 'users',
  BUSINESSES: 'businesses',
  BUSINESS_MEMBERSHIPS: 'businessMemberships',
  PRODUCTS: 'products',
  ORDERS: 'orders',
  WAREHOUSES: 'warehouses',
  INVENTORY: 'inventory',
  SHIPMENTS: 'shipments',
  SHIPMENT_EVENTS: 'shipmentEvents',
  TRANSPORTERS: 'transporters',
  NOTIFICATIONS: 'notifications',
  DISPUTES: 'disputes',
  AUDIT_LOGS: 'auditLogs',
  AI_RECOMMENDATIONS: 'aiRecommendations',
  AGENT_RUNS: 'agentRuns',
  KPI_SNAPSHOTS: 'kpiSnapshots',
  DISRUPTION_SCENARIOS: 'disruptionScenarios',
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

/** Sanitize an ID segment so it cannot introduce Firestore path separators. */
function safeSegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Unique membership doc ID: one membership document per (userId, businessId). */
export function membershipDocId(userId: string, businessId: string): string {
  return `${safeSegment(userId)}__${safeSegment(businessId)}`;
}

/** Unique inventory doc ID: one record per (businessId, warehouseId, productId). */
export function inventoryDocId(
  businessId: string,
  warehouseId: string,
  productId: string
): string {
  return `${safeSegment(businessId)}__${safeSegment(warehouseId)}__${safeSegment(productId)}`;
}

/** Deterministic notification dedup ID to prevent duplicates on retry. */
export function notificationDedupDocId(
  recipientUserId: string,
  dedupKey: string
): string {
  return `ntf_${safeSegment(recipientUserId)}__${safeSegment(dedupKey)}`.slice(0, 140);
}

/** Helper to safely convert Firestore Timestamp / Date / string into ISO string. */
export function toIsoString(value: unknown, fallback = new Date().toISOString()): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      return maybeTs.toDate().toISOString();
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
  }
  return fallback;
}

/** Remove undefined keys deeply before writing to Firestore (Firestore rejects undefined). */
export function stripUndefined<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (input && typeof input === 'object' && input.constructor === Object) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return input;
}
