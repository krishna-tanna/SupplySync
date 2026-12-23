/**
 * Shipment Events Service (`shipmentEvents` collection).
 *
 * Strictly APPEND-ONLY: new events are always created with a fresh document ID
 * and previous events are never overwritten or deleted.
 */

import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  EvidenceReference,
  LocationMap,
  ShipmentEventDoc,
  ShipmentEventType,
} from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';

export interface AppendShipmentEventInput {
  shipmentId: string;
  orderId: string;
  eventType: ShipmentEventType;
  fromLocation?: LocationMap | null;
  toLocation?: LocationMap | null;
  fromBusinessId?: string | null;
  toBusinessId?: string | null;
  responsibleUserId: string;
  responsibleBusinessId: string;
  quantity?: number | null;
  eventStatus: ShipmentEventDoc['eventStatus'];
  evidenceReferences?: EvidenceReference[];
  notes?: string | null;
  /** Optional stage key to prevent duplicate transporter assignment for the same stage. */
  stageKey?: string | null;
}

export async function appendShipmentEvent(
  input: AppendShipmentEventInput
): Promise<ShipmentEventDoc> {
  const db = getFirebaseDb();

  // Check uniqueness for transporter assignment at the same stage
  if (input.eventType === 'transporter_assigned' && input.stageKey) {
    const dupSnap = await getDocs(
      query(
        collection(db, COLLECTIONS.SHIPMENT_EVENTS),
        where('shipmentId', '==', input.shipmentId),
        where('eventType', '==', 'transporter_assigned'),
        where('stageKey', '==', input.stageKey)
      )
    );
    if (!dupSnap.empty) {
      throw new Error(
        `Duplicate transporter assignment rejected for shipment ${input.shipmentId} stage '${input.stageKey}'.`
      );
    }
  }

  const ref = doc(collection(db, COLLECTIONS.SHIPMENT_EVENTS));
  const payload: ShipmentEventDoc = {
    eventId: ref.id,
    shipmentId: input.shipmentId,
    orderId: input.orderId,
    eventType: input.eventType,
    fromLocation: input.fromLocation ?? null,
    toLocation: input.toLocation ?? null,
    fromBusinessId: input.fromBusinessId ?? null,
    toBusinessId: input.toBusinessId ?? null,
    responsibleUserId: input.responsibleUserId,
    responsibleBusinessId: input.responsibleBusinessId,
    quantity: input.quantity ?? null,
    eventStatus: input.eventStatus,
    evidenceReferences: input.evidenceReferences ?? [],
    notes: input.notes ?? null,
    stageKey: input.stageKey ?? null,
    createdAt: serverTimestamp() as unknown as ShipmentEventDoc['createdAt'],
  };

  await setDoc(ref, stripUndefined(payload));
  return payload;
}

export async function getShipmentEvents(shipmentId: string): Promise<ShipmentEventDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.SHIPMENT_EVENTS),
    where('shipmentId', '==', shipmentId),
    orderBy('createdAt', 'asc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as ShipmentEventDoc);
}

export function subscribeToShipmentEvents(
  shipmentId: string,
  onData: (items: ShipmentEventDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.SHIPMENT_EVENTS),
    where('shipmentId', '==', shipmentId),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as ShipmentEventDoc)),
    (err) => onError?.(err)
  );
}
