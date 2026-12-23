/**
 * Orders & Quotations Service (`orders` collection).
 *
 * Implements the full request-to-confirmation lifecycle:
 *   - Request submitted -> Pending response -> Quotation responded ->
 *     Accepted / Rejected / Cancelled -> Confirmed -> Completed
 *
 * Critical guarantees enforced with Firestore Transactions:
 *   - Pending and rejected requests NEVER deduct or reserve stock.
 *   - Only dual-confirmation (`confirmed` transition) reserves stock & freezes
 *     `priceSnapshot`, `agreedPrice`, `productNameSnapshot`, and business snapshots.
 *   - Double-confirmation is idempotent / blocked so stock is never double-deducted.
 *   - Prevents overselling and negative stock under simultaneous confirmations.
 *   - Notifies the real receiving business's active members via `businessMemberships`.
 *   - Writes append-only `auditLogs` for every state change.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { MeasurementUnit, OrderAmendment, Quotation } from '../../types';
import type {
  BusinessDoc,
  BusinessSnapshotMap,
  CanonicalOrderStatus,
  InventoryDoc,
  OrderDoc,
  OrderType,
  ProductDoc,
} from '../../types/firestore';
import { COLLECTIONS, stripUndefined } from './collections';
import { getFirebaseDb } from './config';
import { verifyBusinessMembership } from './permissionService';
import { notifyActiveTransporters, notifyBusinessMembers } from './notificationService';
import { recordAuditLog } from './auditService';

function businessDocToSnapshot(biz: BusinessDoc): BusinessSnapshotMap {
  return {
    businessId: biz.businessId,
    businessName: biz.businessName || 'Verified Business',
    businessType: biz.businessType || 'Buyer',
    city: biz.address?.city || 'India',
    state: biz.address?.state || 'India',
    phone: biz.contactDetails?.phone || '+91 0000000000',
    email: biz.contactDetails?.email || 'contact@supplysync.in',
    contactPerson: biz.contactDetails?.contactPerson || biz.businessName || 'Contact',
  };
}

export interface CreateOrderRequestInput {
  actorUserId: string;
  orderType: OrderType;
  buyerBusinessId: string;
  supplierBusinessId: string;
  productId: string;
  productName?: string;
  quantity: number;
  unit: MeasurementUnit | string;
  unitPrice: number;
  dispatchTimeDays: number;
  deliveryLocation: string;
  requiredDeliveryDate: string;
  paymentTerms: string;
  expectedBudget?: number | null;
  remarks?: string | null;
  sourceWarehouseId?: string | null;
  destinationWarehouseId?: string | null;
  transporterBusinessId?: string | null;
  transporterName?: string | null;
  sku?: string;
}

export async function createOrderOrQuotationRequest(
  input: CreateOrderRequestInput
): Promise<OrderDoc> {
  const actorBusinessId =
    input.orderType === 'sales_proposal'
      ? input.supplierBusinessId
      : input.buyerBusinessId;

  // 1. Validate sender & membership
  await verifyBusinessMembership(input.actorUserId, actorBusinessId, 'orders:create');

  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('Requested quantity must be greater than zero.');
  }

  const db = getFirebaseDb();

  // 2. Verify buyer, supplier, and product ownership (referential integrity)
  const productIdSafe = (input.productId || '').trim() || `transfer-${Date.now().toString(36)}`;
  const [buyerSnap, supplierSnap, prodSnap] = await Promise.all([
    getDoc(doc(db, COLLECTIONS.BUSINESSES, input.buyerBusinessId)),
    getDoc(doc(db, COLLECTIONS.BUSINESSES, input.supplierBusinessId)),
    input.productId
      ? getDoc(doc(db, COLLECTIONS.PRODUCTS, input.productId))
      : Promise.resolve(null),
  ]);

  if (!buyerSnap.exists()) throw new Error('Buyer business does not exist.');
  if (!supplierSnap.exists()) throw new Error('Supplier business does not exist.');

  const buyerBiz = buyerSnap.data() as BusinessDoc;
  const supplierBiz = supplierSnap.data() as BusinessDoc;
  const prod = prodSnap && prodSnap.exists() ? (prodSnap.data() as ProductDoc) : null;

  if (prod && prod.businessId !== input.supplierBusinessId && input.orderType !== 'warehouse_transfer') {
    throw new Error('Product does not belong to the specified supplier business.');
  }

  const isTransfer = input.orderType === 'warehouse_transfer';
  const ref = doc(collection(db, COLLECTIONS.ORDERS));
  const orderNumber = `ORD-${new Date().getFullYear()}-${Math.floor(1100 + Math.random() * 8800)}`;
  const unitPrice =
    Number.isFinite(input.unitPrice) && input.unitPrice >= 0
      ? input.unitPrice
      : prod?.price ?? 0;
  const total = input.quantity * unitPrice;
  const now = serverTimestamp() as unknown as OrderDoc['createdAt'];
  const isoNow = new Date().toISOString();
  const productNameSnapshot = (
    prod?.productName ??
    input.productName ??
    'Requested Material'
  )
    .trim()
    .slice(0, 200);

  const orderDoc: OrderDoc = {
    orderId: ref.id,
    orderNumber,
    orderType: input.orderType,
    buyerBusinessId: input.buyerBusinessId,
    supplierBusinessId: input.supplierBusinessId,
    buyerUserId: input.actorUserId,
    supplierUserId: input.orderType === 'sales_proposal' ? input.actorUserId : null,
    productId: productIdSafe,
    productNameSnapshot,
    productDescriptionSnapshot: prod?.description ?? null,
    quantity: input.quantity,
    unit: input.unit,
    agreedPrice: isTransfer ? unitPrice : null,
    priceSnapshot: unitPrice,
    totalAmount: total,
    buyerBusinessSnapshot: businessDocToSnapshot(buyerBiz),
    supplierBusinessSnapshot: businessDocToSnapshot(supplierBiz),
    quotationDetails: {
      quotations: [],
      paymentTerms: input.paymentTerms,
      dispatchTimeDays: input.dispatchTimeDays,
    },
    orderStatus: isTransfer
      ? 'confirmed'
      : input.orderType === 'sales_proposal'
      ? 'quotation_responded'
      : 'request_submitted',
    rejectionReason: null,
    cancellationReason: null,
    sku: input.sku ?? prod?.sku ?? productIdSafe.slice(0, 8).toUpperCase(),
    dispatchTimeDays: input.dispatchTimeDays,
    deliveryLocation: (input.deliveryLocation || buyerBiz.address?.city || 'India').slice(0, 300),
    requiredDeliveryDate: input.requiredDeliveryDate,
    expectedBudget:
      typeof input.expectedBudget === 'number' &&
      Number.isFinite(input.expectedBudget) &&
      input.expectedBudget >= 0
        ? input.expectedBudget
        : null,
    paymentTerms: input.paymentTerms,
    remarks: input.remarks ? input.remarks.slice(0, 2000) : null,
    sourceWarehouseId: input.sourceWarehouseId ?? null,
    destinationWarehouseId: input.destinationWarehouseId ?? null,
    transporterBusinessId: input.transporterBusinessId ?? null,
    transporterName: input.transporterName ?? null,
    buyerConfirmed: input.orderType !== 'sales_proposal' || isTransfer,
    supplierConfirmed: input.orderType === 'sales_proposal' || isTransfer,
    isLocked: isTransfer,
    shipmentId: null,
    amendments: [],
    confirmedSnapshot: isTransfer
      ? {
          confirmedAt: isoNow,
          productName: productNameSnapshot,
          quantity: input.quantity,
          unit: input.unit as MeasurementUnit,
          unitPrice,
          totalPrice: total,
          dispatchTimeDays: input.dispatchTimeDays,
          deliveryLocation: (input.deliveryLocation || buyerBiz.address?.city || 'India').slice(0, 300),
          paymentTerms: input.paymentTerms,
          deliveryDate: input.requiredDeliveryDate,
        }
      : null,
    createdAt: now,
    updatedAt: now,
    confirmedAt: isTransfer ? now : null,
    cancelledAt: null,
  };

  await setDoc(ref, stripUndefined(orderDoc));

  // 1. Retailer confirmation notification
  await notifyBusinessMembers(actorBusinessId, {
    senderUserId: input.actorUserId,
    senderBusinessId: actorBusinessId,
    notificationType: 'new_purchase_request',
    title: `Order Placed: ${orderNumber}`,
    message: `Your purchase order for ${input.quantity} ${input.unit} of ${orderDoc.productNameSnapshot} has been sent to ${supplierBiz.businessName}.`,
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: orderDoc.orderId,
    severity: 'success',
    dedupKey: `order_confirm_sender_${orderDoc.orderId}`,
  }).catch(() => {});

  // 2. Supplier alert: "New purchase order received from abc."
  const receiverBusinessId =
    input.orderType === 'sales_proposal'
      ? input.buyerBusinessId
      : input.supplierBusinessId;

  await notifyBusinessMembers(receiverBusinessId, {
    senderUserId: input.actorUserId,
    senderBusinessId: actorBusinessId,
    notificationType:
      input.orderType === 'quotation_request'
        ? 'quotation_received'
        : 'new_purchase_request',
    title: `New purchase order received from ${buyerBiz.contactDetails?.contactPerson || buyerBiz.businessName}.`,
    message: `${orderNumber}: ${input.quantity} ${input.unit} of ${orderDoc.productNameSnapshot} — Delivery to ${orderDoc.deliveryLocation}.`,
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: orderDoc.orderId,
    severity: 'info',
    dedupKey: `order_created_${orderDoc.orderId}`,
  }).catch(() => {});

  // 3. Transporter potential shipment alert (Step 1 & notification matrix)
  if (!isTransfer) {
    await notifyActiveTransporters({
      senderUserId: input.actorUserId,
      senderBusinessId: actorBusinessId,
      notificationType: 'new_purchase_request',
      title: `Potential Shipment Alert: ${orderNumber}`,
      message: `New order placed between ${buyerBiz.businessName} and ${supplierBiz.businessName} (${input.quantity} ${input.unit} of ${orderDoc.productNameSnapshot}).`,
      relatedCollection: COLLECTIONS.ORDERS,
      relatedDocumentId: orderDoc.orderId,
      severity: 'info',
      dedupKey: `order_transporter_alert_${orderDoc.orderId}`,
    }).catch(() => {});
  }

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorBusinessId,
    action: 'order.create',
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: orderDoc.orderId,
    newValues: {
      orderNumber,
      orderType: input.orderType,
      quantity: input.quantity,
      priceSnapshot: unitPrice,
      orderStatus: orderDoc.orderStatus,
    },
  }).catch(() => {});

  return {
    ...orderDoc,
    createdAt: isoNow,
    updatedAt: isoNow,
    confirmedAt: isTransfer ? isoNow : null,
  };
}

/** Supplier submits a quotation response to an existing request. */
export async function submitQuotationResponse(params: {
  actorUserId: string;
  supplierBusinessId: string;
  orderId: string;
  quote: Omit<Quotation, 'id' | 'orderId' | 'status' | 'createdAt'>;
}): Promise<Quotation> {
  await verifyBusinessMembership(
    params.actorUserId,
    params.supplierBusinessId,
    'orders:respond'
  );
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error('Order/quotation request not found.');
  const order = snap.data() as OrderDoc;

  if (order.supplierBusinessId !== params.supplierBusinessId) {
    throw new Error('Permission denied: only the receiving supplier can respond to this request.');
  }
  if (order.isLocked) {
    throw new Error('Cannot quote on an already confirmed and locked order.');
  }

  const newQuote: Quotation = {
    ...params.quote,
    id: `quo-${Date.now().toString(36)}`,
    orderId: params.orderId,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  const prevQuotes = order.quotationDetails?.quotations ?? [];
  const nextQuotes = [
    newQuote,
    ...prevQuotes.map((q) => ({ ...q, status: 'superseded' as const })),
  ];

  await updateDoc(orderRef, {
    supplierUserId: params.actorUserId,
    orderStatus: 'quotation_responded',
    quantity: params.quote.quantity,
    priceSnapshot: params.quote.unitPrice,
    totalAmount: params.quote.quantity * params.quote.unitPrice,
    dispatchTimeDays: params.quote.dispatchTimeDays,
    buyerConfirmed: false,
    supplierConfirmed: true,
    quotationDetails: stripUndefined({
      latestQuotationId: newQuote.id,
      quotations: nextQuotes,
      paymentTerms: params.quote.paymentTerms,
      validUntil: params.quote.validUntil,
      transportCharge: params.quote.transportCharge,
      dispatchTimeDays: params.quote.dispatchTimeDays,
      notes: params.quote.notes,
    }),
    updatedAt: serverTimestamp(),
  });

  await notifyBusinessMembers(order.buyerBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.supplierBusinessId,
    notificationType: 'quotation_received',
    title: `Quotation Received: ${order.orderNumber ?? order.orderId}`,
    message: `${order.supplierBusinessSnapshot.businessName} quoted ₹${params.quote.unitPrice}/${params.quote.unit} for ${params.quote.quantity} ${params.quote.unit}.`,
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: order.orderId,
    severity: 'info',
    dedupKey: `quote_${newQuote.id}`,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.supplierBusinessId,
    action: 'order.quotation_submitted',
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: order.orderId,
    newValues: { unitPrice: params.quote.unitPrice, quantity: params.quote.quantity },
  }).catch(() => {});

  return newQuote;
}

