/**
 * Bidirectional adapters between the 14 canonical Firestore schemas
 * (`src/types/firestore.ts`) and the existing SupplySync AI frontend UI models
 * (`src/types/index.ts`).
 *
 * This guarantees 100% frontend preservation — every screen receives the exact
 * interfaces it already expects while data lives in the agreed 14 Firestore collections.
 */

import type {
  AIRecommendation,
  AIAgentType,
  AppNotification,
  Business,
  DiscrepancyReport,
  InventoryItem,
  MeasurementUnit,
  NotificationType,
  Order,
  OrderStatus,
  ProductCategory,
  ProductListing,
  Shipment,
  ShipmentStatus,
  StakeholderRole,
  TransporterProfile,
  User,
  Warehouse,
} from '../../types';
import type {
  AIRecommendationDoc,
  BusinessDoc,
  BusinessMembershipDoc,
  BusinessSnapshotMap,
  CanonicalBusinessType,
  CanonicalOrderStatus,
  CanonicalShipmentStatus,
  DisputeDoc,
  InventoryDoc,
  NotificationDoc,
  OrderDoc,
  ProductDoc,
  ShipmentDoc,
  TransporterDoc,
  UserDoc,
  WarehouseDoc,
} from '../../types/firestore';
import { computeAvailableStock } from '../../utils/format';
import { toIsoString } from './collections';

const ROLE_TO_BUSINESS_TYPE: Record<StakeholderRole, CanonicalBusinessType> = {
  buyer: 'Buyer',
  supplier: 'Supplier',
  manufacturer: 'Manufacturer',
  transporter: 'Transporter',
  warehouse_operator: 'Warehouse Operator',
  wholesaler: 'Wholesaler',
  retailer: 'Retailer',
};

const AGENT_TO_UI: Record<AIRecommendationDoc['agentName'], AIAgentType> = {
  demand_forecasting: 'forecasting',
  disruption_risk: 'risk_sensing',
  route_allocation: 'route_optimization',
  procurement_execution: 'procurement_coordinator',
};

const AGENT_FROM_UI: Record<AIAgentType, AIRecommendationDoc['agentName']> = {
  forecasting: 'demand_forecasting',
  risk_sensing: 'disruption_risk',
  route_optimization: 'route_allocation',
  procurement_coordinator: 'procurement_execution',
};

export function roleToBusinessType(role: StakeholderRole): CanonicalBusinessType {
  return ROLE_TO_BUSINESS_TYPE[role] ?? 'Buyer';
}

export function canonicalOrderStatusToUi(status: CanonicalOrderStatus): OrderStatus {
  switch (status) {
    case 'request_submitted':
      return 'request_sent';
    case 'pending_response':
      return 'pending_supplier_response';
    case 'quotation_responded':
      return 'quotation_received';
    default:
      return status as OrderStatus;
  }
}

export function uiOrderStatusToCanonical(status: OrderStatus): CanonicalOrderStatus {
  switch (status) {
    case 'draft':
    case 'request_sent':
      return 'request_submitted';
    case 'pending_supplier_response':
      return 'pending_response';
    case 'quotation_received':
      return 'quotation_responded';
    default:
      return status as CanonicalOrderStatus;
  }
}

export function canonicalShipmentStatusToUi(status: CanonicalShipmentStatus): ShipmentStatus {
  switch (status) {
    case 'assigned':
    case 'picked_up':
      return 'dispatched';
    default:
      return status as ShipmentStatus;
  }
}

export function uiShipmentStatusToCanonical(status: ShipmentStatus): CanonicalShipmentStatus {
  return status as CanonicalShipmentStatus;
}

export function buildBusinessSnapshot(business: Business): BusinessSnapshotMap {
  return {
    businessId: business.id,
    businessName: business.name,
    businessType: roleToBusinessType(business.roles[0] ?? 'buyer'),
    city: business.city,
    state: business.state,
    phone: business.phone,
    email: business.email,
    contactPerson: business.contactPerson,
  };
}

