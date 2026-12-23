/**
 * Append-only Audit Log Service (`auditLogs` collection).
 *
 * Security Rules block ordinary client update/delete on auditLogs.
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { AuditLogDoc } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';

export interface WriteAuditLogInput {
  actorUserId: string;
  actorBusinessId: string;
  action: string;
  relatedCollection: string;
  relatedDocumentId: string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

export async function recordAuditLog(input: WriteAuditLogInput): Promise<string> {
  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.AUDIT_LOGS));
  const payload: AuditLogDoc = {
    logId: ref.id,
    actorUserId: input.actorUserId,
    actorBusinessId: input.actorBusinessId,
    action: input.action,
    relatedCollection: input.relatedCollection,
    relatedDocumentId: input.relatedDocumentId,
    previousValues: input.previousValues ?? null,
    newValues: input.newValues ?? null,
    createdAt: serverTimestamp() as unknown as AuditLogDoc['createdAt'],
  };
  await setDoc(ref, stripUndefined(payload));
  return ref.id;
}

export async function getAuditLogsForBusiness(
  businessId: string,
  maxItems = 50
): Promise<AuditLogDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.AUDIT_LOGS),
    where('actorBusinessId', '==', businessId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as AuditLogDoc);
}

export async function getAuditLogsForRecord(
  actorBusinessId: string,
  relatedCollection: string,
  relatedDocumentId: string,
  maxItems = 30
): Promise<AuditLogDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.AUDIT_LOGS),
    where('actorBusinessId', '==', actorBusinessId),
    where('relatedCollection', '==', relatedCollection),
    where('relatedDocumentId', '==', relatedDocumentId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as AuditLogDoc);
}