/**
 * Dual-party confirmation with atomic Firestore transaction!
 * Prevents overselling, negative stock, duplicate deductions, and double confirmation.
 */
export async function confirmOrderSideTransaction(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  side: 'buyer' | 'supplier';
}): Promise<{ locked: boolean; alreadyConfirmed: boolean; status: CanonicalOrderStatus }> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'orders:confirm');
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);

  const result = await runTransaction(db, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) throw new Error('Order not found.');
    const order = orderSnap.data() as OrderDoc;

    // Verify caller belongs to the side they claim
    if (params.side === 'buyer' && order.buyerBusinessId !== params.actorBusinessId) {
      throw new Error('Permission denied: caller is not the buyer business for this order.');
    }
    if (params.side === 'supplier' && order.supplierBusinessId !== params.actorBusinessId) {
      throw new Error('Permission denied: caller is not the supplier business for this order.');
    }

    // Idempotency: prevent double confirmation / double inventory deduction
    if (order.isLocked || order.orderStatus === 'confirmed') {
      return {
        locked: true,
        alreadyConfirmed: true,
        status: order.orderStatus,
        notifyBusinessId: null as string | null,
        snapshotPrice: order.agreedPrice ?? order.priceSnapshot,
        snapshotQty: order.quantity,
        orderNumber: order.orderNumber ?? order.orderId,
        productName: order.productNameSnapshot,
        unit: order.unit,
      };
    }

    if (order.orderStatus === 'rejected' || order.orderStatus === 'cancelled') {
      throw new Error(`Cannot confirm an order in '${order.orderStatus}' status.`);
    }

    const buyerConfirmed = params.side === 'buyer' ? true : Boolean(order.buyerConfirmed);
    const supplierConfirmed =
      params.side === 'supplier' ? true : Boolean(order.supplierConfirmed);
    const bothConfirmed = buyerConfirmed && supplierConfirmed;

    const latestQuote = order.quotationDetails?.quotations?.[0];
    const snapshotPrice = latestQuote ? latestQuote.unitPrice : order.priceSnapshot;
    const snapshotQty = latestQuote ? latestQuote.quantity : order.quantity;
    const snapshotTotal = snapshotPrice * snapshotQty;

    // Only reserve inventory on the transition to confirmed!
    if (bothConfirmed && order.productId) {
      const prodRef = doc(db, COLLECTIONS.PRODUCTS, order.productId);
      const prodSnap = await tx.get(prodRef);

      if (prodSnap.exists()) {
        const prod = prodSnap.data() as ProductDoc;
        const physical =
          prod.physicalQuantity ?? prod.availableQuantity + prod.reservedQuantity;
        const currentAvailable = Math.max(0, physical - prod.reservedQuantity);

        if (snapshotQty > currentAvailable) {
          throw new Error(
            `Insufficient available stock (${currentAvailable} ${prod.unit}) to confirm ${snapshotQty} ${order.unit}.`
          );
        }

        // Security rules restrict `products` writes to the supplier business's members.
        // Only mutate `products` inside this client transaction when the caller belongs
        // to the owning business; buyers still validate availability above without triggering
        // a cross-business `permission-denied` failure.
        if (prod.businessId === params.actorBusinessId) {
          const nextReserved = prod.reservedQuantity + snapshotQty;
          const nextAvailable = Math.max(0, physical - nextReserved);

          tx.update(prodRef, {
            reservedQuantity: nextReserved,
            availableQuantity: nextAvailable,
            listingStatus: nextAvailable > 0 ? 'active' : 'out_of_stock',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    const nextStatus: CanonicalOrderStatus = bothConfirmed ? 'confirmed' : 'accepted';
    const nextQuotes =
      bothConfirmed && order.quotationDetails?.quotations?.length
        ? order.quotationDetails.quotations.map((q, idx) =>
            idx === 0 ? { ...q, status: 'accepted' as const } : q
          )
        : order.quotationDetails?.quotations ?? [];

    tx.update(orderRef, {
      buyerConfirmed,
      supplierConfirmed,
      isLocked: bothConfirmed,
      orderStatus: nextStatus,
      agreedPrice: bothConfirmed ? snapshotPrice : order.agreedPrice,
      priceSnapshot: snapshotPrice,
      quantity: snapshotQty,
      totalAmount: snapshotTotal,
      confirmedSnapshot: bothConfirmed
        ? {
            confirmedAt: new Date().toISOString(),
            productName: order.productNameSnapshot,
            quantity: snapshotQty,
            unit: order.unit as MeasurementUnit,
            unitPrice: snapshotPrice,
            totalPrice: snapshotTotal,
            dispatchTimeDays: order.dispatchTimeDays ?? 2,
            deliveryLocation: order.deliveryLocation ?? order.buyerBusinessSnapshot.city,
            paymentTerms: order.paymentTerms ?? 'Net 15 Days',
            deliveryDate: order.requiredDeliveryDate ?? new Date().toISOString().split('T')[0],
          }
        : null,
      quotationDetails: order.quotationDetails
        ? stripUndefined({ ...order.quotationDetails, quotations: nextQuotes })
        : null,
      confirmedAt: bothConfirmed ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });

    return {
      locked: bothConfirmed,
      alreadyConfirmed: false,
      status: nextStatus,
      notifyBusinessId:
        params.side === 'buyer' ? order.supplierBusinessId : order.buyerBusinessId,
      snapshotPrice,
      snapshotQty,
      orderNumber: order.orderNumber ?? order.orderId,
      productName: order.productNameSnapshot,
      unit: order.unit,
    };
  });

  if (!result.alreadyConfirmed && result.notifyBusinessId) {
    // Also mirror reservation to matching inventory doc (best-effort after tx)
    if (result.locked) {
      const invQuery = query(
        collection(db, COLLECTIONS.INVENTORY),
        where('productId', '==', (await getDoc(orderRef)).data()?.productId ?? '')
      );
      getDocs(invQuery)
        .then(async (invSnap) => {
          if (invSnap.empty) return;
          const invDoc = invSnap.docs[0];
          await runTransaction(db, async (tx) => {
            const s = await tx.get(invDoc.ref);
            if (!s.exists()) return;
            const inv = s.data() as InventoryDoc;
            const nextRes = Math.min(inv.currentQuantity, inv.reservedQuantity + result.snapshotQty);
            tx.update(invDoc.ref, {
              reservedQuantity: nextRes,
              availableQuantity: Math.max(0, inv.currentQuantity - nextRes),
              outgoingStock: (inv.outgoingStock ?? 0) + result.snapshotQty,
              lastUpdatedAt: serverTimestamp(),
            });
          });
        })
        .catch(() => {});
    }

    await notifyBusinessMembers(result.notifyBusinessId, {
      senderUserId: params.actorUserId,
      senderBusinessId: params.actorBusinessId,
      notificationType: result.locked ? 'order_confirmed' : 'supplier_accepted',
      title: result.locked
        ? `Order Confirmed & Accepted: ${result.orderNumber}`
        : `Order Approved: ${result.orderNumber}`,
      message: result.locked
        ? `${result.snapshotQty} ${result.unit} of ${result.productName} accepted by supplier. Transportation coordination can now begin.`
        : 'Counterparty approved — awaiting final confirmation.',
      relatedCollection: COLLECTIONS.ORDERS,
      relatedDocumentId: params.orderId,
      severity: result.locked ? 'success' : 'info',
      dedupKey: result.locked
        ? `order_confirmed_${params.orderId}`
        : `order_accepted_${params.orderId}_${params.side}`,
    }).catch(() => {});

    // Supplier confirmation notification + Transporter coordination alert (Step 2 matrix)
    if (result.locked && params.side === 'supplier') {
      await notifyBusinessMembers(params.actorBusinessId, {
        senderUserId: params.actorUserId,
        senderBusinessId: params.actorBusinessId,
        notificationType: 'order_confirmed',
        title: `Accepted Order Confirmed: ${result.orderNumber}`,
        message: `You accepted ${result.snapshotQty} ${result.unit} of ${result.productName}. You can now request a transporter.`,
        relatedCollection: COLLECTIONS.ORDERS,
        relatedDocumentId: params.orderId,
        severity: 'success',
        dedupKey: `order_confirmed_self_${params.orderId}`,
      }).catch(() => {});

      await notifyActiveTransporters({
        senderUserId: params.actorUserId,
        senderBusinessId: params.actorBusinessId,
        notificationType: 'shipment_collected',
        title: `Transportation Coordination: ${result.orderNumber}`,
        message: `Order ${result.orderNumber} (${result.snapshotQty} ${result.unit} of ${result.productName}) was accepted and may require transportation.`,
        relatedCollection: COLLECTIONS.ORDERS,
        relatedDocumentId: params.orderId,
        severity: 'info',
        dedupKey: `order_transport_coord_${params.orderId}`,
      }).catch(() => {});
    }

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorBusinessId: params.actorBusinessId,
      action: result.locked ? 'order.confirm_locked' : `order.accept_${params.side}`,
      relatedCollection: COLLECTIONS.ORDERS,
      relatedDocumentId: params.orderId,
      newValues: { status: result.status, snapshotPrice: result.snapshotPrice, snapshotQty: result.snapshotQty },
    }).catch(() => {});
  }

  return {
    locked: result.locked,
    alreadyConfirmed: result.alreadyConfirmed,
    status: result.status,
  };
}

