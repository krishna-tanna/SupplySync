/**
 * Shipments Service (`shipments` collection).
 *
 * Coordinates:
 *   - Creation from confirmed order
 *   - Multi-stage transporter assignments & handovers
 *   - Dispatch verification saving invoice reference & optional external URL to Firestore
 *     (Firebase Spark plan — no Firebase Cloud Storage uploads)
 *   - Warehouse receiving & discrepancy escalation into `disputes`
 *   - Buyer receipt confirmation
 *   - Append-only `shipmentEvents` for every physical movement
 *   - Real-time stakeholder notifications & audit logs
 */

import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { MeasurementUnit, ShipmentStage, VerificationStatus } from '../../types';
import type {
  CanonicalShipmentStatus,
  EvidenceReference,
  InventoryDoc,
  LocationMap,
  OrderDoc,
  ProductDoc,
  ShipmentDoc,
} from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { appendShipmentEvent } from './shipmentEventService';
import {
  buildExternalEvidenceReference,
  normalizeOptionalExternalUrl,
} from './storageService';
import { createDispute } from './disputeService';
import { notifyBusinessMembers } from './notificationService';
import { recordAuditLog } from './auditService';

export async function createShipmentFromOrder(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  transporterId?: string | null;
  transporterName?: string;
  pickupLocation: LocationMap;
  destinationLocation: LocationMap;
  estimatedDeliveryTime?: string | null;
}): Promise<ShipmentDoc> {
  await verifyBusinessMembership(
    params.actorUserId,
    params.actorBusinessId,
    'shipments:create'
  );
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const orderSnap = await getDoc(orderRef);
  if (!orderSnap.exists()) throw new Error('Order not found.');
  const order = orderSnap.data() as OrderDoc;

  if (order.shipmentId) {
    const existing = await getDoc(doc(db, COLLECTIONS.SHIPMENTS, order.shipmentId));
    if (existing.exists()) return existing.data() as ShipmentDoc;
  }

  const pickupLoc: LocationMap = {
    label: (params.pickupLocation.label || order.supplierBusinessSnapshot.businessName || 'Origin').slice(0, 200),
    city: (params.pickupLocation.city || order.supplierBusinessSnapshot.city || 'Origin').slice(0, 100),
    state: (params.pickupLocation.state || order.supplierBusinessSnapshot.state || 'India').slice(0, 100),
    ...(params.pickupLocation.address ? { address: params.pickupLocation.address.slice(0, 300) } : {}),
    ...(params.pickupLocation.country ? { country: params.pickupLocation.country.slice(0, 100) } : {}),
  };
  const destLoc: LocationMap = {
    label: (params.destinationLocation.label || order.buyerBusinessSnapshot.businessName || 'Destination').slice(0, 200),
    city: (params.destinationLocation.city || order.buyerBusinessSnapshot.city || 'Destination').slice(0, 100),
    state: (params.destinationLocation.state || order.buyerBusinessSnapshot.state || 'India').slice(0, 100),
    ...(params.destinationLocation.address ? { address: params.destinationLocation.address.slice(0, 300) } : {}),
    ...(params.destinationLocation.country ? { country: params.destinationLocation.country.slice(0, 100) } : {}),
  };

  const ref = doc(collection(db, COLLECTIONS.SHIPMENTS));
  const shipmentCode = `SHP-${new Date().getFullYear()}-${Math.floor(500 + Math.random() * 499)}`;
  const qty = order.confirmedSnapshot?.quantity ?? order.quantity;
  const now = serverTimestamp() as unknown as ShipmentDoc['createdAt'];
  const isoNow = new Date().toISOString();

  const shipment: ShipmentDoc = {
    shipmentId: ref.id,
    shipmentCode,
    orderId: order.orderId,
    orderNumber: order.orderNumber ?? order.orderId,
    buyerBusinessId: order.buyerBusinessId,
    supplierBusinessId: order.supplierBusinessId,
    transporterId: params.transporterId ?? null,
    currentResponsibleBusinessId: params.actorBusinessId,
    vehicleType: null,
    vehicleNumber: null,
    deliveryCharges: null,
    pickupLocation: pickupLoc,
    destinationLocation: destLoc,
    estimatedDeliveryTime: params.estimatedDeliveryTime ?? order.requiredDeliveryDate ?? null,
    currentStatus: params.transporterId ? 'assigned' : 'preparing',
    productName: order.productNameSnapshot,
    quantity: qty,
    unit: order.unit,
    batchNumber: `LOT-${isoNow.slice(2, 10).replace(/-/g, '')}`,
    sourceName: order.supplierBusinessSnapshot.businessName,
    destinationName: order.buyerBusinessSnapshot.businessName,
    currentLocationLabel: 'Awaiting Dispatch & Live Bill Capture',
    latestUpdate: 'Shipment created from confirmed order.',
    assignedTransporterName: params.transporterName ?? order.transporterName ?? 'Unassigned',
    driverName: 'To be assigned',
    progressPercent: 18,
    distanceKm: 420,
    disputeIds: [],
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(ref, stripUndefined(shipment));
  await updateDoc(orderRef, {
    shipmentId: ref.id,
    orderStatus: 'preparing_for_dispatch',
    updatedAt: serverTimestamp(),
  });

  await appendShipmentEvent({
    shipmentId: ref.id,
    orderId: order.orderId,
    eventType: 'shipment_created',
    fromLocation: pickupLoc,
    toLocation: destLoc,
    fromBusinessId: order.supplierBusinessId,
    toBusinessId: order.buyerBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: qty,
    eventStatus: 'completed',
    notes: `Shipment ${shipmentCode} created for ${order.orderNumber ?? order.orderId}.`,
  }).catch(() => {});

  await notifyBusinessMembers(order.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'order_dispatched',
    title: `Shipment Created: ${shipmentCode}`,
    message: `Preparing ${qty} ${order.unit} of ${order.productNameSnapshot} for dispatch.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: ref.id,
    severity: 'info',
    dedupKey: `shipment_created_${ref.id}`,
  }).catch(() => {});

  return {
    ...shipment,
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

export async function assignTransporterToShipment(params: {
  actorUserId: string;
  actorBusinessId: string;
  shipmentId: string;
  transporterId: string;
  transporterBusinessId: string;
  transporterName: string;
  vehicleType: string;
  vehicleNumber: string;
  deliveryCharges?: number;
  stageKey: string;
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'shipments:create');
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const snap = await getDoc(shipRef);
  if (!snap.exists()) throw new Error('Shipment not found.');
  const shipment = snap.data() as ShipmentDoc;

  // Enforces unique transporter assignment per stageKey inside shipmentEvents
  await appendShipmentEvent({
    shipmentId: params.shipmentId,
    orderId: shipment.orderId,
    eventType: 'transporter_assigned',
    fromBusinessId: params.actorBusinessId,
    toBusinessId: params.transporterBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: shipment.quantity ?? null,
    eventStatus: 'completed',
    stageKey: params.stageKey,
    notes: `Assigned ${params.transporterName} (${params.vehicleType} · ${params.vehicleNumber}) for stage ${params.stageKey}.`,
  });

  await updateDoc(shipRef, {
    transporterId: params.transporterId,
    assignedTransporterName: params.transporterName,
    currentResponsibleBusinessId: params.transporterBusinessId,
    vehicleType: params.vehicleType,
    vehicleNumber: params.vehicleNumber,
    deliveryCharges: params.deliveryCharges ?? shipment.deliveryCharges,
    currentStatus: 'assigned',
    updatedAt: serverTimestamp(),
  });

  await notifyBusinessMembers(params.transporterBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'shipment_collected',
    title: `Shipment Assigned: ${shipment.shipmentCode ?? shipment.shipmentId}`,
    message: `Assigned ${params.vehicleType} (${params.vehicleNumber}) for stage ${params.stageKey}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: 'info',
    dedupKey: `transporter_assigned_${params.shipmentId}_${params.stageKey}`,
  }).catch(() => {});
}

