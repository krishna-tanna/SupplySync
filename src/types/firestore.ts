/**
 * SupplySync AI — Complete Firestore Document Schemas (14 Primary Collections)
 *
 * Every collection matches the agreed architecture verbatim:
 *   1. users
 *   2. businesses
 *   3. businessMemberships
 *   4. products
 *   5. orders
 *   6. warehouses
 *   7. inventory
 *   8. shipments
 *   9. shipmentEvents
 *  10. transporters
 *  11. notifications
 *  12. disputes
 *  13. auditLogs
 *  14. aiRecommendations
 *
 * Relationships (FK equivalents) are documented inline and enforced in
 * service functions + Firestore Security Rules.
 */

import type { Timestamp } from 'firebase/firestore';
import type {
  MeasurementUnit,
  OrderAmendment,
  ProductCategory,
  Quotation,
  RoleSpecificDetails,
  RouteOption,
  RouteWaypoint,
  ShipmentStage,
  StakeholderRole,
  Vehicle,
  VerificationStatus,
} from './index';

/** Accepts Firestore Timestamp on read or ISO string/Date when serialized for tests. */
export type FirestoreDate = Timestamp | string | Date;

export type AccountStatus = 'active' | 'suspended' | 'deactivated';
export type BusinessStatus = 'active' | 'inactive' | 'suspended';
export type MembershipStatus = 'active' | 'invited' | 'suspended' | 'revoked';
export type ListingStatus = 'active' | 'paused' | 'out_of_stock' | 'archived';
export type WarehouseStatus = 'active' | 'maintenance' | 'inactive';
export type TransporterStatus = 'active' | 'inactive' | 'suspended';
export type DisputeStatus = 'open' | 'under_review' | 'resolved' | 'rejected';
export type RecommendationStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'approval_requested'
  | 'dismissed';

export type CanonicalBusinessType =
  | 'Buyer'
  | 'Supplier'
  | 'Manufacturer'
  | 'Transporter'
  | 'Warehouse Operator'
  | 'Wholesaler'
  | 'Retailer'
  | 'Raw Material Supplier'
  | 'Assembler';

export type OrderType =
  | 'quotation_request'
  | 'purchase_request'
  | 'sales_proposal'
  | 'warehouse_transfer';

export type CanonicalOrderStatus =
  | 'request_submitted'
  | 'pending_response'
  | 'quotation_responded'
  | 'negotiation'
  | 'accepted'
  | 'rejected'
  | 'cancelled'
  | 'confirmed'
  | 'preparing_for_dispatch'
  | 'dispatched'
  | 'in_transit'
  | 'arrived_at_warehouse'
  | 'verification_pending'
  | 'delivered'
  | 'completed'
  | 'disputed';

export type CanonicalShipmentStatus =
  | 'preparing'
  | 'assigned'
  | 'picked_up'
  | 'dispatched'
  | 'in_transit'
  | 'at_warehouse'
  | 'verification_pending'
  | 'delayed'
  | 'delivered'
  | 'completed'
  | 'disputed'
  | 'cancelled';

export type ShipmentEventType =
  | 'order_confirmed'
  | 'shipment_created'
  | 'transporter_assigned'
  | 'transporter_accepted'
  | 'transporter_rejected'
  | 'pickup_recorded'
  | 'dispatch_recorded'
  | 'in_transit_update'
  | 'warehouse_received'
  | 'handover_recorded'
  | 'final_delivery'
  | 'buyer_receipt_confirmed'
  | 'quantity_mismatch_detected'
  | 'dispute_raised';

export type Permission =
  | 'business:read'
  | 'business:update'
  | 'members:manage'
  | 'products:create'
  | 'products:read'
  | 'products:update'
  | 'products:delete'
  | 'orders:create'
  | 'orders:read'
  | 'orders:respond'
  | 'orders:confirm'
  | 'orders:cancel'
  | 'inventory:read'
  | 'inventory:write'
  | 'warehouses:read'
  | 'warehouses:manage'
  | 'shipments:create'
  | 'shipments:read'
  | 'shipments:update'
  | 'shipments:dispatch'
  | 'shipments:receive'
  | 'transporters:manage'
  | 'disputes:create'
  | 'disputes:read'
  | 'disputes:resolve'
  | 'notifications:read'
  | 'notifications:write'
  | 'ai:read'
  | 'ai:action'
  | 'audit:read';

export interface AddressMap {
  street: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
}

export interface ContactDetailsMap {
  phone: string;
  email: string;
  contactPerson: string;
  operatingHours?: string;
}