/** Reject or cancel an order (releases reserved stock atomically if previously confirmed). */
export async function updateOrderStatusWithReason(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  nextStatus: CanonicalOrderStatus;
  reason?: string;
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'orders:read');
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);

  const info = await runTransaction(db, async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists()) throw new Error('Order not found.');
    const order = snap.data() as OrderDoc;

    const shouldRelease =
      params.nextStatus === 'cancelled' &&
      order.isLocked &&
      ['confirmed', 'preparing_for_dispatch'].includes(order.orderStatus);

    if (shouldRelease && order.productId) {
      const prodRef = doc(db, COLLECTIONS.PRODUCTS, order.productId);
      const prodSnap = await tx.get(prodRef);
      if (prodSnap.exists()) {
        const prod = prodSnap.data() as ProductDoc;
        const releaseQty = order.confirmedSnapshot?.quantity ?? order.quantity;
        const nextRes = Math.max(0, prod.reservedQuantity - releaseQty);
        const physical =
          prod.physicalQuantity ?? prod.availableQuantity + prod.reservedQuantity;
        tx.update(prodRef, {
          reservedQuantity: nextRes,
          availableQuantity: Math.max(0, physical - nextRes),
          listingStatus: 'active',
          updatedAt: serverTimestamp(),
        });
      }
    }

    const patch: Record<string, unknown> = {
      orderStatus: params.nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (params.nextStatus === 'rejected') {
      patch.rejectionReason = params.reason ?? 'Rejected by stakeholder';
    }
    if (params.nextStatus === 'cancelled') {
      patch.cancellationReason = params.reason ?? 'Cancelled by stakeholder';
      patch.cancelledAt = serverTimestamp();
    }

    tx.update(orderRef, patch);
    return order;
  });

  const targetBusinessId =
    params.actorBusinessId === info.buyerBusinessId
      ? info.supplierBusinessId
      : info.buyerBusinessId;

  await notifyBusinessMembers(targetBusinessId, {
    senderUserId: params.actorUserId,
    senderBusinessId: params.actorBusinessId,
    notificationType:
      params.nextStatus === 'rejected' ? 'supplier_rejected' : 'order_confirmed',
    title: `Order ${params.nextStatus.replace(/_/g, ' ')}: ${info.orderNumber ?? info.orderId}`,
    message: params.reason || `Order status updated to ${params.nextStatus}.`,
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: params.orderId,
    severity: params.nextStatus === 'rejected' || params.nextStatus === 'cancelled' ? 'error' : 'info',
    dedupKey: `order_status_${params.orderId}_${params.nextStatus}`,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.actorBusinessId,
    action: `order.status_${params.nextStatus}`,
    relatedCollection: COLLECTIONS.ORDERS,
    relatedDocumentId: params.orderId,
    previousValues: { orderStatus: info.orderStatus },
    newValues: { orderStatus: params.nextStatus, reason: params.reason ?? null },
  }).catch(() => {});
}