export async function recordDispatchWithInvoice(params: {
  actorUserId: string;
  actorBusinessId: string;
  shipmentId: string;
  invoiceNumber: string;
  externalInvoiceUrl?: string | null;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  packageCount: number;
  batchNumber: string;
  senderName: string;
  transporterName: string;
  remarks?: string;
}): Promise<void> {
  await verifyBusinessMembership(
    params.actorUserId,
    params.actorBusinessId,
    'shipments:dispatch'
  );
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const shipSnap = await getDoc(shipRef);
  if (!shipSnap.exists()) throw new Error('Shipment not found.');
  const shipment = shipSnap.data() as ShipmentDoc;

  // Spark plan: no binary upload to Firebase Storage; save reference metadata + optional external URL
  const externalInvoiceUrl = normalizeOptionalExternalUrl(params.externalInvoiceUrl);

  const evidence: EvidenceReference = buildExternalEvidenceReference({
    type: externalInvoiceUrl ? 'external_invoice_url' : 'invoice_reference',
    externalUrl: externalInvoiceUrl,
    description: params.remarks
      ? `Invoice reference ${params.invoiceNumber} — ${params.remarks}`
      : `Invoice reference ${params.invoiceNumber} saved in Firestore (file not uploaded).`,
    capturedBy: params.actorUserId,
    invoiceNumber: params.invoiceNumber,
  });

  // Deduct physical stock & release reservation transactionally
  const orderRef = doc(db, COLLECTIONS.ORDERS, shipment.orderId);
  await runTransaction(db, async (tx) => {
    const oSnap = await tx.get(orderRef);
    const oData = oSnap.exists() ? (oSnap.data() as OrderDoc) : null;

    if (oData?.productId) {
      const prodRef = doc(db, COLLECTIONS.PRODUCTS, oData.productId);
      const prodSnap = await tx.get(prodRef);
      if (prodSnap.exists()) {
        const prod = prodSnap.data() as ProductDoc;
        const physical =
          prod.physicalQuantity ?? prod.availableQuantity + prod.reservedQuantity;
        const nextPhys = Math.max(0, physical - params.quantity);
        const nextRes = Math.max(0, prod.reservedQuantity - params.quantity);
        tx.update(prodRef, {
          physicalQuantity: nextPhys,
          reservedQuantity: nextRes,
          availableQuantity: Math.max(0, nextPhys - nextRes),
          updatedAt: serverTimestamp(),
        });
      }
    }

    tx.update(shipRef, {
      currentStatus: 'in_transit',
      progressPercent: Math.max(shipment.progressPercent ?? 0, 45),
      currentLocationLabel: `Dispatched from ${params.senderName}`,
      latestUpdate: externalInvoiceUrl
        ? `Invoice ${params.invoiceNumber} reference & external URL saved. In transit via ${params.transporterName}.`
        : `Invoice ${params.invoiceNumber} reference saved in Firestore (file not uploaded). In transit via ${params.transporterName}.`,
      invoice: stripUndefined({
        id: `invdoc-${Date.now().toString(36)}`,
        invoiceNumber: params.invoiceNumber,
        shipmentId: params.shipmentId,
        orderId: shipment.orderId,
        externalInvoiceUrl,
        isUploadedFile: false,
        capturedAt: new Date().toISOString(),
        capturedBy: params.actorUserId,
        isDemoOcr: true,
        extractedProductName: params.productName,
        extractedQuantity: params.quantity,
        extractedUnit: params.unit,
        extractedPackageCount: params.packageCount,
        extractedBatchNumber: params.batchNumber,
        extractedAmount: params.quantity * 15,
      }),
      updatedAt: serverTimestamp(),
    });

    if (oSnap.exists()) {
      tx.update(orderRef, {
        orderStatus: 'in_transit',
        updatedAt: serverTimestamp(),
      });
    }
  });

  await appendShipmentEvent({
    shipmentId: params.shipmentId,
    orderId: shipment.orderId,
    eventType: 'dispatch_recorded',
    fromLocation: shipment.pickupLocation,
    toLocation: shipment.destinationLocation,
    fromBusinessId: params.actorBusinessId,
    toBusinessId: shipment.buyerBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: params.quantity,
    eventStatus: 'completed',
    evidenceReferences: [evidence],
    notes: params.remarks || `Dispatched with invoice ${params.invoiceNumber}.`,
  });

  await notifyBusinessMembers(shipment.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'order_dispatched',
    title: `Dispatched: ${shipment.shipmentCode ?? shipment.shipmentId}`,
    message: `${params.quantity} ${params.unit} of ${params.productName} dispatched (Invoice ${params.invoiceNumber}).`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: 'info',
    dedupKey: `dispatch_${params.shipmentId}_${params.invoiceNumber}`,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.actorBusinessId,
    action: 'shipment.dispatch',
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    newValues: { quantity: params.quantity, invoiceNumber: params.invoiceNumber },
  }).catch(() => {});
}