export interface LocationMap {
  label: string;
  address?: string;
  city: string;
  state: string;
  country?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface BusinessSnapshotMap {
  businessId: string;
  businessName: string;
  businessType: CanonicalBusinessType | string;
  city: string;
  state: string;
  phone: string;
  email: string;
  contactPerson: string;
}

export interface EvidenceReference {
  type:
    | 'external_invoice_url'
    | 'external_evidence_url'
    | 'invoice_reference'
    | 'evidence_description'
    | 'invoice_photo'
    | 'delivery_note'
    | 'damage_photo'
    | 'document';
  externalUrl?: string | null;
  description?: string | null;
  /** Explicitly false when no file is uploaded/stored by SupplySync AI (Spark plan). */
  isUploadedFile?: boolean;
  capturedAt: string;
  capturedBy: string;
  invoiceNumber?: string;
}

/** 1. users — Document ID: Firebase Authentication UID */
export interface UserDoc {
  uid: string;
  fullName: string;
  email: string;
  phone: string | null;
  activeBusinessId: string | null;
  activeRole: StakeholderRole | null;
  accountStatus: AccountStatus;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  // Optional metadata for demo seed identification & cleanup
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 2. businesses — Document ID: Auto-generated Firestore ID (or seed ID) */
export interface BusinessDoc {
  businessId: string;
  businessName: string;
  businessType: CanonicalBusinessType;
  address: AddressMap;
  contactDetails: ContactDetailsMap;
  description: string | null;
  businessStatus: BusinessStatus;
  // Supplementary domain fields preserved from existing frontend
  ownerUserId: string;
  registrationNumber?: string | null;
  roles: StakeholderRole[];
  certifications?: string[];
  roleDetails?: RoleSpecificDetails | null;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 3. businessMemberships — Document ID: `${userId}__${businessId}` */
export interface BusinessMembershipDoc {
  membershipId: string;
  userId: string; // FK -> users.uid
  businessId: string; // FK -> businesses.businessId
  roles: StakeholderRole[];
  permissions: Permission[];
  membershipStatus: MembershipStatus;
  joinedAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 4. products — Document ID: Auto-generated Firestore ID */
export interface ProductDoc {
  productId: string;
  businessId: string; // FK -> businesses.businessId
  ownerId: string; // FK -> users.uid
  productName: string;
  category: ProductCategory | string;
  description: string | null;
  price: number;
  unit: MeasurementUnit | string;
  availableQuantity: number;
  reservedQuantity: number;
  MOQ: number;
  dispatchTime: number | string;
  listingStatus: ListingStatus;
  // Supplementary domain fields preserved from existing frontend
  businessName?: string;
  ownerRole?: StakeholderRole;
  physicalQuantity?: number;
  sku?: string;
  locationCity?: string;
  locationState?: string;
  additionalInfo?: string | null;
  specifications?: string | null;
  packaging?: string | null;
  storageConditions?: string | null;
  certifications?: string | null;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 5. orders — Document ID: Auto-generated Firestore ID */
export interface OrderDoc {
  orderId: string;
  orderNumber?: string;
  orderType: OrderType;
  buyerBusinessId: string; // FK -> businesses.businessId
  supplierBusinessId: string; // FK -> businesses.businessId
  buyerUserId: string; // FK -> users.uid
  supplierUserId: string | null; // FK -> users.uid
  productId: string; // FK -> products.productId
  productNameSnapshot: string;
  productDescriptionSnapshot: string | null;
  quantity: number;
  unit: MeasurementUnit | string;
  agreedPrice: number | null;
  priceSnapshot: number;
  totalAmount: number | null;
  buyerBusinessSnapshot: BusinessSnapshotMap;
  supplierBusinessSnapshot: BusinessSnapshotMap;
  quotationDetails: {
    latestQuotationId?: string;
    quotations: Quotation[];
    paymentTerms?: string;
    validUntil?: string;
    transportCharge?: number;
    dispatchTimeDays?: number;
    notes?: string;
  } | null;
  orderStatus: CanonicalOrderStatus;
  rejectionReason: string | null;
  cancellationReason: string | null;
  // Supplementary workflow fields preserved from existing frontend
  sku?: string;
  dispatchTimeDays?: number;
  deliveryLocation?: string;
  requiredDeliveryDate?: string;
  expectedBudget?: number | null;
  paymentTerms?: string;
  remarks?: string | null;
  sourceWarehouseId?: string | null;
  destinationWarehouseId?: string | null;
  transporterBusinessId?: string | null;
  transporterName?: string | null;
  vehicleId?: string | null;
  vehicleLabel?: string | null;
  pickupDate?: string | null;
  pickupTime?: string | null;
  totalWeight?: number | null;
  weightUnit?: string | null;
  transportStatus?: 'none' | 'suggested' | 'requested' | 'accepted' | 'declined' | 'picked_up' | 'in_transit' | 'delivered' | null;
  buyerConfirmed?: boolean;
  supplierConfirmed?: boolean;
  isLocked?: boolean;
  shipmentId?: string | null;
  amendments?: OrderAmendment[];
  confirmedSnapshot?: {
    confirmedAt: string;
    productName: string;
    quantity: number;
    unit: MeasurementUnit;
    unitPrice: number;
    totalPrice: number;
    dispatchTimeDays: number;
    deliveryLocation: string;
    paymentTerms: string;
    deliveryDate: string;
  } | null;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  confirmedAt: FirestoreDate | null;
  cancelledAt: FirestoreDate | null;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 6. warehouses — Document ID: Auto-generated Firestore ID */
export interface WarehouseDoc {
  warehouseId: string;
  businessId: string; // FK -> businesses.businessId
  warehouseName: string;
  address: AddressMap;
  location: LocationMap | null;
  capacity: number | null;
  contactDetails: ContactDetailsMap | null;
  warehouseStatus: WarehouseStatus;
  // Supplementary frontend fields
  operatorName?: string;
  usedCapacityTonnes?: number;
  availableCapacityTonnes?: number;
  storageType?: 'Ambient' | 'Temperature Controlled' | 'Cold Storage' | 'Dry Bulk' | 'Bonded';
  productCategories?: ProductCategory[];
  incomingCount?: number;
  outgoingCount?: number;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 7. inventory — Document ID: `${businessId}__${warehouseId}__${productId}` */
export interface InventoryDoc {
  inventoryId: string;
  businessId: string; // FK -> businesses.businessId
  warehouseId: string; // FK -> warehouses.warehouseId
  productId: string; // FK -> products.productId
  currentQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  unit: MeasurementUnit | string;
  lastUpdatedAt: FirestoreDate;
  // Supplementary frontend fields
  productName?: string;
  sku?: string;
  category?: ProductCategory | string;
  warehouseName?: string;
  incomingStock?: number;
  outgoingStock?: number;
  reorderLevel?: number;
  safetyStock?: number;
  unitCost?: number;
  batches?: {
    id: string;
    batchCode: string;
    productName: string;
    quantity: number;
    unit: MeasurementUnit;
    manufacturedDate: string;
    qualityGrade: string;
    warehouseId: string;
    status: 'available' | 'reserved' | 'in_transit' | 'dispatched';
  }[];
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 8. shipments — Document ID: Auto-generated Firestore ID */
export interface ShipmentDoc {
  shipmentId: string;
  shipmentCode?: string;
  orderId: string; // FK -> orders.orderId
  orderNumber?: string;
  buyerBusinessId: string; // FK -> businesses.businessId
  supplierBusinessId: string; // FK -> businesses.businessId
  transporterId: string | null; // FK -> transporters.transporterId
  requestedTransporterBusinessId?: string | null;
  currentResponsibleBusinessId: string | null; // FK -> businesses.businessId
  vehicleId?: string | null;
  vehicleLabel?: string | null;
  vehicleType: string | null;
  vehicleNumber: string | null;
  deliveryCharges: number | null;
  pickupDate?: string | null;
  pickupTime?: string | null;
  totalWeight?: number | null;
  weightUnit?: string | null;
  transportStatus?: 'requested' | 'accepted' | 'declined' | 'picked_up' | 'in_transit' | 'delivered' | null;
  billNumber?: string | null;
  orderedQuantity?: number | null;
  dispatchedQuantity?: number | null;
  dispatchDate?: string | null;
  dispatchTime?: string | null;
  dispatchRemarks?: string | null;
  receivedQuantity?: number | null;
  receiptOutcome?: string | null;
  receivedAt?: string | null;
  discrepancyFlag?: boolean;
  pickupLocation: LocationMap;
  destinationLocation: LocationMap;
  estimatedDeliveryTime: FirestoreDate | null;
  currentStatus: CanonicalShipmentStatus;
  // Supplementary frontend fields
  productName?: string;
  quantity?: number;
  unit?: MeasurementUnit | string;
  batchNumber?: string;
  sourceName?: string;
  destinationName?: string;
  currentLocationLabel?: string;
  latestUpdate?: string;
  assignedTransporterName?: string;
  driverName?: string;
  progressPercent?: number;
  distanceKm?: number;
  invoice?: {
    id: string;
    invoiceNumber: string;
    shipmentId: string;
    orderId: string;
    imageUri?: string;
    externalInvoiceUrl?: string | null;
    isUploadedFile?: boolean;
    capturedAt: string;
    capturedBy: string;
    isDemoOcr: boolean;
    extractedProductName: string;
    extractedQuantity: number;
    extractedUnit: MeasurementUnit;
    extractedPackageCount: number;
    extractedBatchNumber: string;
    extractedAmount: number;
  } | null;
  waypoints?: RouteWaypoint[];
  stages?: ShipmentStage[];
  disputeIds?: string[];
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 9. shipmentEvents — Append-only! Document ID: Auto-generated Firestore ID */
export interface ShipmentEventDoc {
  eventId: string;
  shipmentId: string; // FK -> shipments.shipmentId
  orderId: string; // FK -> orders.orderId
  eventType: ShipmentEventType;
  fromLocation: LocationMap | null;
  toLocation: LocationMap | null;
  fromBusinessId: string | null;
  toBusinessId: string | null;
  responsibleUserId: string; // FK -> users.uid
  responsibleBusinessId: string; // FK -> businesses.businessId
  quantity: number | null;
  eventStatus: 'completed' | 'in_progress' | 'delayed' | 'flagged' | 'rejected';
  evidenceReferences: EvidenceReference[];
  notes: string | null;
  stageKey?: string | null; // Used to verify non-duplicate transporter stage assignment
  createdAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 10. transporters — Document ID: Auto-generated Firestore ID */
export interface TransporterDoc {
  transporterId: string;
  businessId: string; // FK -> businesses.businessId
  transporterName: string;
  contactDetails: ContactDetailsMap;
  vehicleInformation: Vehicle[];
  transporterStatus: TransporterStatus;
  // Supplementary frontend fields
  headquartersCity?: string;
  state?: string;
  serviceAreas?: string[];
  description?: string;
  completedTripsCount?: number;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 11. notifications — Document ID: Auto-generated or deterministic dedup key */
export interface NotificationDoc {
  notificationId: string;
  recipientUserId: string; // FK -> users.uid
  recipientBusinessId: string; // FK -> businesses.businessId
  senderUserId: string | null;
  senderBusinessId: string | null;
  notificationType: string;
  title: string;
  message: string;
  relatedCollection: string;
  relatedDocumentId: string;
  isRead: boolean;
  severity?: 'info' | 'success' | 'warning' | 'error';
  dedupKey?: string | null;
  createdAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 12. disputes — Document ID: Auto-generated Firestore ID */
export interface DisputeDoc {
  disputeId: string;
  orderId: string; // FK -> orders.orderId
  shipmentId: string; // FK -> shipments.shipmentId
  initiatedByUserId: string; // FK -> users.uid
  initiatedByBusinessId: string; // FK -> businesses.businessId
  targetBusinessId: string; // FK -> businesses.businessId
  disputeType: 'quantity_mismatch' | 'missing_goods' | 'damaged_goods' | 'product_mismatch' | string;
  description: string;
  evidenceDescription?: string | null;
  externalEvidenceUrl?: string | null;
  expectedQuantity: number | null;
  actualQuantity: number | null;
  evidenceReferences: EvidenceReference[];
  disputeStatus: DisputeStatus;
  resolutionDetails: {
    resolvedByUserId?: string;
    resolvedByBusinessId?: string;
    resolutionSummary: string;
    adjustedQuantity?: number | null;
    compensationAmount?: number | null;
    resolvedAt: string;
  } | null;
  // Original dispatch/receiving snapshots preserved permanently
  originalDispatchQuantity?: number | null;
  originalInvoiceQuantity?: number | null;
  unit?: string;
  stageId?: string | null;
  createdAt: FirestoreDate;
  updatedAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 13. auditLogs — Append-only! Document ID: Auto-generated Firestore ID */
export interface AuditLogDoc {
  logId: string;
  actorUserId: string; // FK -> users.uid
  actorBusinessId: string; // FK -> businesses.businessId
  action: string;
  relatedCollection: string;
  relatedDocumentId: string;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}

/** 14. aiRecommendations — Written by Python AI backend or seeded demo markers */
export interface AIRecommendationDoc {
  recommendationId: string;
  agentName:
    | 'demand_forecasting'
    | 'disruption_risk'
    | 'route_allocation'
    | 'procurement_execution';
  businessId: string; // FK -> businesses.businessId
  relatedRecordIds: string[];
  recommendation: string;
  explanation: string;
  supportingData: Record<string, unknown> & {
    title?: string;
    detectedIssue?: string;
    estimatedCostInr?: number;
    estimatedDeliveryDays?: number;
    slaImpact?: string;
    expectedBenefit?: string;
    confidencePercent?: number;
    severity?: 'low' | 'medium' | 'high';
    relatedReference?: string;
    options?: RouteOption[];
    isSeededDemo?: boolean;
  };
  recommendationStatus: RecommendationStatus;
  createdAt: FirestoreDate;
  updatedAt?: FirestoreDate;
  isDemoSeed?: boolean;
  seedBatchId?: string;
}