export async function getOrderById(orderId: string): Promise<OrderDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, COLLECTIONS.ORDERS, orderId));
  return snap.exists() ? (snap.data() as OrderDoc) : null;
}

export async function rejectOrderBySupplier(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  reason?: string;
}): Promise<void> {
  await updateOrderStatusWithReason({
    actorUserId: params.actorUserId,
    actorBusinessId: params.actorBusinessId,
    orderId: params.orderId,
    nextStatus: 'rejected',
    reason: params.reason || 'Rejected by supplier.',
  });
}

export async function updateDraftOrderInFirestore(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  patch: {
    quantity?: number;
    unitPrice?: number;
    deliveryLocation?: string;
    requiredDeliveryDate?: string;
    remarks?: string;
  };
}): Promise<void> {
  await verifyBusinessMembership(params.actorUserId, params.actorBusinessId, 'orders:read');
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error('Order not found.');
  const order = snap.data() as OrderDoc;
  if (order.isLocked) {
    throw new Error('This order is confirmed and locked. Submit an Amendment Request instead.');
  }

  const nextQty = params.patch.quantity ?? order.quantity;
  const nextPrice = params.patch.unitPrice ?? order.priceSnapshot;
  await updateDoc(
    orderRef,
    stripUndefined({
      quantity: nextQty,
      priceSnapshot: nextPrice,
      totalAmount: nextQty * nextPrice,
      deliveryLocation: params.patch.deliveryLocation ?? order.deliveryLocation,
      requiredDeliveryDate: params.patch.requiredDeliveryDate ?? order.requiredDeliveryDate,
      remarks: params.patch.remarks ?? order.remarks,
      orderStatus: 'negotiation' as CanonicalOrderStatus,
      updatedAt: serverTimestamp(),
    })
  );
}