export async function recordReceivingAndVerify(params: {
  actorUserId: string;
  actorBusinessId: string;
  shipmentId: string;
  receivedQuantity: number;
  productName: string;
  unit: MeasurementUnit;
  reportedIssueType?: VerificationStatus;
  conditionNotes?: string;
  discrepancyNote?: string;
  evidenceDescription?: string | null;
  externalEvidenceUrl?: string | null;
  isFinalBuyerReceipt?: boolean;
}): Promise<{ matched: boolean; disputeId?: string }> {
  await verifyBusinessMembership(
    params.actorUserId,
    params.actorBusinessId,
    'shipments:receive'
  );
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const snap = await getDoc(shipRef);
  if (!snap.exists()) throw new Error('Shipment not found.');
  const shipment = snap.data() as ShipmentDoc;

  const expectedQty = shipment.quantity ?? 0;
  const invoiceQty = shipment.invoice?.extractedQuantity ?? expectedQty;
  const productMatches =
    !shipment.productName ||
    params.productName.trim().toLowerCase() === shipment.productName.trim().toLowerCase();

  const normalizedEvidenceUrl = normalizeOptionalExternalUrl(params.externalEvidenceUrl);
  const evidenceDescription = (params.evidenceDescription ?? '').trim() || null;
  const evidenceReferences: EvidenceReference[] =
    normalizedEvidenceUrl || evidenceDescription
      ? [
          buildExternalEvidenceReference({
            type: normalizedEvidenceUrl ? 'external_evidence_url' : 'evidence_description',
            externalUrl: normalizedEvidenceUrl,
            description: evidenceDescription,
            capturedBy: params.actorUserId,
          }),
        ]
      : [];

  let issueType: VerificationStatus = 'fully_matched';
  if (params.reportedIssueType && params.reportedIssueType !== 'fully_matched') {
    issueType = params.reportedIssueType;
  } else if (!productMatches) {
    issueType = 'product_mismatch';
  } else if (params.receivedQuantity !== expectedQty) {
    issueType = 'quantity_mismatch';
  }

  const matched = issueType === 'fully_matched';
  let disputeId: string | undefined;

  if (!matched) {
    const dispute = await createDispute({
      actorUserId: params.actorUserId,
      initiatedByBusinessId: params.actorBusinessId,
      targetBusinessId: shipment.supplierBusinessId,
      orderId: shipment.orderId,
      shipmentId: params.shipmentId,
      disputeType: issueType,
      description:
        params.discrepancyNote?.trim() ||
        `Detected ${issueType.replace(/_/g, ' ')}: Expected ${expectedQty} ${params.unit}, Received ${params.receivedQuantity} ${params.unit}.`,
      evidenceDescription,
      externalEvidenceUrl: normalizedEvidenceUrl,
      evidenceReferences,
      expectedQuantity: expectedQty,
      actualQuantity: params.receivedQuantity,
      originalDispatchQuantity: expectedQty,
      originalInvoiceQuantity: invoiceQty,
      unit: params.unit,
    });
    disputeId = dispute.disputeId;
  }

  const nextStatus: CanonicalShipmentStatus = matched
    ? params.isFinalBuyerReceipt
      ? 'completed'
      : 'at_warehouse'
    : 'disputed';

  await updateDoc(shipRef, {
    currentStatus: nextStatus,
    progressPercent: params.isFinalBuyerReceipt ? 100 : Math.max(shipment.progressPercent ?? 0, 75),
    disputeIds: disputeId
      ? [disputeId, ...(shipment.disputeIds ?? [])]
      : shipment.disputeIds ?? [],
    latestUpdate: matched
      ? `Verified receipt of ${params.receivedQuantity} ${params.unit}.`
      : `Discrepancy flagged: ${issueType.replace(/_/g, ' ')} (${params.receivedQuantity - expectedQty} ${params.unit}).`,
    updatedAt: serverTimestamp(),
  });

  if (params.isFinalBuyerReceipt || !matched) {
    await updateDoc(doc(db, COLLECTIONS.ORDERS, shipment.orderId), {
      orderStatus: matched ? 'completed' : 'disputed',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  await appendShipmentEvent({
    shipmentId: params.shipmentId,
    orderId: shipment.orderId,
    eventType: matched
      ? params.isFinalBuyerReceipt
        ? 'buyer_receipt_confirmed'
        : 'warehouse_received'
      : 'quantity_mismatch_detected',
    fromBusinessId: shipment.currentResponsibleBusinessId,
    toBusinessId: params.actorBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: params.receivedQuantity,
    eventStatus: matched ? 'completed' : 'flagged',
    evidenceReferences,
    notes: params.conditionNotes || params.discrepancyNote || null,
  });

  await notifyBusinessMembers(shipment.supplierBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: matched ? 'goods_received' : 'quantity_mismatch',
    title: matched
      ? `Receipt Confirmed: ${shipment.shipmentCode ?? shipment.shipmentId}`
      : `Quantity Mismatch: ${shipment.shipmentCode ?? shipment.shipmentId}`,
    message: matched
      ? `${params.receivedQuantity} ${params.unit} of ${params.productName} verified intact.`
      : `Received ${params.receivedQuantity} vs Dispatched ${expectedQty} ${params.unit}. Dispute opened.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: matched ? 'success' : 'error',
    dedupKey: `receipt_${params.shipmentId}_${params.receivedQuantity}_${matched}`,
  }).catch(() => {});

  return { matched, disputeId };
}

export async function updateShipmentStatus(params: {
  actorUserId: string;
  actorBusinessId: string;
  shipmentId: string;
  status: CanonicalShipmentStatus;
  locationLabel: string;
  notes?: string;
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'shipments:read');
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const snap = await getDoc(shipRef);
  if (!snap.exists()) throw new Error('Shipment not found.');
  const shipment = snap.data() as ShipmentDoc;

  await updateDoc(shipRef, {
    currentStatus: params.status,
    currentLocationLabel: params.locationLabel,
    latestUpdate: params.notes || `Status updated to ${params.status}.`,
    updatedAt: serverTimestamp(),
  });

  await appendShipmentEvent({
    shipmentId: params.shipmentId,
    orderId: shipment.orderId,
    eventType:
      params.status === 'delivered'
        ? 'final_delivery'
        : params.status === 'picked_up'
        ? 'pickup_recorded'
        : 'in_transit_update',
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: shipment.quantity ?? null,
    eventStatus: params.status === 'delayed' ? 'delayed' : 'completed',
    notes: params.notes || `Updated to ${params.status} at ${params.locationLabel}.`,
  });
}

export async function getShipmentById(shipmentId: string): Promise<ShipmentDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.SHIPMENTS, shipmentId));
  return snap.exists() ? (snap.data() as ShipmentDoc) : null;
}

export function subscribeToShipmentsForBusiness(
  businessId: string,
  onData: (items: ShipmentDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const queries = [
    query(collection(db, COLLECTIONS.SHIPMENTS), where('buyerBusinessId', '==', businessId)),
    query(collection(db, COLLECTIONS.SHIPMENTS), where('supplierBusinessId', '==', businessId)),
    query(
      collection(db, COLLECTIONS.SHIPMENTS),
      where('currentResponsibleBusinessId', '==', businessId)
    ),
  ];

  const maps = queries.map(() => new Map<string, ShipmentDoc>());
  const emit = () => {
    const merged = new Map<string, ShipmentDoc>();
    for (const m of maps) {
      for (const [id, docData] of m.entries()) {
        merged.set(id, docData);
      }
    }
    const items = Array.from(merged.values()).sort((a, b) => {
      const aMs = Date.parse(
        typeof a.updatedAt === 'string'
          ? a.updatedAt
          : (a.updatedAt as { toDate?: () => Date })?.toDate?.()?.toISOString?.() ?? ''
      ) || 0;
      const bMs = Date.parse(
        typeof b.updatedAt === 'string'
          ? b.updatedAt
          : (b.updatedAt as { toDate?: () => Date })?.toDate?.()?.toISOString?.() ?? ''
      ) || 0;
      return bMs - aMs;
    });
    onData(items);
  };

  const unsubs = queries.map((q, idx) =>
    onSnapshot(
      q,
      (snap) => {
        const bucket = maps[idx];
        bucket.clear();
        snap.docs.forEach((d) => {
          bucket.set(d.id, d.data() as ShipmentDoc);
        });
        emit();
      },
      (err) => onError?.(err)
    )
  );

  return () => unsubs.forEach((u) => u());
}
