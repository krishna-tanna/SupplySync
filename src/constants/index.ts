import { MeasurementUnit, OrderStatus, ProductCategory, ShipmentStatus, StakeholderRole, VehicleType, VerificationStatus } from '../types';

export const APP_NAME = 'SupplySync AI';
export const APP_TAGLINE =
  'Connecting Every Stakeholder. Tracking Every Movement. Optimising Every Decision.';

export const ROLE_META: Record<
  StakeholderRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    icon: string;
  }
> = {
  buyer: {
    label: 'Buyer',
    shortLabel: 'Buyer',
    description: 'Source raw materials & goods, issue RFQs, confirm orders, and verify receipts.',
    icon: 'cart-outline',
  },
  supplier: {
    label: 'Raw Material Supplier',
    shortLabel: 'Supplier',
    description: 'Publish product listings, manage stock & pricing, send quotations, and dispatch goods.',
    icon: 'leaf-outline',
  },
  manufacturer: {
    label: 'Manufacturer',
    shortLabel: 'Manufacturer',
    description: 'Procure raw materials, track production stock, and ship finished goods.',
    icon: 'construct-outline',
  },
  transporter: {
    label: 'Transporter / Delivery Partner',
    shortLabel: 'Transporter',
    description: 'List vehicles, set trip pricing, accept delivery jobs, and update transit stages.',
    icon: 'bus-outline',
  },
  warehouse_operator: {
    label: 'Warehouse Operator',
    shortLabel: 'Warehouse',
    description: 'Manage storage capacity, verify handovers, and coordinate warehouse transfers.',
    icon: 'business-outline',
  },
  wholesaler: {
    label: 'Wholesaler',
    shortLabel: 'Wholesaler',
    description: 'Buy in bulk, manage regional inventory, and fulfil retailer demand.',
    icon: 'layers-outline',
  },
  retailer: {
    label: 'Retailer',
    shortLabel: 'Retailer',
    description: 'Restock store inventory, place orders, and monitor incoming deliveries.',
    icon: 'storefront-outline',
  },
};

export const ALL_ROLES: StakeholderRole[] = [
  'buyer',
  'supplier',
  'manufacturer',
  'transporter',
  'warehouse_operator',
  'wholesaler',
  'retailer',
];

export const MEASUREMENT_UNITS: { label: string; value: MeasurementUnit }[] = [
  { label: 'kg (Kilograms)', value: 'kg' },
  { label: 'Tonnes', value: 'tonnes' },
  { label: 'Litres', value: 'litres' },
  { label: 'Pieces', value: 'pieces' },
  { label: 'Units', value: 'units' },
  { label: 'Boxes', value: 'boxes' },
  { label: 'Bags', value: 'bags' },
  { label: 'Bales', value: 'bales' },
  { label: 'Rolls', value: 'rolls' },
  { label: 'Drums', value: 'drums' },
  { label: 'Pallets', value: 'pallets' },
];

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Raw Cotton & Textiles',
  'Yarn & Fabrics',
  'Grains & Agri Produce',
  'Chemicals & Dyes',
  'Packaging Materials',
  'Metals & Steel',
  'FMCG & Retail Goods',
  'Industrial Components',
];

export const VEHICLE_TYPES: VehicleType[] = [
  'Mini Truck',
  'Pickup Truck',
  'Light Commercial Vehicle',
  'Medium Truck',
  'Heavy Truck',
  'Refrigerated Vehicle',
  'Container Trailer',
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }
> = {
  draft: { label: 'Draft', tone: 'neutral' },
  request_sent: { label: 'Request Sent', tone: 'info' },
  pending_supplier_response: { label: 'Pending Response', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'error' },
  quotation_received: { label: 'Quotation Received', tone: 'info' },
  negotiation: { label: 'Negotiation', tone: 'warning' },
  confirmed: { label: 'Confirmed & Locked', tone: 'success' },
  preparing_for_dispatch: { label: 'Preparing Dispatch', tone: 'info' },
  dispatched: { label: 'Dispatched', tone: 'info' },
  in_transit: { label: 'In Transit', tone: 'info' },
  arrived_at_warehouse: { label: 'At Warehouse', tone: 'warning' },
  verification_pending: { label: 'Verification Pending', tone: 'warning' },
  delivered: { label: 'Delivered', tone: 'success' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'error' },
  disputed: { label: 'Disputed', tone: 'error' },
};

export const SHIPMENT_STATUS_META: Record<
  ShipmentStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }
> = {
  preparing: { label: 'Preparing', tone: 'neutral' },
  dispatched: { label: 'Dispatched', tone: 'info' },
  in_transit: { label: 'In Transit', tone: 'info' },
  at_warehouse: { label: 'At Warehouse', tone: 'warning' },
  verification_pending: { label: 'Verification Pending', tone: 'warning' },
  delayed: { label: 'Delayed', tone: 'error' },
  delivered: { label: 'Delivered', tone: 'success' },
  completed: { label: 'Completed', tone: 'success' },
  disputed: { label: 'Disputed', tone: 'error' },
  cancelled: { label: 'Cancelled', tone: 'error' },
};

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }
> = {
  fully_matched: { label: 'Fully Matched', tone: 'success' },
  partially_matched: { label: 'Partially Matched', tone: 'warning' },
  partially_received: { label: 'Partially Received', tone: 'warning' },
  quantity_mismatch: { label: 'Quantity Discrepancy', tone: 'error' },
  product_mismatch: { label: 'Product Mismatch', tone: 'error' },
  damaged_goods: { label: 'Damaged Goods', tone: 'error' },
  missing_goods: { label: 'Missing Goods', tone: 'error' },
  pending_verification: { label: 'Pending Verification', tone: 'info' },
};

