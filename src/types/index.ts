export type StakeholderRole =
  | 'buyer'
  | 'supplier'
  | 'manufacturer'
  | 'transporter'
  | 'warehouse_operator'
  | 'wholesaler'
  | 'retailer';

export type MeasurementUnit =
  | 'kg'
  | 'tonnes'
  | 'litres'
  | 'pieces'
  | 'units'
  | 'boxes'
  | 'bags'
  | 'bales'
  | 'rolls'
  | 'drums'
  | 'pallets';

export type ProductCategory =
  | 'Raw Cotton & Textiles'
  | 'Yarn & Fabrics'
  | 'Grains & Agri Produce'
  | 'Chemicals & Dyes'
  | 'Packaging Materials'
  | 'Metals & Steel'
  | 'FMCG & Retail Goods'
  | 'Industrial Components';

export type VehicleType =
  | 'Mini Truck'
  | 'Pickup Truck'
  | 'Light Commercial Vehicle'
  | 'Medium Truck'
  | 'Heavy Truck'
  | 'Refrigerated Vehicle'
  | 'Container Trailer';

export type OrderStatus =
  | 'draft'
  | 'request_sent'
  | 'pending_supplier_response'
  | 'accepted'
  | 'rejected'
  | 'quotation_received'
  | 'negotiation'
  | 'confirmed'
  | 'preparing_for_dispatch'
  | 'dispatched'
  | 'in_transit'
  | 'arrived_at_warehouse'
  | 'verification_pending'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export type JourneyType = 'purchase' | 'sales' | 'transfer';

export type VerificationStatus =
  | 'fully_matched'
  | 'partially_matched'
  | 'partially_received'
  | 'quantity_mismatch'
  | 'product_mismatch'
  | 'damaged_goods'
  | 'missing_goods'
  | 'pending_verification';

export type ShipmentStageType =
  | 'order_confirmed'
  | 'goods_prepared'
  | 'dispatch_verification'
  | 'collected_by_transporter'
  | 'in_transit'
  | 'reached_intermediate_warehouse'
  | 'warehouse_verification'
  | 'new_transporter_assigned'
  | 'final_delivery'
  | 'buyer_verification'
  | 'shipment_completed';

export type ShipmentStatus =
  | 'preparing'
  | 'dispatched'
  | 'in_transit'
  | 'at_warehouse'
  | 'verification_pending'
  | 'delayed'
  | 'delivered'
  | 'completed'
  | 'disputed'
  | 'cancelled';

export interface RoleSpecificDetails {
  // Supplier / Manufacturer / Wholesaler / Retailer
  suppliedCategories?: string[];
  productionCapacity?: string;
  // Transporter
  vehicleTypes?: VehicleType[];
  fleetSize?: number;
  serviceAreas?: string[];
  baseRatePerKm?: number;
  // Warehouse operator
  warehouseName?: string;
  storageCapacitySqFt?: number;
  storageCapacityTonnes?: number;
  storageTypes?: string[];
}

export interface Business {
  id: string;
  ownerUserId: string;
  name: string;
  registrationNumber?: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  description: string;
  roles: StakeholderRole[];
  phone: string;
  email: string;
  contactPerson: string;
  operatingHours: string;
  certifications?: string[];
  roleDetails?: RoleSpecificDetails;
  joinedDate: string;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  password: string; // Demo only — local frontend store
  businessId: string;
  roles: StakeholderRole[];
  activeRole: StakeholderRole;
  createdAt: string;
}

export interface ProductListing {
  id: string;
  businessId: string;
  businessName: string;
  ownerRole: StakeholderRole;
  name: string;
  category: ProductCategory;
  availableQuantity: number;
  physicalStock: number;
  reservedStock: number;
  unit: MeasurementUnit;
  moq: number;
  pricePerUnit: number;
  dispatchTimeDays: number;
  locationCity: string;
  locationState: string;
  description: string;
  additionalInfo?: string;
  specifications?: string;
  packaging?: string;
  storageConditions?: string;
  certifications?: string;
  sku: string;
  isAvailable: boolean;
  updatedAt: string;
}

export type StockMovementType =
  | 'initial'
  | 'stock_added'
  | 'reserved'
  | 'reservation_released'
  | 'dispatched'
  | 'received'
  | 'transfer_out'
  | 'transfer_in'
  | 'adjustment';