export function mapUserDocToUi(
  doc: UserDoc,
  memberships: BusinessMembershipDoc[]
): User {
  const activeMembership =
    memberships.find(
      (m) => m.businessId === doc.activeBusinessId && m.membershipStatus === 'active'
    ) ?? memberships.find((m) => m.membershipStatus === 'active');

  const roles: StakeholderRole[] =
    activeMembership?.roles && activeMembership.roles.length > 0
      ? activeMembership.roles
      : doc.activeRole
      ? [doc.activeRole]
      : ['buyer'];

  const activeRole: StakeholderRole =
    doc.activeRole && roles.includes(doc.activeRole) ? doc.activeRole : roles[0];

  return {
    id: doc.uid,
    fullName: doc.fullName,
    email: doc.email,
    mobile: doc.phone ?? '',
    password: '', // Never store passwords client-side when backed by Firebase Auth
    businessId: activeMembership?.businessId ?? doc.activeBusinessId ?? '',
    roles,
    activeRole,
    createdAt: toIsoString(doc.createdAt),
  };
}

export function mapBusinessDocToUi(doc: BusinessDoc): Business {
  return {
    id: doc.businessId,
    ownerUserId: doc.ownerUserId,
    name: doc.businessName,
    registrationNumber: doc.registrationNumber ?? undefined,
    address: doc.address.street,
    city: doc.address.city,
    state: doc.address.state,
    country: doc.address.country,
    postalCode: doc.address.postalCode,
    description: doc.description ?? '',
    roles: doc.roles && doc.roles.length > 0 ? doc.roles : ['buyer'],
    phone: doc.contactDetails.phone,
    email: doc.contactDetails.email,
    contactPerson: doc.contactDetails.contactPerson,
    operatingHours: doc.contactDetails.operatingHours ?? 'Mon–Sat, 9:00 AM – 6:30 PM IST',
    certifications: doc.certifications,
    roleDetails: doc.roleDetails ?? undefined,
    joinedDate: toIsoString(doc.createdAt).split('T')[0],
  };
}