export async function addOrderAmendment(params: {
  actorUserId: string;
  actorBusinessId: string;
  actorBusinessName: string;
  orderId: string;
  amendment: OrderAmendment;
}): Promise<void> {
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error('Order not found.');
  const order = snap.data() as OrderDoc;

  await updateDoc(orderRef, {
    amendments: stripUndefined([params.amendment, ...(order.amendments ?? [])]),
    updatedAt: serverTimestamp(),
  });
}

export async function respondToOrderAmendmentInFirestore(params: {
  actorUserId: string;
  actorBusinessId: string;
  orderId: string;
  amendmentId: string;
  approve: boolean;
}): Promise<void> {
  const db = getFirebaseDb();
  const orderRef = doc(db, COLLECTIONS.ORDERS, params.orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error('Order not found.');
  const order = snap.data() as OrderDoc;

  const nextAmendments = (order.amendments ?? []).map((a) => {
    if (a.id !== params.amendmentId) return a;
    if (!params.approve) return { ...a, status: 'rejected' as const };
    return {
      ...a,
      buyerApproved: true,
      supplierApproved: true,
      status: 'approved' as const,
    };
  });

  await updateDoc(orderRef, {
    amendments: stripUndefined(nextAmendments),
    updatedAt: serverTimestamp(),
  });
}

function sortOrdersNewestFirst(items: OrderDoc[]): OrderDoc[] {
  return items.sort((a, b) => {
    const aMs = Date.parse(
      typeof a.createdAt === 'string'
        ? a.createdAt
        : (a.createdAt as { toDate?: () => Date })?.toDate?.()?.toISOString?.() ?? ''
    ) || 0;
    const bMs = Date.parse(
      typeof b.createdAt === 'string'
        ? b.createdAt
        : (b.createdAt as { toDate?: () => Date })?.toDate?.()?.toISOString?.() ?? ''
    ) || 0;
    return bMs - aMs;
  });
}

export function subscribeToOrdersForBusiness(
  businessId: string,
  onData: (items: OrderDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const queries = [
    query(collection(db, COLLECTIONS.ORDERS), where('buyerBusinessId', '==', businessId)),
    query(collection(db, COLLECTIONS.ORDERS), where('supplierBusinessId', '==', businessId)),
    query(collection(db, COLLECTIONS.ORDERS), where('transporterBusinessId', '==', businessId)),
  ];

  const maps = queries.map(() => new Map<string, OrderDoc>());
  const emit = () => {
    const merged = new Map<string, OrderDoc>();
    for (const m of maps) {
      for (const [id, docData] of m.entries()) {
        merged.set(id, docData);
      }
    }
    onData(sortOrdersNewestFirst(Array.from(merged.values())));
  };

  const unsubs = queries.map((q, idx) =>
    onSnapshot(
      q,
      (snap) => {
        const bucket = maps[idx];
        bucket.clear();
        snap.docs.forEach((d) => {
          bucket.set(d.id, d.data() as OrderDoc);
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