export const INDIAN_STATES = [
  'Gujarat',
  'Maharashtra',
  'Tamil Nadu',
  'Karnataka',
  'Telangana',
  'Delhi NCR',
  'Rajasthan',
  'Punjab',
  'Uttar Pradesh',
  'West Bengal',
  'Madhya Pradesh',
  'Andhra Pradesh',
  'Kerala',
  'Haryana',
];

export const CONTEXTUAL_HELP: Record<string, { title: string; body: string }> = {
  moq: {
    title: 'Minimum Order Quantity (MOQ)',
    body: 'The minimum quantity a supplier is willing to sell in a single order. MOQ must use the same unit as available quantity and cannot exceed it.',
  },
  dispatchTime: {
    title: 'Dispatch Time',
    body: 'The estimated whole number of days required by the stakeholder to pack and prepare goods for dispatch after order confirmation.',
  },
  reservedStock: {
    title: 'Reserved Stock',
    body: 'Stock already committed to confirmed orders and unavailable for new purchases. Available Stock = Physical Stock − Reserved Stock.',
  },
  orderConfirmation: {
    title: 'Immutable Order Confirmation',
    body: 'Once both buyer and supplier confirm an order, its agreed price, quantity, and terms become locked. Later listing price edits never alter confirmed orders.',
  },
  cameraOnly: {
    title: 'Invoice Reference & External Link',
    body: 'Files are not uploaded or stored by SupplySync AI (Firebase Spark plan). Save your invoice reference details and an optional external invoice URL in Firestore. Optional camera capture stays on this device as a local preview only.',
  },
  demoOcr: {
    title: 'OCR-Ready Demo Interface',
    body: 'Invoice values shown below are simulated demonstration data prepared for future Python FastAPI OCR integration.',
  },
  aiSimulated: {
    title: 'Simulated AI Control Tower',
    body: 'Recommendations, risk scores, and trade-off metrics are generated using transparent local demo logic awaiting future Python agent orchestration.',
  },
  priceSnapshot: {
    title: 'Price Snapshot Protection',
    body: 'Confirmed orders permanently retain the unit price agreed at confirmation, even when the supplier later changes their marketplace listing price.',
  },
};

export interface TourStep {
  id: string;
  title: string;
  description: string;
  icon: string;
  roleTip?: Partial<Record<StakeholderRole, string>>;
}

export const GUIDED_TOUR_STEPS: TourStep[] = [
  {
    id: 'home',
    title: 'Home Dashboard',
    description:
      'Your command centre adapts automatically to your active stakeholder role — showing live KPIs, pending actions, and quick access shortcuts.',
    icon: 'home-outline',
    roleTip: {
      buyer: 'Track incoming receipts, pending supplier quotes, and reorder alerts at a glance.',
      supplier: 'Monitor active buyer requests, low-stock items, and pending dispatches.',
      transporter: 'See new delivery jobs, active pickups, and ongoing trips.',
      warehouse_operator: 'Keep an eye on storage utilisation and pending handovers.',
    },
  },
  {
    id: 'marketplace',
    title: 'Marketplace',
    description:
      'Discover suppliers, buyers, manufacturers, transporters, and warehouses. Filter by product, city, price, MOQ, and dispatch time.',
    icon: 'compass-outline',
  },
  {
    id: 'journey',
    title: 'Start Journey',
    description:
      'Launch a guided Purchase, Sales, or Warehouse Goods Transfer workflow from requirement entry all the way to locked order confirmation.',
    icon: 'navigate-circle-outline',
  },
  {
    id: 'shipments',
    title: 'My Shipments & Verification',
    description:
      'Track multi-stage journeys across transporters and warehouses, capture live camera invoices at dispatch, and verify received quantities.',
    icon: 'cube-outline',
  },
  {
    id: 'inventory',
    title: 'Inventory Ledger',
    description:
      'Physical, Reserved, and Available stock stay synchronised automatically whenever you add stock or confirm orders.',
    icon: 'file-tray-stacked-outline',
  },
  {
    id: 'ai',
    title: 'AI Control Tower',
    description:
      'Review simulated demand forecasts, supply disruptions, route alternatives, and Cost vs SLA comparisons before approving changes.',
    icon: 'analytics-outline',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    description:
      'Stay updated on order confirmations, dispatches, mismatches, and AI risk alerts with one-tap navigation to the relevant record.',
    icon: 'notifications-outline',
  },
  {
    id: 'business',
    title: 'My Business & Role Switcher',
    description:
      'Manage only your own business profile, listings, pricing, and warehouse details. Switch between assigned roles anytime without logging out.',
    icon: 'briefcase-outline',
  },
  {
    id: 'settings',
    title: 'Settings & Help',
    description:
      'Update notification preferences, replay this guided tour anytime, inspect contextual help icons, or sign out safely.',
    icon: 'settings-outline',
  },
];