export interface StockMovement {
  id: string;
  inventoryId: string;
  productName: string;
  businessId: string;
  warehouseId?: string;
  warehouseName?: string;
  type: StockMovementType;
  quantity: number;
  unit: MeasurementUnit;
  previousPhysical: number;
  newPhysical: number;
  previousReserved: number;
  newReserved: number;
  referenceId?: string;
  note: string;
  timestamp: string;
}

export interface ProductBatch {
  id: string;
  batchCode: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  manufacturedDate: string;
  qualityGrade: string;
  warehouseId: string;
  status: 'available' | 'reserved' | 'in_transit' | 'dispatched';
}

export interface InventoryItem {
  id: string;
  businessId: string;
  listingId?: string;
  productName: string;
  sku: string;
  category: ProductCategory;
  warehouseId: string;
  warehouseName: string;
  physicalStock: number;
  reservedStock: number;
  incomingStock: number;
  outgoingStock: number;
  unit: MeasurementUnit;
  reorderLevel: number;
  safetyStock: number;
  unitCost: number;
  batches: ProductBatch[];
  updatedAt: string;
}

export interface OrderItemSnapshot {
  productName: string;
  sku: string;
  listingId?: string;
  quantity: number;
  unit: MeasurementUnit;
  unitPrice: number;
  totalPrice: number;
  dispatchTimeDays: number;
  moqAtConfirmation?: number;
}

export interface Quotation {
  id: string;
  orderId: string;
  fromBusinessId: string;
  fromBusinessName: string;
  quantity: number;
  unit: MeasurementUnit;
  unitPrice: number;
  transportCharge: number;
  totalAmount: number;
  dispatchTimeDays: number;
  validUntil: string;
  paymentTerms: string;
  notes: string;
  status: 'pending' | 'accepted' | 'rejected' | 'superseded';
  createdAt: string;
}

export interface OrderAmendment {
  id: string;
  orderId: string;
  version: number;
  requestedByBusinessId: string;
  requestedByName: string;
  reason: string;
  previousQuantity: number;
  proposedQuantity: number;
  previousUnitPrice: number;
  proposedUnitPrice: number;
  previousDeliveryDate: string;
  proposedDeliveryDate: string;
  buyerApproved: boolean;
  supplierApproved: boolean;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  journeyType: JourneyType;
  buyerBusinessId: string;
  buyerBusinessName: string;
  supplierBusinessId: string;
  supplierBusinessName: string;
  sourceWarehouseId?: string;
  destinationWarehouseId?: string;
  transporterBusinessId?: string;
  transporterName?: string;
  vehicleId?: string;
  vehicleLabel?: string;
  pickupDate?: string;
  pickupTime?: string;
  totalWeight?: number;
  weightUnit?: string;
  transportStatus?: 'none' | 'suggested' | 'requested' | 'accepted' | 'declined' | 'picked_up' | 'in_transit' | 'delivered';
  status: OrderStatus;
  item: OrderItemSnapshot;
  // Frozen snapshot taken at confirmation time (never mutated by listing price changes)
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
  };
  isLocked: boolean;
  buyerConfirmed: boolean;
  supplierConfirmed: boolean;
  deliveryLocation: string;
  requiredDeliveryDate: string;
  expectedBudget?: number;
  paymentTerms: string;
  remarks?: string;
  quotations: Quotation[];
  amendments: OrderAmendment[];
  shipmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  transporterId: string;
  registrationNumber: string;
  vehicleType: VehicleType;
  capacityValue: number;
  capacityUnit: 'tonnes' | 'kg' | 'litres' | 'pallets';
  pricePerKm: number;
  flatTripCharge: number;
  additionalChargesNote: string;
  estimatedDeliveryDays: number;
  serviceAreas: string[];
  available: boolean;
  currentCity: string;
  driverName: string;
  driverPhone: string;
  conditions: string;
}

export interface TransporterProfile {
  id: string;
  businessId: string;
  businessName: string;
  contactPerson: string;
  phone: string;
  email: string;
  headquartersCity: string;
  state: string;
  serviceAreas: string[];
  description: string;
  vehicles: Vehicle[];
  completedTripsCount: number;
  operatingHours: string;
}

