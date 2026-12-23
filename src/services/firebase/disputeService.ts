/**
 * Disputes Service (`disputes` collection).
 *
 * Preserves original dispatch, invoice, and receiving snapshots forever.
 * Raising or resolving a dispute NEVER destroys historical shipment/order records.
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
import type { DisputeDoc, DisputeStatus, EvidenceReference } from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { notifyBusinessMembers } from './notificationService';
import { recordAuditLog } from './auditService';

import { normalizeOptionalExternalUrl } from './storageService';

export interface CreateDisputeInput {
  actorUserId: string;
  initiatedByBusinessId: string;
  targetBusinessId: string;
  orderId: string;
  shipmentId: string;
  disputeType: DisputeDoc['disputeType'];
  description: string;
  evidenceDescription?: string | null;
  externalEvidenceUrl?: string | null;
  expectedQuantity?: number | null;
  actualQuantity?: number | null;
  originalDispatchQuantity?: number | null;
  originalInvoiceQuantity?: number | null;
  unit?: string;
  evidenceReferences?: EvidenceReference[];
  stageId?: string | null;
}

export async function createDispute(input: CreateDisputeInput): Promise<DisputeDoc> {
  await verifyBusinessMembership(
    input.actorUserId,
    input.initiatedByBusinessId,
    'disputes:create'
  );
  const externalEvidenceUrl = normalizeOptionalExternalUrl(input.externalEvidenceUrl);
  const evidenceDescription = (input.evidenceDescription ?? '').trim() || null;

  const db = getFirebaseDb();
  const ref = doc(collection(db, COLLECTIONS.DISPUTES));
  const now = serverTimestamp() as unknown as DisputeDoc['createdAt'];

  const dispute: DisputeDoc = {
    disputeId: ref.id,
    orderId: input.orderId,
    shipmentId: input.shipmentId,
    initiatedByUserId: input.actorUserId,
    initiatedByBusinessId: input.initiatedByBusinessId,
    targetBusinessId: input.targetBusinessId,
    disputeType: input.disputeType,
    description: input.description.trim(),
    evidenceDescription,
    externalEvidenceUrl,
    expectedQuantity: input.expectedQuantity ?? null,
    actualQuantity: input.actualQuantity ?? null,
    originalDispatchQuantity: input.originalDispatchQuantity ?? input.expectedQuantity ?? null,
    originalInvoiceQuantity: input.originalInvoiceQuantity ?? input.expectedQuantity ?? null,
    unit: input.unit ?? 'kg',
    stageId: input.stageId ?? null,
    evidenceReferences: input.evidenceReferences ?? [],
    disputeStatus: 'open',
    resolutionDetails: null,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(dispute));

  await notifyBusinessMembers(input.targetBusinessId, {
    senderUserId: input.actorUserId,
    senderBusinessId: input.initiatedByBusinessId,
    notificationType: 'discrepancy_reported',
    title: `Dispute Opened: ${input.disputeType.replace(/_/g, ' ')}`,
    message: input.description.slice(0, 140),
    relatedCollection: COLLECTIONS.DISPUTES,
    relatedDocumentId: dispute.disputeId,
    severity: 'error',
    dedupKey: `dispute_opened_${dispute.disputeId}`,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorBusinessId: input.initiatedByBusinessId,
    action: 'dispute.create',
    relatedCollection: COLLECTIONS.DISPUTES,
    relatedDocumentId: dispute.disputeId,
    newValues: {
      disputeType: input.disputeType,
      expectedQuantity: input.expectedQuantity,
      actualQuantity: input.actualQuantity,
    },
  }).catch(() => {});

  return dispute;
}

export async function updateDisputeResolution(params: {
  actorUserId: string;
  actorBusinessId: string;
  disputeId: string;
  status: DisputeStatus;
  resolutionSummary: string;
  adjustedQuantity?: number | null;
  compensationAmount?: number | null;
}): Promise<void> {
  const db = getFirebaseDb();
  const ref = doc(db, COLLECTIONS.DISPUTES, params.disputeId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Dispute not found.');
  const existing = snap.data() as DisputeDoc;

  if (
    existing.initiatedByBusinessId !== params.actorBusinessId &&
    existing.targetBusinessId !== params.actorBusinessId
  ) {
    throw new Error('Permission denied: business is not a party to this dispute.');
  }

  await updateDoc(ref, {
    disputeStatus: params.status,
    resolutionDetails: {
      resolvedByUserId: params.actorUserId,
      resolvedByBusinessId: params.actorBusinessId,
      resolutionSummary: params.resolutionSummary,
      adjustedQuantity: params.adjustedQuantity ?? null,
      compensationAmount: params.compensationAmount ?? null,
      resolvedAt: new Date().toISOString(),
    },
    updatedAt: serverTimestamp(),
  });

  const notifyBiz =
    params.actorBusinessId === existing.initiatedByBusinessId
      ? existing.targetBusinessId
      : existing.initiatedByBusinessId;

  await notifyBusinessMembers(notifyBiz, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'discrepancy_reported',
    title: `Dispute Updated (${params.status})`,
    message: params.resolutionSummary.slice(0, 140),
    relatedCollection: COLLECTIONS.DISPUTES,
    relatedDocumentId: params.disputeId,
    severity: params.status === 'resolved' ? 'success' : 'warning',
    dedupKey: `dispute_update_${params.disputeId}_${params.status}`,
  }).catch(() => {});
}

export async function getDisputesByShipment(shipmentId: string): Promise<DisputeDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.DISPUTES),
    where('shipmentId', '==', shipmentId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as DisputeDoc);
}

export function subscribeToDisputesForBusiness(
  businessId: string,
  onData: (items: DisputeDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const queries = [
    query(collection(db, COLLECTIONS.DISPUTES), where('initiatedByBusinessId', '==', businessId)),
    query(collection(db, COLLECTIONS.DISPUTES), where('targetBusinessId', '==', businessId)),
  ];

  const maps = queries.map(() => new Map<string, DisputeDoc>());
  const emit = () => {
    const merged = new Map<string, DisputeDoc>();
    for (const m of maps) {
      for (const [id, docData] of m.entries()) {
        merged.set(id, docData);
      }
    }
    onData(Array.from(merged.values()));
  };

  const unsubs = queries.map((q, idx) =>
    onSnapshot(
      q,
      (snap) => {
        const bucket = maps[idx];
        bucket.clear();
        snap.docs.forEach((d) => {
          bucket.set(d.id, d.data() as DisputeDoc);
        });
        emit();
      },
      (err) => onError?.(err)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}
