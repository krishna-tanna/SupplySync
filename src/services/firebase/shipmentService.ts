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

export async function requestTransporterForOrder(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  transporterId: string;
  transporterBusinessId: string;
  transporterName: string;
  pickupLocation: LocationMap;
  destinationLocation: LocationMap;
  pickupDate: string;
  pickupTime: string;
  totalWeight: number;
  weightUnit: string;
  vehicleId?: string | null;
  vehicleLabel?: string | null;
  notes?: string;
}): Promise<ShipmentDoc> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'shipments:create');
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const orderSnap = await getDoc(orderRef);
  if (!orderSnap.exists()) throw new Error('Order not found.');
  const order = orderSnap.data() as OrderDoc;

  const qty = order.confirmedSnapshot?.quantity ?? order.quantity;
  const isoNow = new Date().toISOString();
  const shipRef = order.shipmentId
    ? doc(db, COLLECTIONS.SHIPMENTS, order.shipmentId)
    : doc(collection(db, COLLECTIONS.SHIPMENTS));
  const existingShipSnap = order.shipmentId ? await getDoc(shipRef) : null;
  const shipmentCode =
    (existingShipSnap?.exists() && (existingShipSnap.data() as ShipmentDoc).shipmentCode) ||
    `SHP-${new Date().getFullYear()}-${Math.floor(500 + Math.random() * 499)}`;

  const pickupLoc: LocationMap = {
    label: params.pickupLocation.label || order.supplierBusinessSnapshot.businessName,
    city: params.pickupLocation.city || order.supplierBusinessSnapshot.city || 'Rajkot',
    state: params.pickupLocation.state || order.supplierBusinessSnapshot.state || 'Gujarat',
  };
  const destLoc: LocationMap = {
    label: params.destinationLocation.label || order.buyerBusinessSnapshot.businessName,
    city: params.destinationLocation.city || order.buyerBusinessSnapshot.city || 'Rajkot',
    state: params.destinationLocation.state || order.buyerBusinessSnapshot.state || 'Gujarat',
  };

  const payload: Partial<ShipmentDoc> = {
    shipmentId: shipRef.id,
    shipmentCode,
    orderId: order.orderId,
    orderNumber: order.orderNumber ?? order.orderId,
    buyerBusinessId: order.buyerBusinessId,
    supplierBusinessId: order.supplierBusinessId,
    transporterId: params.transporterId,
    requestedTransporterBusinessId: params.transporterBusinessId,
    currentResponsibleBusinessId: params.actorBusinessId,
    vehicleId: params.vehicleId ?? null,
    vehicleLabel: params.vehicleLabel ?? 'To be selected by transporter',
    vehicleType: params.vehicleLabel ?? null,
    vehicleNumber: null,
    deliveryCharges: null,
    pickupLocation: pickupLoc,
    destinationLocation: destLoc,
    pickupDate: params.pickupDate,
    pickupTime: params.pickupTime,
    totalWeight: params.totalWeight,
    weightUnit: params.weightUnit,
    transportStatus: 'requested',
    orderedQuantity: qty,
    estimatedDeliveryTime: order.requiredDeliveryDate ?? null,
    currentStatus: 'preparing',
    productName: order.productNameSnapshot,
    quantity: qty,
    unit: order.unit,
    batchNumber: `LOT-${isoNow.slice(2, 10).replace(/-/g, '')}`,
    sourceName: order.supplierBusinessSnapshot.businessName,
    destinationName: order.buyerBusinessSnapshot.businessName,
    currentLocationLabel: `Transport request sent to ${params.transporterName}`,
    latestUpdate: `Awaiting ${params.transporterName} acceptance for pickup on ${params.pickupDate} ${params.pickupTime}.`,
    assignedTransporterName: params.transporterName,
    driverName: 'To be assigned',
    progressPercent: 20,
    distanceKm: 15,
    disputeIds: [],
    updatedAt: serverTimestamp() as unknown as ShipmentDoc['updatedAt'],
  };

  if (existingShipSnap?.exists()) {
    await updateDoc(shipRef, stripUndefined(payload));
  } else {
    await setDoc(
      shipRef,
      stripUndefined({
        ...payload,
        createdAt: serverTimestamp() as unknown as ShipmentDoc['createdAt'],
      })
    );
  }

  await updateDoc(
    orderRef,
    stripUndefined({
      shipmentId: shipRef.id,
      transporterBusinessId: params.transporterBusinessId,
      transporterName: params.transporterName,
      vehicleId: params.vehicleId ?? null,
      vehicleLabel: params.vehicleLabel ?? null,
      pickupDate: params.pickupDate,
      pickupTime: params.pickupTime,
      totalWeight: params.totalWeight,
      weightUnit: params.weightUnit,
      transportStatus: 'requested',
      orderStatus: 'preparing_for_dispatch',
      updatedAt: serverTimestamp(),
    })
  );

  await appendShipmentEvent({
    shipmentId: shipRef.id,
    orderId: order.orderId,
    eventType: 'transporter_assigned',
    fromLocation: pickupLoc,
    toLocation: destLoc,
    fromBusinessId: params.actorBusinessId,
    toBusinessId: params.transporterBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: qty,
    eventStatus: 'in_progress',
    stageKey: 'transport_request',
    notes:
      params.notes ||
      `Requested ${params.transporterName} for ${qty} ${order.unit} (${params.totalWeight} ${params.weightUnit}) pickup on ${params.pickupDate} at ${params.pickupTime}.`,
  }).catch(() => {});

  // Notifications matrix — Step 3
  await notifyBusinessMembers(params.transporterBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'shipment_collected',
    title: `New Transport Request: ${order.orderNumber ?? order.orderId}`,
    message: `Pickup ${qty} ${order.unit} of ${order.productNameSnapshot} (${params.totalWeight} ${params.weightUnit}) from ${pickupLoc.label} to ${destLoc.label} on ${params.pickupDate} ${params.pickupTime}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: shipRef.id,
    severity: 'info',
    dedupKey: `transport_req_${shipRef.id}_${params.pickupDate}`,
  }).catch(() => {});

  await notifyBusinessMembers(order.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'shipment_collected',
    title: `Transporter ${params.transporterName} has been suggested for your order.`,
    message: `Order ${order.orderNumber ?? order.orderId}: Pickup requested for ${params.pickupDate} at ${params.pickupTime}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: shipRef.id,
    severity: 'info',
    dedupKey: `transport_suggested_buyer_${shipRef.id}`,
  }).catch(() => {});

  await notifyBusinessMembers(order.supplierBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'shipment_collected',
    title: `Transport Request Sent: ${order.orderNumber ?? order.orderId}`,
    message: `Waiting for ${params.transporterName} to accept pickup on ${params.pickupDate} at ${params.pickupTime}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: shipRef.id,
    severity: 'info',
    dedupKey: `transport_suggested_supplier_${shipRef.id}`,
  }).catch(() => {});

  return {
    ...(payload as ShipmentDoc),
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

export async function respondToTransportRequest(params: {
  actorUserId: string;
  actorBusinessId: string;
  shipmentId: string;
  accept: boolean;
  vehicleId?: string;
  vehicleLabel?: string;
  vehicleType?: string;
  vehicleNumber?: string;
  notes?: string;
}): Promise<void> {
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const snap = await getDoc(shipRef);
  if (!snap.exists()) throw new Error('Transport request / shipment not found.');
  const shipment = snap.data() as ShipmentDoc;

  if (params.accept) {
    await updateDoc(
      shipRef,
      stripUndefined({
        currentResponsibleBusinessId: params.actorBusinessId,
        vehicleId: params.vehicleId ?? shipment.vehicleId ?? null,
        vehicleLabel: params.vehicleLabel ?? shipment.vehicleLabel ?? null,
        vehicleType: params.vehicleType ?? shipment.vehicleType ?? null,
        vehicleNumber: params.vehicleNumber ?? shipment.vehicleNumber ?? null,
        transportStatus: 'accepted',
        // IMPORTANT: Do NOT mark as dispatched when transporter merely accepts!
        currentStatus: 'assigned',
        progressPercent: Math.max(shipment.progressPercent ?? 0, 28),
        latestUpdate: `Accepted by ${shipment.assignedTransporterName ?? 'Transporter'} (${params.vehicleLabel ?? 'vehicle assigned'}). Awaiting supplier dispatch & bill.`,
        updatedAt: serverTimestamp(),
      })
    );

    await updateDoc(
      doc(db, COLLECTIONS.ORDERS, shipment.orderId),
      stripUndefined({
        transporterBusinessId: params.actorBusinessId,
        transporterName: shipment.assignedTransporterName ?? null,
        vehicleId: params.vehicleId ?? null,
        vehicleLabel: params.vehicleLabel ?? null,
        transportStatus: 'accepted',
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    await updateDoc(shipRef, {
      transportStatus: 'declined',
      currentStatus: 'preparing',
      latestUpdate: `Transport request declined by ${shipment.assignedTransporterName ?? 'Transporter'}.`,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, COLLECTIONS.ORDERS, shipment.orderId), {
      transportStatus: 'declined',
      updatedAt: serverTimestamp(),
    });
  }

  await appendShipmentEvent({
    shipmentId: params.shipmentId,
    orderId: shipment.orderId,
    eventType: params.accept ? 'transporter_accepted' : 'transporter_rejected',
    fromBusinessId: shipment.supplierBusinessId,
    toBusinessId: params.actorBusinessId,
    responsibleUserId: params.actorUserId,
    responsibleBusinessId: params.actorBusinessId,
    quantity: shipment.quantity ?? null,
    eventStatus: params.accept ? 'completed' : 'rejected',
    notes:
      params.notes ||
      (params.accept
        ? `Accepted assignment with vehicle ${params.vehicleLabel ?? ''}.`
        : 'Declined transportation request.'),
  }).catch(() => {});

  const title = params.accept
    ? `Transporter Accepted: ${shipment.orderNumber ?? shipment.shipmentCode}`
    : `Transporter Declined: ${shipment.orderNumber ?? shipment.shipmentCode}`;
  const msg = params.accept
    ? `${shipment.assignedTransporterName} accepted using ${params.vehicleLabel ?? 'assigned vehicle'}. Ready for supplier dispatch.`
    : `${shipment.assignedTransporterName} declined the transport request.`;

  await notifyBusinessMembers(shipment.supplierBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: params.accept ? 'supplier_accepted' : 'supplier_rejected',
    title,
    message: msg,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: params.accept ? 'success' : 'warning',
    dedupKey: `trn_resp_sup_${params.shipmentId}_${params.accept}`,
  }).catch(() => {});

  await notifyBusinessMembers(shipment.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: params.accept ? 'supplier_accepted' : 'supplier_rejected',
    title,
    message: msg,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: params.accept ? 'success' : 'warning',
    dedupKey: `trn_resp_buy_${params.shipmentId}_${params.accept}`,
  }).catch(() => {});

  await notifyBusinessMembers(params.actorBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'supplier_accepted',
    title: params.accept ? `Assignment Confirmed: ${shipment.orderNumber ?? shipment.shipmentCode}` : `Request Declined`,
    message: params.accept
      ? `You accepted pickup with ${params.vehicleLabel ?? 'assigned vehicle'}. Wait for supplier handover.`
      : `You declined the transportation request.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: params.accept ? 'success' : 'info',
    dedupKey: `trn_resp_self_${params.shipmentId}_${params.accept}`,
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
  totalWeight?: number;
  weightUnit?: string;
  vehicleLabel?: string;
  dispatchDate?: string;
  dispatchTime?: string;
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

    const orderedQty =
      oData?.confirmedSnapshot?.quantity ?? oData?.quantity ?? shipment.orderedQuantity ?? shipment.quantity ?? params.quantity;
    const dispatchMismatch = params.quantity !== orderedQty;

    tx.update(
      shipRef,
      stripUndefined({
        currentStatus: 'dispatched',
        transportStatus: shipment.transportStatus === 'accepted' ? 'accepted' : shipment.transportStatus ?? 'requested',
        progressPercent: Math.max(shipment.progressPercent ?? 0, 50),
        billNumber: params.invoiceNumber,
        orderedQuantity: orderedQty,
        dispatchedQuantity: params.quantity,
        quantity: params.quantity,
        unit: params.unit,
        totalWeight: params.totalWeight ?? shipment.totalWeight ?? null,
        weightUnit: params.weightUnit ?? shipment.weightUnit ?? 'kg',
        vehicleLabel: params.vehicleLabel ?? shipment.vehicleLabel ?? null,
        dispatchDate: params.dispatchDate ?? new Date().toISOString().split('T')[0],
        dispatchTime: params.dispatchTime ?? null,
        dispatchRemarks: params.remarks ?? null,
        discrepancyFlag: dispatchMismatch,
        currentLocationLabel: `Dispatched from ${params.senderName}`,
        latestUpdate: dispatchMismatch
          ? `Dispatched ${params.quantity} ${params.unit} (ordered ${orderedQty} ${params.unit} — discrepancy recorded). Bill #${params.invoiceNumber}.`
          : `Dispatched ${params.quantity} ${params.unit} with bill #${params.invoiceNumber} via ${params.transporterName}.`,
        invoice: stripUndefined({
          id: `invdoc-${Date.now().toString(36)}`,
          invoiceNumber: params.invoiceNumber,
          shipmentId: params.shipmentId,
          orderId: shipment.orderId,
          externalInvoiceUrl,
          isUploadedFile: false,
          capturedAt: new Date().toISOString(),
          capturedBy: params.actorUserId,
          isDemoOcr: false,
          extractedProductName: params.productName,
          extractedQuantity: params.quantity,
          extractedUnit: params.unit,
          extractedPackageCount: params.packageCount,
          extractedBatchNumber: params.batchNumber,
          extractedAmount: 0,
        }),
        updatedAt: serverTimestamp(),
      })
    );

    if (oSnap.exists()) {
      tx.update(orderRef, {
        orderStatus: 'dispatched',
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
    notes: params.remarks || `Dispatched ${params.quantity} ${params.unit} with bill #${params.invoiceNumber}.`,
  });

  // Notifications matrix — Step 5
  await notifyBusinessMembers(shipment.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'order_dispatched',
    title: 'Your order has been dispatched.',
    message: `${params.quantity} ${params.unit} of ${params.productName} dispatched (Bill #${params.invoiceNumber}) via ${params.transporterName}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: 'info',
    dedupKey: `dispatch_buyer_${params.shipmentId}_${params.invoiceNumber}`,
  }).catch(() => {});

  await notifyBusinessMembers(params.actorBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: 'order_dispatched',
    title: `Dispatch Confirmed: ${shipment.shipmentCode ?? shipment.shipmentId}`,
    message: `Bill #${params.invoiceNumber} recorded for ${params.quantity} ${params.unit} of ${params.productName}.`,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: 'success',
    dedupKey: `dispatch_sup_${params.shipmentId}_${params.invoiceNumber}`,
  }).catch(() => {});

  const trnBizId = shipment.requestedTransporterBusinessId ?? shipment.currentResponsibleBusinessId;
  if (trnBizId && trnBizId !== params.actorBusinessId) {
    await notifyBusinessMembers(trnBizId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: 'shipment_collected',
      title: `Handover Confirmed — Ready for Pickup: ${shipment.shipmentCode ?? shipment.shipmentId}`,
      message: `Supplier confirmed handover of ${params.quantity} ${params.unit} (Bill #${params.invoiceNumber}). Please confirm physical pickup.`,
      relatedCollection: COLLECTIONS.SHIPMENTS,
      relatedDocumentId: params.shipmentId,
      severity: 'info',
      dedupKey: `dispatch_trn_${params.shipmentId}_${params.invoiceNumber}`,
    }).catch(() => {});
  }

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

  const expectedQty = shipment.dispatchedQuantity ?? shipment.quantity ?? 0;
  const orderedQty = shipment.orderedQuantity ?? expectedQty;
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
  } else if (params.receivedQuantity !== expectedQty || expectedQty !== orderedQty) {
    issueType = params.receivedQuantity < expectedQty ? 'partially_received' : 'quantity_mismatch';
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
        `Detected ${issueType.replace(/_/g, ' ')}: Ordered ${orderedQty} / Dispatched ${expectedQty} / Received ${params.receivedQuantity} ${params.unit}.`,
      evidenceDescription,
      externalEvidenceUrl: normalizedEvidenceUrl,
      evidenceReferences,
      expectedQuantity: orderedQty,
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
    receivedQuantity: params.receivedQuantity,
    receiptOutcome: issueType,
    receivedAt: new Date().toISOString(),
    discrepancyFlag: !matched,
    progressPercent: params.isFinalBuyerReceipt ? 100 : Math.max(shipment.progressPercent ?? 0, 75),
    disputeIds: disputeId
      ? [disputeId, ...(shipment.disputeIds ?? [])]
      : shipment.disputeIds ?? [],
    latestUpdate: matched
      ? `Successfully delivered & received: ${params.receivedQuantity} ${params.unit} verified.`
      : `Discrepancy flagged (${issueType.replace(/_/g, ' ')}): Ordered ${orderedQty} / Dispatched ${expectedQty} / Received ${params.receivedQuantity} ${params.unit}.`,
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

  // Notifications matrix — Step 7 (all 3 stakeholders)
  const rTitle = matched
    ? `Receipt Confirmed: ${shipment.shipmentCode ?? shipment.shipmentId}`
    : `Discrepancy Flagged: ${shipment.shipmentCode ?? shipment.shipmentId}`;
  const rMsg = matched
    ? `${params.receivedQuantity} ${params.unit} of ${params.productName} verified intact (Ordered ${orderedQty} / Dispatched ${expectedQty} / Received ${params.receivedQuantity}).`
    : `Ordered ${orderedQty} / Dispatched ${expectedQty} / Received ${params.receivedQuantity} ${params.unit} (${issueType.replace(/_/g, ' ')}). Original records preserved.`;

  await notifyBusinessMembers(shipment.supplierBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: matched ? 'goods_received' : 'quantity_mismatch',
    title: rTitle,
    message: rMsg,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: matched ? 'success' : 'error',
    dedupKey: `receipt_sup_${params.shipmentId}_${params.receivedQuantity}_${matched}`,
  }).catch(() => {});

  await notifyBusinessMembers(params.actorBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType: matched ? 'goods_received' : 'quantity_mismatch',
    title: matched ? `Receipt Saved: ${shipment.shipmentCode ?? shipment.shipmentId}` : rTitle,
    message: rMsg,
    relatedCollection: COLLECTIONS.SHIPMENTS,
    relatedDocumentId: params.shipmentId,
    severity: matched ? 'success' : 'warning',
    dedupKey: `receipt_buy_${params.shipmentId}_${params.receivedQuantity}_${matched}`,
  }).catch(() => {});

  const trnBizId = shipment.requestedTransporterBusinessId ?? shipment.currentResponsibleBusinessId;
  if (trnBizId && trnBizId !== params.actorBusinessId && trnBizId !== shipment.supplierBusinessId) {
    await notifyBusinessMembers(trnBizId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: matched ? 'goods_received' : 'quantity_mismatch',
      title: matched ? `Delivery Completed: ${shipment.shipmentCode ?? shipment.shipmentId}` : rTitle,
      message: rMsg,
      relatedCollection: COLLECTIONS.SHIPMENTS,
      relatedDocumentId: params.shipmentId,
      severity: matched ? 'success' : 'warning',
      dedupKey: `receipt_trn_${params.shipmentId}_${params.receivedQuantity}_${matched}`,
    }).catch(() => {});
  }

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
  const db = getFirebaseDb();
  const shipRef = doc(db, COLLECTIONS.SHIPMENTS, params.shipmentId);
  const snap = await getDoc(shipRef);
  if (!snap.exists()) throw new Error('Shipment not found.');
  const shipment = snap.data() as ShipmentDoc;

  const progress =
    params.status === 'picked_up'
      ? 60
      : params.status === 'in_transit'
      ? 75
      : params.status === 'delivered'
      ? 92
      : shipment.progressPercent ?? 40;

  await updateDoc(shipRef, {
    currentStatus: params.status,
    transportStatus:
      params.status === 'picked_up'
        ? 'picked_up'
        : params.status === 'in_transit'
        ? 'in_transit'
        : params.status === 'delivered'
        ? 'delivered'
        : shipment.transportStatus ?? 'accepted',
    progressPercent: progress,
    currentLocationLabel: params.locationLabel,
    latestUpdate: params.notes || `Status updated to ${params.status.replace(/_/g, ' ')}.`,
    updatedAt: serverTimestamp(),
  });

  if (params.status === 'in_transit' || params.status === 'delivered') {
    await updateDoc(doc(db, COLLECTIONS.ORDERS, shipment.orderId), {
      orderStatus: params.status,
      ...(params.status === 'delivered' ? { transportStatus: 'delivered' } : { transportStatus: 'in_transit' }),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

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
  }).catch(() => {});

  // Notifications matrix — Step 6
  if (params.status === 'delivered') {
    await notifyBusinessMembers(shipment.buyerBusinessId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: 'goods_received',
      title: 'Your shipment has arrived. Please verify the received products.',
      message: `${shipment.shipmentCode ?? shipment.shipmentId} delivered at ${params.locationLabel}. Please confirm received quantities.`,
      relatedCollection: COLLECTIONS.SHIPMENTS,
      relatedDocumentId: params.shipmentId,
      severity: 'success',
      dedupKey: `delivered_buy_${params.shipmentId}`,
    }).catch(() => {});

    await notifyBusinessMembers(shipment.supplierBusinessId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: 'goods_received',
      title: `Delivery Update: ${shipment.shipmentCode ?? shipment.shipmentId}`,
      message: `Transporter confirmed arrival & delivery at ${params.locationLabel}. Awaiting retailer receipt verification.`,
      relatedCollection: COLLECTIONS.SHIPMENTS,
      relatedDocumentId: params.shipmentId,
      severity: 'info',
      dedupKey: `delivered_sup_${params.shipmentId}`,
    }).catch(() => {});

    await notifyBusinessMembers(params.actorBusinessId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: 'goods_received',
      title: `Delivery Confirmed: ${shipment.shipmentCode ?? shipment.shipmentId}`,
      message: `Marked as delivered at ${params.locationLabel}.`,
      relatedCollection: COLLECTIONS.SHIPMENTS,
      relatedDocumentId: params.shipmentId,
      severity: 'success',
      dedupKey: `delivered_self_${params.shipmentId}`,
    }).catch(() => {});
  }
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
    query(
      collection(db, COLLECTIONS.SHIPMENTS),
      where('requestedTransporterBusinessId', '==', businessId)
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