export function mapProductDocToListing(doc: ProductDoc): ProductListing {
  const physical = doc.physicalQuantity ?? doc.availableQuantity + doc.reservedQuantity;
  const available = computeAvailableStock(physical, doc.reservedQuantity);
  return {
    id: doc.productId,
    businessId: doc.businessId,
    businessName: doc.businessName ?? 'Verified Stakeholder',
    ownerRole: doc.ownerRole ?? 'supplier',
    name: doc.productName,
    category: (doc.category as ProductCategory) || 'Raw Cotton & Textiles',
    availableQuantity: available,
    physicalStock: physical,
    reservedStock: doc.reservedQuantity,
    unit: (doc.unit as MeasurementUnit) || 'kg',
    moq: doc.MOQ,
    pricePerUnit: doc.price,
    dispatchTimeDays:
      typeof doc.dispatchTime === 'number'
        ? doc.dispatchTime
        : parseInt(String(doc.dispatchTime), 10) || 2,
    locationCity: doc.locationCity ?? '',
    locationState: doc.locationState ?? '',
    description: doc.description ?? '',
    additionalInfo: doc.additionalInfo ?? undefined,
    specifications: doc.specifications ?? undefined,
    packaging: doc.packaging ?? undefined,
    storageConditions: doc.storageConditions ?? undefined,
    certifications: doc.certifications ?? undefined,
    sku: doc.sku ?? doc.productId.slice(0, 8).toUpperCase(),
    isAvailable: doc.listingStatus === 'active' && available > 0,
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export function mapOrderDocToUi(doc: OrderDoc): Order {
  const effectiveUnitPrice = doc.agreedPrice ?? doc.priceSnapshot;
  const effectiveTotal = doc.totalAmount ?? effectiveUnitPrice * doc.quantity;
  const journeyType =
    doc.orderType === 'warehouse_transfer'
      ? 'transfer'
      : doc.orderType === 'sales_proposal'
      ? 'sales'
      : 'purchase';

  return {
    id: doc.orderId,
    orderNumber: doc.orderNumber ?? doc.orderId.toUpperCase(),
    journeyType,
    buyerBusinessId: doc.buyerBusinessId,
    buyerBusinessName: doc.buyerBusinessSnapshot.businessName,
    supplierBusinessId: doc.supplierBusinessId,
    supplierBusinessName: doc.supplierBusinessSnapshot.businessName,
    sourceWarehouseId: doc.sourceWarehouseId ?? undefined,
    destinationWarehouseId: doc.destinationWarehouseId ?? undefined,
    transporterBusinessId: doc.transporterBusinessId ?? undefined,
    transporterName: doc.transporterName ?? undefined,
    vehicleId: doc.vehicleId ?? undefined,
    vehicleLabel: doc.vehicleLabel ?? undefined,
    pickupDate: doc.pickupDate ?? undefined,
    pickupTime: doc.pickupTime ?? undefined,
    totalWeight: doc.totalWeight ?? undefined,
    weightUnit: doc.weightUnit ?? undefined,
    transportStatus: doc.transportStatus ?? undefined,
    status: canonicalOrderStatusToUi(doc.orderStatus),
    item: {
      productName: doc.productNameSnapshot,
      sku: doc.sku ?? doc.productId.slice(0, 8).toUpperCase(),
      listingId: doc.productId,
      quantity: doc.quantity,
      unit: (doc.unit as MeasurementUnit) || 'kg',
      unitPrice: effectiveUnitPrice,
      totalPrice: effectiveTotal,
      dispatchTimeDays: doc.dispatchTimeDays ?? doc.quotationDetails?.dispatchTimeDays ?? 2,
      moqAtConfirmation: doc.confirmedSnapshot?.quantity,
    },
    confirmedSnapshot: doc.confirmedSnapshot ?? undefined,
    isLocked: Boolean(doc.isLocked || doc.orderStatus === 'confirmed'),
    buyerConfirmed: Boolean(doc.buyerConfirmed),
    supplierConfirmed: Boolean(doc.supplierConfirmed),
    deliveryLocation: doc.deliveryLocation ?? doc.buyerBusinessSnapshot.city,
    requiredDeliveryDate: doc.requiredDeliveryDate ?? toIsoString(doc.createdAt).split('T')[0],
    expectedBudget: doc.expectedBudget ?? undefined,
    paymentTerms: doc.paymentTerms ?? doc.quotationDetails?.paymentTerms ?? 'Net 15 Days',
    remarks: doc.remarks ?? undefined,
    quotations: doc.quotationDetails?.quotations ?? [],
    amendments: doc.amendments ?? [],
    shipmentId: doc.shipmentId ?? undefined,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export function mapWarehouseDocToUi(doc: WarehouseDoc): Warehouse {
  const total = doc.capacity ?? 500;
  const used = doc.usedCapacityTonnes ?? 0;
  return {
    id: doc.warehouseId,
    businessId: doc.businessId,
    name: doc.warehouseName,
    operatorName: doc.operatorName ?? 'Warehouse Operator',
    address: doc.address.street,
    city: doc.address.city,
    state: doc.address.state,
    totalCapacityTonnes: total,
    usedCapacityTonnes: used,
    availableCapacityTonnes: doc.availableCapacityTonnes ?? Math.max(0, total - used),
    storageType: doc.storageType ?? 'Ambient',
    productCategories: doc.productCategories ?? ['Raw Cotton & Textiles'],
    phone: doc.contactDetails?.phone ?? '',
    email: doc.contactDetails?.email ?? '',
    incomingCount: doc.incomingCount ?? 0,
    outgoingCount: doc.outgoingCount ?? 0,
    operatingHours: doc.contactDetails?.operatingHours ?? 'Mon–Sat, 8:00 AM – 8:00 PM IST',
  };
}

export function mapInventoryDocToUi(doc: InventoryDoc): InventoryItem {
  return {
    id: doc.inventoryId,
    businessId: doc.businessId,
    listingId: doc.productId,
    productName: doc.productName ?? 'Product',
    sku: doc.sku ?? doc.productId.slice(0, 8).toUpperCase(),
    category: (doc.category as ProductCategory) || 'Raw Cotton & Textiles',
    warehouseId: doc.warehouseId,
    warehouseName: doc.warehouseName ?? 'Authorized Warehouse',
    physicalStock: doc.currentQuantity,
    reservedStock: doc.reservedQuantity,
    incomingStock: doc.incomingStock ?? 0,
    outgoingStock: doc.outgoingStock ?? 0,
    unit: (doc.unit as MeasurementUnit) || 'kg',
    reorderLevel: doc.reorderLevel ?? Math.max(10, Math.round(doc.currentQuantity * 0.25)),
    safetyStock: doc.safetyStock ?? Math.max(5, Math.round(doc.currentQuantity * 0.15)),
    unitCost: doc.unitCost ?? 0,
    batches: doc.batches ?? [],
    updatedAt: toIsoString(doc.lastUpdatedAt),
  };
}

export function mapTransporterDocToUi(doc: TransporterDoc): TransporterProfile {
  return {
    id: doc.transporterId,
    businessId: doc.businessId,
    businessName: doc.transporterName,
    contactPerson: doc.contactDetails.contactPerson,
    phone: doc.contactDetails.phone,
    email: doc.contactDetails.email,
    headquartersCity: doc.headquartersCity ?? '',
    state: doc.state ?? '',
    serviceAreas: doc.serviceAreas ?? [],
    description: doc.description ?? '',
    vehicles: doc.vehicleInformation ?? [],
    completedTripsCount: doc.completedTripsCount ?? 0,
    operatingHours: doc.contactDetails.operatingHours ?? '24 × 7 Operations',
  };
}

export function mapDisputeDocToUi(doc: DisputeDoc): DiscrepancyReport {
  return {
    id: doc.disputeId,
    shipmentId: doc.shipmentId,
    orderId: doc.orderId,
    stageId: doc.stageId ?? 'stg-dispute',
    reportedBy: doc.initiatedByUserId,
    issueType: doc.disputeType as DiscrepancyReport['issueType'],
    invoiceQty: doc.originalInvoiceQuantity ?? doc.expectedQuantity ?? 0,
    dispatchQty: doc.originalDispatchQuantity ?? doc.expectedQuantity ?? 0,
    receivedQty: doc.actualQuantity ?? 0,
    unit: (doc.unit as MeasurementUnit) || 'kg',
    description: doc.description,
    evidenceDescription: doc.evidenceDescription ?? undefined,
    externalEvidenceUrl: doc.externalEvidenceUrl ?? undefined,
    status:
      doc.disputeStatus === 'rejected'
        ? 'resolved'
        : doc.disputeStatus,
    createdAt: toIsoString(doc.createdAt),
  };
}

export function mapShipmentDocToUi(
  doc: ShipmentDoc,
  disputes: DisputeDoc[] = []
): Shipment {
  const shipmentDisputes = disputes
    .filter((d) => d.shipmentId === doc.shipmentId)
    .map(mapDisputeDocToUi);

  return {
    id: doc.shipmentId,
    shipmentCode: doc.shipmentCode ?? doc.shipmentId.toUpperCase(),
    orderId: doc.orderId,
    orderNumber: doc.orderNumber ?? doc.orderId.toUpperCase(),
    productName: doc.productName ?? 'Shipment Goods',
    quantity: doc.quantity ?? 0,
    unit: (doc.unit as MeasurementUnit) || 'kg',
    batchNumber: doc.batchNumber ?? 'LOT-STD',
    status: canonicalShipmentStatusToUi(doc.currentStatus),
    sourceName: doc.sourceName ?? doc.pickupLocation.label,
    sourceCity: doc.pickupLocation.city,
    destinationName: doc.destinationName ?? doc.destinationLocation.label,
    destinationCity: doc.destinationLocation.city,
    currentLocation: doc.currentLocationLabel ?? doc.pickupLocation.label,
    latestUpdate: doc.latestUpdate ?? 'Shipment registered in Firestore.',
    assignedTransporterName: doc.assignedTransporterName ?? 'Unassigned',
    requestedTransporterBusinessId: doc.requestedTransporterBusinessId ?? undefined,
    transporterId: doc.transporterId ?? undefined,
    vehicleId: doc.vehicleId ?? undefined,
    vehicleLabel:
      doc.vehicleLabel ??
      (doc.vehicleType && doc.vehicleNumber
        ? `${doc.vehicleType} · ${doc.vehicleNumber}`
        : doc.vehicleType ?? 'Pending vehicle assignment'),
    driverName: doc.driverName ?? 'To be assigned',
    pickupDate: doc.pickupDate ?? undefined,
    pickupTime: doc.pickupTime ?? undefined,
    totalWeight: doc.totalWeight ?? undefined,
    weightUnit: doc.weightUnit ?? undefined,
    transportStatus: doc.transportStatus ?? undefined,
    billNumber: doc.billNumber ?? undefined,
    orderedQuantity: doc.orderedQuantity ?? undefined,
    dispatchedQuantity: doc.dispatchedQuantity ?? undefined,
    dispatchDate: doc.dispatchDate ?? undefined,
    dispatchTime: doc.dispatchTime ?? undefined,
    dispatchRemarks: doc.dispatchRemarks ?? undefined,
    receivedQuantity: doc.receivedQuantity ?? undefined,
    receiptOutcome: doc.receiptOutcome ?? undefined,
    receivedAt: doc.receivedAt ?? undefined,
    discrepancyFlag: Boolean(doc.discrepancyFlag),
    estimatedArrival: doc.estimatedDeliveryTime
      ? toIsoString(doc.estimatedDeliveryTime).split('T')[0]
      : 'TBD',
    progressPercent: doc.progressPercent ?? 0,
    distanceKm: doc.distanceKm ?? 0,
    invoice: doc.invoice
      ? {
          ...doc.invoice,
          externalInvoiceUrl: doc.invoice.externalInvoiceUrl ?? undefined,
          isUploadedFile: doc.invoice.isUploadedFile ?? false,
        }
      : undefined,
    stages: doc.stages ?? [],
    waypoints: doc.waypoints ?? [],
    discrepancies: shipmentDisputes,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export function mapNotificationDocToUi(doc: NotificationDoc): AppNotification {
  const refType =
    doc.relatedCollection === 'orders'
      ? 'order'
      : doc.relatedCollection === 'shipments' || doc.relatedCollection === 'disputes'
      ? 'shipment'
      : doc.relatedCollection === 'aiRecommendations'
      ? 'ai'
      : doc.relatedCollection === 'inventory'
      ? 'inventory'
      : undefined;

  return {
    id: doc.notificationId,
    type: (doc.notificationType as NotificationType) || 'ai_optimization',
    title: doc.title,
    message: doc.message,
    timestamp: toIsoString(doc.createdAt),
    read: Boolean(doc.isRead),
    referenceType: refType,
    referenceId: doc.relatedDocumentId,
    severity: doc.severity ?? 'info',
  };
}

export function mapAIRecommendationDocToUi(doc: AIRecommendationDoc): AIRecommendation {
  const sd = doc.supportingData ?? {};
  return {
    id: doc.recommendationId,
    agent: AGENT_TO_UI[doc.agentName] ?? 'procurement_coordinator',
    title: sd.title ?? doc.recommendation.slice(0, 72),
    detectedIssue: sd.detectedIssue ?? doc.recommendation,
    reason: doc.explanation,
    proposedAction: doc.recommendation,
    estimatedCostInr: typeof sd.estimatedCostInr === 'number' ? sd.estimatedCostInr : 0,
    estimatedDeliveryDays:
      typeof sd.estimatedDeliveryDays === 'number' ? sd.estimatedDeliveryDays : 0,
    slaImpact: sd.slaImpact ?? 'See supporting data',
    expectedBenefit: sd.expectedBenefit ?? 'Explainable AI baseline recommendation',
    confidencePercent:
      typeof sd.confidencePercent === 'number' ? sd.confidencePercent : 75,
    severity: sd.severity ?? 'medium',
    status:
      doc.recommendationStatus === 'dismissed'
        ? 'rejected'
        : doc.recommendationStatus,
    relatedReference: sd.relatedReference ?? doc.relatedRecordIds[0],
    options: sd.options,
    createdAt: toIsoString(doc.createdAt),
  };
}

export function uiAgentToDocAgent(agent: AIAgentType): AIRecommendationDoc['agentName'] {
  return AGENT_FROM_UI[agent];
}