export interface TransportRequest {
  id: string;
  shipmentId?: string;
  orderId?: string;
  requesterBusinessId: string;
  requesterName: string;
  transporterId: string;
  transporterName: string;
  vehicleId: string;
  vehicleType: VehicleType;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  pickupLocation: string;
  dropLocation: string;
  distanceKm: number;
  quotedPrice: number;
  pickupDate: string;
  status: 'requested' | 'accepted' | 'rejected' | 'in_progress' | 'completed';
  notes?: string;
  createdAt: string;
}

export interface Warehouse {
  id: string;
  businessId: string;
  name: string;
  operatorName: string;
  address: string;
  city: string;
  state: string;
  totalCapacityTonnes: number;
  usedCapacityTonnes: number;
  availableCapacityTonnes: number;
  storageType: 'Ambient' | 'Temperature Controlled' | 'Cold Storage' | 'Dry Bulk' | 'Bonded';
  productCategories: ProductCategory[];
  phone: string;
  email: string;
  incomingCount: number;
  outgoingCount: number;
  operatingHours: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  shipmentId: string;
  orderId: string;
  imageUri?: string; // Optional local device preview only (not uploaded to cloud storage)
  externalInvoiceUrl?: string; // Optional user-supplied external invoice link
  isUploadedFile?: boolean; // Explicitly false on Spark plan (no Firebase Storage)
  capturedAt: string;
  capturedBy: string;
  // Mock OCR-ready extracted fields (clearly labelled demo data)
  isDemoOcr: boolean;
  extractedProductName: string;
  extractedQuantity: number;
  extractedUnit: MeasurementUnit;
  extractedPackageCount: number;
  extractedBatchNumber: string;
  extractedAmount: number;
}

export interface DispatchRecord {
  id: string;
  shipmentId: string;
  stageId: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  packageCount: number;
  batchNumber: string;
  invoiceReference: string;
  invoiceImageUri?: string;
  externalInvoiceUrl?: string;
  isUploadedFile?: boolean;
  dispatchDate: string;
  dispatchTime: string;
  senderName: string;
  receiverName: string;
  transporterName: string;
  remarks: string;
  submittedBy: string;
  submittedAt: string;
}

export interface ReceivingRecord {
  id: string;
  shipmentId: string;
  stageId: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  packageCount: number;
  batchNumber: string;
  invoiceReference: string;
  receiveDate: string;
  receiveTime: string;
  senderName: string;
  receiverName: string;
  transporterName: string;
  conditionNotes: string;
  evidenceDescription?: string;
  externalEvidenceUrl?: string;
  verificationStatus: VerificationStatus;
  discrepancyNote?: string;
  quantityDifference: number;
  submittedBy: string;
  submittedAt: string;
}

export interface DiscrepancyReport {
  id: string;
  shipmentId: string;
  orderId: string;
  stageId: string;
  reportedBy: string;
  issueType: VerificationStatus;
  invoiceQty: number;
  dispatchQty: number;
  receivedQty: number;
  unit: MeasurementUnit;
  description: string;
  evidenceDescription?: string;
  externalEvidenceUrl?: string;
  status: 'open' | 'under_review' | 'resolved';
  createdAt: string;
}

export interface ShipmentStage {
  id: string;
  sequence: number;
  type: ShipmentStageType;
  title: string;
  senderName: string;
  senderRole: StakeholderRole;
  receiverName: string;
  receiverRole: StakeholderRole;
  location: string;
  date: string;
  time: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  batchNumber?: string;
  invoiceRef?: string;
  handoverStatus: 'pending' | 'in_progress' | 'completed' | 'delayed';
  verificationStatus: VerificationStatus;
  dispatchRecord?: DispatchRecord;
  receivingRecord?: ReceivingRecord;
  notes?: string;
}

export interface RouteWaypoint {
  label: string;
  city: string;
  role: string;
  xPercent: number; // Simulated SVG coordinate (0-100)
  yPercent: number; // Simulated SVG coordinate (0-100)
  completed: boolean;
  isCurrent?: boolean;
  eta?: string;
}

export interface Shipment {
  id: string;
  shipmentCode: string;
  orderId: string;
  orderNumber: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  batchNumber: string;
  status: ShipmentStatus;
  sourceName: string;
  sourceCity: string;
  destinationName: string;
  destinationCity: string;
  currentLocation: string;
  latestUpdate: string;
  assignedTransporterName: string;
  requestedTransporterBusinessId?: string;
  transporterId?: string;
  vehicleId?: string;
  vehicleLabel: string;
  driverName: string;
  pickupDate?: string;
  pickupTime?: string;
  totalWeight?: number;
  weightUnit?: string;
  transportStatus?: 'requested' | 'accepted' | 'declined' | 'picked_up' | 'in_transit' | 'delivered';
  billNumber?: string;
  orderedQuantity?: number;
  dispatchedQuantity?: number;
  dispatchDate?: string;
  dispatchTime?: string;
  dispatchRemarks?: string;
  receivedQuantity?: number;
  receiptOutcome?: string;
  receivedAt?: string;
  discrepancyFlag?: boolean;
  estimatedArrival: string;
  progressPercent: number;
  distanceKm: number;
  invoice?: InvoiceRecord;
  stages: ShipmentStage[];
  waypoints: RouteWaypoint[];
  discrepancies: DiscrepancyReport[];
  createdAt: string;
  updatedAt: string;
}

export type NotificationType =
  | 'new_purchase_request'
  | 'supplier_accepted'
  | 'supplier_rejected'
  | 'quotation_received'
  | 'order_confirmed'
  | 'order_dispatched'
  | 'shipment_collected'
  | 'shipment_location_updated'
  | 'shipment_delayed'
  | 'warehouse_arrival'
  | 'goods_received'
  | 'quantity_mismatch'
  | 'discrepancy_reported'
  | 'ai_risk_alert'
  | 'ai_optimization';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  referenceType?: 'order' | 'shipment' | 'ai' | 'inventory' | 'transport';
  referenceId?: string;
  severity?: 'info' | 'success' | 'warning' | 'error';
}

export type AIAgentType =
  | 'forecasting'
  | 'risk_sensing'
  | 'route_optimization'
  | 'procurement_coordinator';

export type AIRecommendationStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'approval_requested';

export interface RouteOption {
  id: string;
  label: string;
  description: string;
  transporterOrSource: string;
  costInr: number;
  estimatedDays: number;
  delayRecoveryDays: number;
  inventoryAvailability: 'High' | 'Medium' | 'Limited';
  slaCompliancePercent: number;
  riskLevel: 'Low' | 'Medium' | 'High';
  recommended?: boolean;
}

export interface AIRecommendation {
  id: string;
  agent: AIAgentType;
  title: string;
  detectedIssue: string;
  reason: string;
  proposedAction: string;
  estimatedCostInr: number;
  estimatedDeliveryDays: number;
  slaImpact: string;
  expectedBenefit: string;
  confidencePercent: number;
  severity: 'low' | 'medium' | 'high';
  status: AIRecommendationStatus;
  relatedReference?: string;
  options?: RouteOption[];
  createdAt: string;
}

export interface Disruption {
  id: string;
  category: 'supplier_delay' | 'route_bottleneck' | 'warehouse_issue' | 'carrier_capacity' | 'demand_surge' | 'inventory_risk';
  title: string;
  region: string;
  affectedEntity: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  estimatedDelayDays: number;
  description: string;
  status: 'active' | 'mitigated' | 'resolved';
  detectedAt: string;
}

export interface ForecastItem {
  id: string;
  sku: string;
  productName: string;
  currentAvailable: number;
  unit: MeasurementUnit;
  dailyConsumptionRate: number;
  projectedDemand30d: number;
  stockoutHorizonDays: number;
  safetyStockRecommended: number;
  reorderQuantitySuggested: number;
  status: 'healthy' | 'stockout_risk' | 'overstock';
  monthlyTrend: { label: string; actual: number; forecast: number }[];
}

export interface NotificationPreferences {
  inAppOrders: boolean;
  inAppShipments: boolean;
  inAppDiscrepancies: boolean;
  inAppAiAlerts: boolean;
  emailAlertsReady: boolean; // Future backend integration placeholder
  whatsappAlertsReady: boolean; // Future backend integration placeholder
}

export interface Enquiry {
  id: string;
  fromBusinessId: string;
  fromBusinessName: string;
  toBusinessId: string;
  toBusinessName: string;
  listingId?: string;
  productName?: string;
  message: string;
  createdAt: string;
  status: 'sent' | 'replied';
}
