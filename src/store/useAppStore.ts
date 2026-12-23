import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Unsubscribe } from 'firebase/firestore';
import { create } from 'zustand';
import {
  DEMO_AI_RECOMMENDATIONS,
  DEMO_BUSINESSES,
  DEMO_DISRUPTIONS,
  DEMO_ENQUIRIES,
  DEMO_FORECASTS,
  DEMO_INVENTORY,
  DEMO_LISTINGS,
  DEMO_NOTIFICATIONS,
  DEMO_ORDERS,
  DEMO_SHIPMENTS,
  DEMO_STOCK_MOVEMENTS,
  DEMO_TRANSPORTERS,
  DEMO_TRANSPORT_REQUESTS,
  DEMO_USERS,
  DEMO_WAREHOUSES,
} from '../mock-data';
import {
  AIRecommendation,
  AIRecommendationStatus,
  AppNotification,
  Business,
  DiscrepancyReport,
  Disruption,
  Enquiry,
  ForecastItem,
  InventoryItem,
  JourneyType,
  MeasurementUnit,
  NotificationPreferences,
  Order,
  OrderAmendment,
  OrderStatus,
  ProductCategory,
  ProductListing,
  Quotation,
  ReceivingRecord,
  RoleSpecificDetails,
  Shipment,
  StakeholderRole,
  StockMovement,
  TransporterProfile,
  TransportRequest,
  User,
  Vehicle,
  VerificationStatus,
  Warehouse,
} from '../types';
import type { BusinessMembershipDoc } from '../types/firestore';
import type {
  AgentRunRecord,
  DisruptionScenarioPreset,
} from '../types/controlTower';
import { computeAvailableStock, generateId, nowTimeLabel, todayIsoDate } from '../utils/format';
import { runLocalControlTowerFallback } from '../services/localControlTowerEngine';
import {
  AUTO_LOGIN_CONFIG,
  PRESET_DISRUPTION_SCENARIOS,
  addInventoryStock,
  addOrderAmendment,
  addVehicleToTransporter,
  checkAIBackendHealth,
  confirmOrderSideTransaction,
  createOrderOrQuotationRequest,
  createProduct,
  createShipmentFromOrder,
  executeControlTowerPlanViaBackend,
  fetchDisruptionScenariosFromBackend,
  getOrderById,
  getShipmentById,
  isFirebaseConfigured,
  loginWithFirebase,
  logoutFromFirebase,
  mapAuthError,
  mapOrderDocToUi,
  mapProductDocToListing,
  mapShipmentDocToUi,
  mapUserDocToUi,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  recordDispatchWithInvoice,
  recordReceivingAndVerify,
  registerWithFirebase,
  rejectOrderBySupplier,
  requestPasswordResetEmail,
  requestTransporterForOrder,
  respondToOrderAmendmentInFirestore,
  respondToTransportRequest,
  startControlTowerRunViaBackend,
  startRealtimeBusinessSync,
  submitQuotationResponse,
  subscribeToAuthState,
  switchActiveBusinessInFirestore,
  switchActiveRoleInFirestore,
  uiOrderStatusToCanonical,
  updateAIRecommendationStatusInFirestore,
  updateBusinessProfile,
  updateDraftOrderInFirestore,
  updateOrderStatusWithReason,
  updateProduct,
  updateShipmentStatus,
  upsertOpeningInventory,
  type BackendHealthStatus,
  type StartControlTowerRunInput,
} from '../services/firebase';

const STORAGE_KEYS = {
  SESSION_USER_ID: '@supplysync_session_user_id',
  MANUAL_LOGOUT: '@supplysync_manual_logout',
  EXTRA_USERS: '@supplysync_extra_users',
  EXTRA_BUSINESSES: '@supplysync_extra_businesses',
  TOUR_COMPLETED_IDS: '@supplysync_tour_completed_ids',
  NOTIF_PREFS: '@supplysync_notif_prefs',
};

// Module-level listener cleanup references (kept outside reactive Zustand state)
let stopAuthListener: Unsubscribe | null = null;
let stopDataSync: (() => void) | null = null;
let activeSyncKey: string | null = null;
let autoLoginAttempted = false;

function clearRealtimeSync() {
  if (stopDataSync) {
    stopDataSync();
    stopDataSync = null;
  }
  activeSyncKey = null;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  mobile: string;
  password: string;
  businessName: string;
  registrationNumber?: string;
  address: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  description: string;
  roles: StakeholderRole[];
  roleDetails?: RoleSpecificDetails;
}

export interface CreateOrderPayload {
  journeyType: JourneyType;
  buyerBusinessId: string;
  buyerBusinessName: string;
  supplierBusinessId: string;
  supplierBusinessName: string;
  productName: string;
  sku?: string;
  listingId?: string;
  quantity: number;
  unit: MeasurementUnit;
  unitPrice: number;
  dispatchTimeDays: number;
  deliveryLocation: string;
  requiredDeliveryDate: string;
  expectedBudget?: number;
  paymentTerms: string;
  remarks?: string;
  sourceWarehouseId?: string;
  destinationWarehouseId?: string;
  transporterBusinessId?: string;
  transporterName?: string;
}

export interface DispatchSubmitPayload {
  shipmentId: string;
  productName: string;
  quantity: number;
  unit: MeasurementUnit;
  packageCount: number;
  totalWeight?: number;
  weightUnit?: string;
  vehicleLabel?: string;
  batchNumber: string;
  invoiceReference: string;
  invoiceImageUri?: string;
  externalInvoiceUrl?: string;
  dispatchDate: string;
  dispatchTime: string;
  senderName: string;
  receiverName: string;
  transporterName: string;
  remarks: string;
}

export interface ReceivingSubmitPayload {
  shipmentId: string;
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
  reportedIssueType?: VerificationStatus;
  discrepancyNote?: string;
}

interface AppState {
  hydrated: boolean;
  dataSource: 'firebase' | 'demo_fallback';
  syncError: string | null;
  memberships: BusinessMembershipDoc[];

  users: User[];
  businesses: Business[];
  currentUser: User | null;
  isAuthenticated: boolean;
  rememberMe: boolean;
  completedTourUserIds: string[];
  showTourModal: boolean;
  showWelcomeTourPrompt: boolean;

  listings: ProductListing[];
  inventory: InventoryItem[];
  stockMovements: StockMovement[];
  orders: Order[];
  shipments: Shipment[];
  transporters: TransporterProfile[];
  transportRequests: TransportRequest[];
  warehouses: Warehouse[];
  notifications: AppNotification[];
  enquiries: Enquiry[];
  forecasts: ForecastItem[];
  disruptions: Disruption[];
  aiRecommendations: AIRecommendation[];
  agentRuns: AgentRunRecord[];
  activeRunId: string | null;
  scenarioPresets: DisruptionScenarioPreset[];
  aiBackendHealth: BackendHealthStatus | null;
  isRunningAgents: boolean;
  notificationPrefs: NotificationPreferences;

  // Hydration & Auth
  hydrate: () => Promise<void>;
  registerAccount: (payload: RegisterPayload) => Promise<{ ok: boolean; error?: string; user?: User }>;
  login: (identifier: string, password: string, rememberMe: boolean) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  resetPassword: (identifier: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  switchActiveRole: (role: StakeholderRole) => void;
  switchActiveBusiness: (businessId: string, preferredRole?: StakeholderRole) => Promise<{ ok: boolean; error?: string }>;
  startTour: () => void;
  dismissTourPrompt: (markDone?: boolean) => Promise<void>;
  completeTour: () => Promise<void>;
  replayTour: () => void;

  // Business & Permissions
  getCurrentBusiness: () => Business | undefined;
  updateOwnBusiness: (patch: Partial<Business>) => { ok: boolean; error?: string };

  // Listings
  addListing: (
    listing: Omit<
      ProductListing,
      'id' | 'businessId' | 'businessName' | 'ownerRole' | 'reservedStock' | 'physicalStock' | 'updatedAt' | 'sku' | 'isAvailable'
    >
  ) => Promise<{ ok: boolean; listing?: ProductListing; error?: string }>;
  updateListing: (
    listingId: string,
    patch: Partial<ProductListing>
  ) => { ok: boolean; error?: string };

  // Inventory
  addStock: (inventoryId: string, quantityToAdd: number, note: string, batchCode?: string) => { ok: boolean; error?: string };

  // Enquiries
  sendEnquiry: (toBusinessId: string, toBusinessName: string, message: string, listingId?: string, productName?: string) => void;

  // Orders & Quotations
  createOrder: (payload: CreateOrderPayload) => Promise<{ ok: boolean; order?: Order; error?: string }>;
  fetchOrderById: (orderId: string) => Promise<Order | null>;
  updateDraftOrder: (orderId: string, patch: { quantity?: number; unitPrice?: number; deliveryLocation?: string; requiredDeliveryDate?: string; remarks?: string }) => { ok: boolean; error?: string };
  sendQuotation: (orderId: string, quote: Omit<Quotation, 'id' | 'orderId' | 'status' | 'createdAt'>) => void;
  acceptOrderSide: (orderId: string, side: 'buyer' | 'supplier') => Promise<{ ok: boolean; error?: string; locked?: boolean }>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => { ok: boolean; error?: string };
  rejectOrder: (orderId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  requestTransporter: (params: {
    orderId: string;
    transporterId: string;
    transporterBusinessId: string;
    transporterName: string;
    pickupDate: string;
    pickupTime: string;
    totalWeight: number;
    weightUnit: string;
    vehicleId?: string;
    vehicleLabel?: string;
    notes?: string;
  }) => Promise<{ ok: boolean; shipmentId?: string; error?: string }>;
  respondToTransportAssignment: (params: {
    shipmentId: string;
    accept: boolean;
    vehicleId?: string;
    vehicleLabel?: string;
    vehicleType?: string;
    vehicleNumber?: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  advanceShipmentMilestone: (params: {
    shipmentId: string;
    status: 'picked_up' | 'in_transit' | 'delivered';
    locationLabel: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  requestOrderAmendment: (
    orderId: string,
    amendment: { reason: string; proposedQuantity: number; proposedUnitPrice: number; proposedDeliveryDate: string }
  ) => void;
  respondToAmendment: (orderId: string, amendmentId: string, approve: boolean) => void;

  // Transport
  addVehicle: (vehicle: Omit<Vehicle, 'id' | 'transporterId'>) => { ok: boolean; error?: string };
  sendTransportRequest: (req: Omit<TransportRequest, 'id' | 'status' | 'createdAt'>) => TransportRequest;
  updateTransportRequestStatus: (requestId: string, status: TransportRequest['status']) => void;

  // Shipments, Dispatch (Camera), Receiving & Discrepancy
  submitDispatch: (payload: DispatchSubmitPayload) => { ok: boolean; error?: string };
  submitReceiving: (payload: ReceivingSubmitPayload) => {
    ok: boolean;
    receipt?: ReceivingRecord;
    discrepancy?: DiscrepancyReport;
    error?: string;
  };
  createShipmentForOrder: (orderId: string, transporterName?: string) => Promise<{ ok: boolean; shipment?: Shipment; error?: string }>;
  fetchShipmentById: (shipmentId: string) => Promise<Shipment | null>;

  // AI Control Tower (PS-05 Multi-Agent)
  updateAIRecommendationStatus: (id: string, status: AIRecommendationStatus, note?: string) => void;
  refreshAIBackendHealth: (wakeColdServer?: boolean) => Promise<BackendHealthStatus>;
  setActiveRunId: (runId: string | null) => void;
  runAutonomousControlTower: (
    input: Omit<StartControlTowerRunInput, 'businessId'>
  ) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>;
  executeControlTowerPlan: (
    runId: string,
    planId: string,
    note?: string
  ) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>;

  // Notifications
  pushNotification: (n: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  updateNotificationPrefs: (patch: Partial<NotificationPreferences>) => void;
}

const DEFAULT_PREFS: NotificationPreferences = {
  inAppOrders: true,
  inAppShipments: true,
  inAppDiscrepancies: true,
  inAppAiAlerts: true,
  emailAlertsReady: false,
  whatsappAlertsReady: false,
};

function attachBusinessSync(
  userId: string,
  businessId: string,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void
) {
  if (!isFirebaseConfigured || !userId || !businessId) return;
  const nextKey = `${userId}__${businessId}`;
  if (activeSyncKey === nextKey && stopDataSync) return;

  clearRealtimeSync();
  activeSyncKey = nextKey;

  stopDataSync = startRealtimeBusinessSync(userId, businessId, {
    onBusinesses: (businesses) => set({ businesses }),
    onListings: (listings) => set({ listings }),
    onOrders: (orders) => set({ orders }),
    onInventory: (inventory) => set({ inventory }),
    onWarehouses: (warehouses) => set({ warehouses }),
    onTransporters: (transporters) => set({ transporters }),
    onShipments: (shipments) => set({ shipments }),
    onNotifications: (notifications) => set({ notifications }),
    onAIRecommendations: (aiRecommendations) => set({ aiRecommendations }),
    onAgentRuns: (agentRuns) =>
      set((s) => ({
        agentRuns: agentRuns.length > 0 ? agentRuns : s.agentRuns,
        activeRunId: s.activeRunId ?? agentRuns[0]?.runId ?? null,
      })),
    onError: (scope, err) => {
      console.warn(`[SupplySync Firestore sync:${scope}]`, err.message);
      set({ syncError: `[${scope}] ${err.message}` });
    },
  });
}

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  dataSource: isFirebaseConfigured ? 'firebase' : 'demo_fallback',
  syncError: null,
  memberships: [],

  users: isFirebaseConfigured ? [] : DEMO_USERS,
  businesses: isFirebaseConfigured ? [] : DEMO_BUSINESSES,
  currentUser: null,
  isAuthenticated: false,
  rememberMe: false,
  completedTourUserIds: [],
  showTourModal: false,
  showWelcomeTourPrompt: false,

  listings: isFirebaseConfigured ? [] : DEMO_LISTINGS,
  inventory: isFirebaseConfigured ? [] : DEMO_INVENTORY,
  stockMovements: isFirebaseConfigured ? [] : DEMO_STOCK_MOVEMENTS,
  orders: isFirebaseConfigured ? [] : DEMO_ORDERS,
  shipments: isFirebaseConfigured ? [] : DEMO_SHIPMENTS,
  transporters: isFirebaseConfigured ? [] : DEMO_TRANSPORTERS,
  transportRequests: isFirebaseConfigured ? [] : DEMO_TRANSPORT_REQUESTS,
  warehouses: isFirebaseConfigured ? [] : DEMO_WAREHOUSES,
  notifications: isFirebaseConfigured ? [] : DEMO_NOTIFICATIONS,
  enquiries: isFirebaseConfigured ? [] : DEMO_ENQUIRIES,
  forecasts: isFirebaseConfigured ? [] : DEMO_FORECASTS,
  disruptions: isFirebaseConfigured ? [] : DEMO_DISRUPTIONS,
  aiRecommendations: isFirebaseConfigured ? [] : DEMO_AI_RECOMMENDATIONS,
  agentRuns: [],
  activeRunId: null,
  scenarioPresets: PRESET_DISRUPTION_SCENARIOS,
  aiBackendHealth: null,
  isRunningAgents: false,
  notificationPrefs: DEFAULT_PREFS,

  hydrate: async () => {
    try {
      const [tourRaw, prefsRaw, manualLogoutRaw] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.TOUR_COMPLETED_IDS),
        AsyncStorage.getItem(STORAGE_KEYS.NOTIF_PREFS),
        AsyncStorage.getItem(STORAGE_KEYS.MANUAL_LOGOUT),
      ]);
      const completedTourUserIds: string[] = tourRaw ? JSON.parse(tourRaw) : [];
      const notificationPrefs: NotificationPreferences = prefsRaw
        ? { ...DEFAULT_PREFS, ...JSON.parse(prefsRaw) }
        : DEFAULT_PREFS;
      const manualLogout = manualLogoutRaw === 'true';

      if (isFirebaseConfigured) {
        set({ completedTourUserIds, notificationPrefs, dataSource: 'firebase' });
        if (stopAuthListener) stopAuthListener();
        stopAuthListener = subscribeToAuthState((bundle) => {
          if (!bundle) {
            // Attempt direct auto-login once on cold start unless the user explicitly logged out
            if (AUTO_LOGIN_CONFIG.enabled && !autoLoginAttempted && !manualLogout) {
              autoLoginAttempted = true;
              loginWithFirebase(AUTO_LOGIN_CONFIG.email, AUTO_LOGIN_CONFIG.password)
                .then((autoBundle) => {
                  const uiUser = mapUserDocToUi(autoBundle.userDoc, autoBundle.memberships);
                  set({
                    currentUser: uiUser,
                    memberships: autoBundle.memberships,
                    isAuthenticated: true,
                    rememberMe: true,
                    hydrated: true,
                    syncError: null,
                  });
                  attachBusinessSync(uiUser.id, uiUser.businessId, set);
                })
                .catch(() => {
                  clearRealtimeSync();
                  set({
                    currentUser: null,
                    memberships: [],
                    isAuthenticated: false,
                    hydrated: true,
                  });
                });
              return;
            }

            clearRealtimeSync();
            set({
              currentUser: null,
              memberships: [],
              isAuthenticated: false,
              hydrated: true,
              orders: [],
              inventory: [],
              shipments: [],
              notifications: [],
              aiRecommendations: [],
            });
            return;
          }
          autoLoginAttempted = true;
          const uiUser = mapUserDocToUi(bundle.userDoc, bundle.memberships);
          set({
            currentUser: uiUser,
            memberships: bundle.memberships,
            isAuthenticated: true,
            hydrated: true,
            syncError: null,
          });
          attachBusinessSync(uiUser.id, uiUser.businessId, set);
        });
        return;
      }

      // Demo fallback mode when Web SDK keys are not yet populated in `.env`
      const [sessionId, extraUsersRaw, extraBizRaw] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.SESSION_USER_ID),
        AsyncStorage.getItem(STORAGE_KEYS.EXTRA_USERS),
        AsyncStorage.getItem(STORAGE_KEYS.EXTRA_BUSINESSES),
      ]);

      const extraUsers: User[] = extraUsersRaw ? JSON.parse(extraUsersRaw) : [];
      const extraBiz: Business[] = extraBizRaw ? JSON.parse(extraBizRaw) : [];

      const users = [...DEMO_USERS, ...extraUsers.filter((u) => !DEMO_USERS.some((d) => d.id === u.id))];
      const businesses = [
        ...DEMO_BUSINESSES,
        ...extraBiz.filter((b) => !DEMO_BUSINESSES.some((d) => d.id === b.id)),
      ];
      let restoredUser = sessionId ? users.find((u) => u.id === sessionId) ?? null : null;
      if (!restoredUser && AUTO_LOGIN_CONFIG.enabled && !manualLogout) {
        restoredUser =
          users.find((u) => u.email.toLowerCase() === AUTO_LOGIN_CONFIG.email.toLowerCase()) ??
          users[0] ??
          null;
      }

      set({
        dataSource: 'demo_fallback',
        users,
        businesses,
        completedTourUserIds,
        notificationPrefs,
        currentUser: restoredUser,
        isAuthenticated: Boolean(restoredUser),
        rememberMe: Boolean(restoredUser),
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  registerAccount: async (payload) => {
    // Prevent auto-login from kicking in after registration signs out
    autoLoginAttempted = true;
    await AsyncStorage.setItem(STORAGE_KEYS.MANUAL_LOGOUT, 'true').catch(() => {});

    if (isFirebaseConfigured) {
      try {
        const res = await registerWithFirebase(payload);
        const uiUser = mapUserDocToUi(res.userDoc, [res.membershipDoc]);
        // STRICT RULE: Registration NEVER auto-logs in! `registerWithFirebase` already signed out.
        return { ok: true, user: uiUser };
      } catch (err) {
        return { ok: false, error: mapAuthError(err) };
      }
    }

    const state = get();
    const emailNorm = payload.email.trim().toLowerCase();
    const mobileNorm = payload.mobile.trim();

    if (state.users.some((u) => u.email.toLowerCase() === emailNorm)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }
    if (state.users.some((u) => u.mobile === mobileNorm)) {
      return { ok: false, error: 'An account with this mobile number already exists.' };
    }
    if (payload.roles.length === 0) {
      return { ok: false, error: 'Select at least one stakeholder role.' };
    }

    const userId = generateId('usr');
    const bizId = generateId('biz');

    const newBusiness: Business = {
      id: bizId,
      ownerUserId: userId,
      name: payload.businessName.trim(),
      registrationNumber: payload.registrationNumber?.trim() || undefined,
      address: payload.address.trim(),
      city: payload.city.trim(),
      state: payload.state.trim(),
      country: payload.country.trim(),
      postalCode: payload.postalCode.trim(),
      description: payload.description.trim(),
      roles: payload.roles,
      phone: `+91 ${mobileNorm}`,
      email: emailNorm,
      contactPerson: payload.fullName.trim(),
      operatingHours: 'Mon–Sat, 9:00 AM – 6:30 PM IST',
      roleDetails: payload.roleDetails,
      joinedDate: todayIsoDate(),
    };

    const newUser: User = {
      id: userId,
      fullName: payload.fullName.trim(),
      email: emailNorm,
      mobile: mobileNorm,
      password: payload.password,
      businessId: bizId,
      roles: payload.roles,
      activeRole: payload.roles[0],
      createdAt: new Date().toISOString(),
    };

    const updatedUsers = [...state.users, newUser];
    const updatedBusinesses = [...state.businesses, newBusiness];
    const updatedWarehouses = payload.roles.includes('warehouse_operator')
      ? [
          ...state.warehouses,
          {
            id: generateId('wh'),
            businessId: bizId,
            name: payload.roleDetails?.warehouseName || `${payload.businessName} Warehouse`,
            operatorName: payload.businessName,
            address: payload.address,
            city: payload.city,
            state: payload.state,
            totalCapacityTonnes: payload.roleDetails?.storageCapacityTonnes || 300,
            usedCapacityTonnes: 0,
            availableCapacityTonnes: payload.roleDetails?.storageCapacityTonnes || 300,
            storageType: 'Ambient' as const,
            productCategories: ['Raw Cotton & Textiles'] as ProductCategory[],
            phone: `+91 ${mobileNorm}`,
            email: emailNorm,
            incomingCount: 0,
            outgoingCount: 0,
            operatingHours: 'Mon–Sat, 8:00 AM – 7:00 PM IST',
          },
        ]
      : state.warehouses;

    // IMPORTANT: Registration NEVER auto-logs the user in!
    set({
      users: updatedUsers,
      businesses: updatedBusinesses,
      warehouses: updatedWarehouses,
    });

    try {
      const extraUsers = updatedUsers.filter((u) => !DEMO_USERS.some((d) => d.id === u.id));
      const extraBiz = updatedBusinesses.filter((b) => !DEMO_BUSINESSES.some((d) => d.id === b.id));
      await AsyncStorage.setItem(STORAGE_KEYS.EXTRA_USERS, JSON.stringify(extraUsers));
      await AsyncStorage.setItem(STORAGE_KEYS.EXTRA_BUSINESSES, JSON.stringify(extraBiz));
    } catch {
      // Non-fatal in demo mode
    }

    return { ok: true, user: newUser };
  },

  login: async (identifier, password, rememberMe) => {
    if (isFirebaseConfigured) {
      const trimmed = identifier.trim();
      if (!trimmed.includes('@')) {
        return {
          ok: false,
          error: 'Firebase Authentication requires your registered email address to sign in.',
        };
      }
      try {
        const bundle = await loginWithFirebase(trimmed, password);
        autoLoginAttempted = true;
        await AsyncStorage.removeItem(STORAGE_KEYS.MANUAL_LOGOUT).catch(() => {});
        const uiUser = mapUserDocToUi(bundle.userDoc, bundle.memberships);
        const hasSeenTour = get().completedTourUserIds.includes(uiUser.id);
        set({
          currentUser: uiUser,
          memberships: bundle.memberships,
          isAuthenticated: true,
          rememberMe,
          showWelcomeTourPrompt: !hasSeenTour,
          showTourModal: false,
          syncError: null,
        });
        attachBusinessSync(uiUser.id, uiUser.businessId, set);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: mapAuthError(err) };
      }
    }

    const idNorm = identifier.trim().toLowerCase().replace(/\s|-/g, '');
    const user = get().users.find(
      (u) =>
        u.email.toLowerCase() === idNorm ||
        u.mobile.replace(/\s|-/g, '') === idNorm ||
        `+91${u.mobile}` === idNorm
    );

    if (!user) {
      return { ok: false, error: 'No demo account found for that email or mobile number.' };
    }
    if (user.password !== password) {
      return { ok: false, error: 'Incorrect password. Please try again.' };
    }

    const hasSeenTour = get().completedTourUserIds.includes(user.id);

    set({
      currentUser: user,
      isAuthenticated: true,
      rememberMe,
      showWelcomeTourPrompt: !hasSeenTour,
      showTourModal: false,
    });

    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.MANUAL_LOGOUT);
      if (rememberMe) {
        await AsyncStorage.setItem(STORAGE_KEYS.SESSION_USER_ID, user.id);
      } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.SESSION_USER_ID);
      }
    } catch {
      // Ignore storage error in demo
    }

    return { ok: true };
  },

  logout: async () => {
    autoLoginAttempted = true;
    clearRealtimeSync();
    await AsyncStorage.setItem(STORAGE_KEYS.MANUAL_LOGOUT, 'true').catch(() => {});
    if (isFirebaseConfigured) {
      await logoutFromFirebase().catch(() => {});
    }
    set({
      currentUser: null,
      memberships: [],
      isAuthenticated: false,
      rememberMe: false,
      showTourModal: false,
      showWelcomeTourPrompt: false,
    });
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.SESSION_USER_ID);
    } catch {
      // Ignore
    }
  },

  resetPassword: async (identifier, newPassword) => {
    if (isFirebaseConfigured) {
      const trimmed = identifier.trim();
      if (!trimmed.includes('@')) {
        return { ok: false, error: 'Enter your registered email address for password reset.' };
      }
      try {
        await requestPasswordResetEmail(trimmed);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: mapAuthError(err) };
      }
    }

    const idNorm = identifier.trim().toLowerCase().replace(/\s|-/g, '');
    const users = get().users;
    const idx = users.findIndex(
      (u) => u.email.toLowerCase() === idNorm || u.mobile.replace(/\s|-/g, '') === idNorm
    );
    if (idx === -1) {
      return { ok: false, error: 'Account not found for that email or mobile number.' };
    }
    const updated = users.map((u, i) => (i === idx ? { ...u, password: newPassword } : u));
    set({ users: updated });
    try {
      const extraUsers = updated.filter((u) => !DEMO_USERS.some((d) => d.id === u.id));
      await AsyncStorage.setItem(STORAGE_KEYS.EXTRA_USERS, JSON.stringify(extraUsers));
    } catch {
      // Ignore
    }
    return { ok: true };
  },

  switchActiveRole: (role) => {
    const user = get().currentUser;
    if (!user || !user.roles.includes(role)) return;
    const updatedUser: User = { ...user, activeRole: role };
    set((s) => ({
      currentUser: updatedUser,
      users: s.users.map((u) => (u.id === user.id ? updatedUser : u)),
    }));
    if (isFirebaseConfigured && user.businessId) {
      switchActiveRoleInFirestore(user.id, user.businessId, role).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Role switch sync failed.' });
      });
    }
  },

  switchActiveBusiness: async (businessId, preferredRole) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Authentication required.' };
    if (!isFirebaseConfigured) {
      return { ok: false, error: 'Multi-business switching requires active Firebase membership.' };
    }
    try {
      const nextRole = await switchActiveBusinessInFirestore(user.id, businessId, preferredRole);
      const membership = get().memberships.find((m) => m.businessId === businessId);
      const nextRoles = membership?.roles ?? [nextRole];
      const updatedUser: User = { ...user, businessId, roles: nextRoles, activeRole: nextRole };
      set({ currentUser: updatedUser });
      attachBusinessSync(user.id, businessId, set);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to switch business.' };
    }
  },

  startTour: () => {
    set({ showWelcomeTourPrompt: false, showTourModal: true });
  },

  dismissTourPrompt: async (markDone = true) => {
    const user = get().currentUser;
    set({ showWelcomeTourPrompt: false, showTourModal: false });
    if (markDone && user) {
      const nextIds = Array.from(new Set([...get().completedTourUserIds, user.id]));
      set({ completedTourUserIds: nextIds });
      try {
        await AsyncStorage.setItem(STORAGE_KEYS.TOUR_COMPLETED_IDS, JSON.stringify(nextIds));
      } catch {
        // Ignore
      }
    }
  },

  completeTour: async () => {
    const user = get().currentUser;
    set({ showTourModal: false, showWelcomeTourPrompt: false });
    if (user) {
      const nextIds = Array.from(new Set([...get().completedTourUserIds, user.id]));
      set({ completedTourUserIds: nextIds });
      try {
        await AsyncStorage.setItem(STORAGE_KEYS.TOUR_COMPLETED_IDS, JSON.stringify(nextIds));
      } catch {
        // Ignore
      }
    }
  },

  replayTour: () => {
    set({ showWelcomeTourPrompt: false, showTourModal: true });
  },

  getCurrentBusiness: () => {
    const user = get().currentUser;
    if (!user) return undefined;
    return get().businesses.find((b) => b.id === user.businessId);
  },

  updateOwnBusiness: (patch) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'You must be logged in.' };
    if (patch.id && patch.id !== user.businessId) {
      return { ok: false, error: 'Permission denied: you can only edit your own business.' };
    }
    const currentBiz = get().getCurrentBusiness();
    set((s) => ({
      businesses: s.businesses.map((b) =>
        b.id === user.businessId ? { ...b, ...patch, id: b.id, ownerUserId: b.ownerUserId } : b
      ),
    }));

    if (isFirebaseConfigured && currentBiz) {
      const merged = { ...currentBiz, ...patch };
      updateBusinessProfile(user.id, user.businessId, {
        businessName: merged.name,
        description: merged.description || null,
        registrationNumber: merged.registrationNumber ?? null,
        address: {
          street: merged.address,
          city: merged.city,
          state: merged.state,
          country: merged.country,
          postalCode: merged.postalCode,
        },
        contactDetails: {
          phone: merged.phone,
          email: merged.email,
          contactPerson: merged.contactPerson,
          operatingHours: merged.operatingHours,
        },
        certifications: merged.certifications,
        roleDetails: merged.roleDetails ?? null,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Failed to update business.' });
      });
    }

    return { ok: true };
  },

  addListing: async (input) => {
    const user = get().currentUser;
    const biz = get().getCurrentBusiness();
    if (!user || !biz) return { ok: false, error: 'Authentication required.' };
    if (input.moq > input.availableQuantity) {
      return { ok: false, error: 'MOQ cannot exceed available quantity.' };
    }

    const sku = `${input.name.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;
    const userWarehouse = get().warehouses.find((w) => w.businessId === biz.id) || get().warehouses[0];

    if (isFirebaseConfigured) {
      try {
        const prod = await createProduct({
          actorUserId: user.id,
          businessId: biz.id,
          businessName: biz.name,
          ownerRole: user.activeRole,
          productName: input.name,
          category: input.category,
          description: input.description,
          price: input.pricePerUnit,
          unit: input.unit,
          availableQuantity: input.availableQuantity,
          MOQ: input.moq,
          dispatchTime: input.dispatchTimeDays,
          locationCity: input.locationCity || biz.city,
          locationState: input.locationState || biz.state,
          sku,
          additionalInfo: input.additionalInfo,
          specifications: input.specifications,
          packaging: input.packaging,
          storageConditions: input.storageConditions,
          certifications: input.certifications,
        });

        if (userWarehouse && userWarehouse.businessId === biz.id) {
          await upsertOpeningInventory({
            actorUserId: user.id,
            businessId: biz.id,
            warehouseId: userWarehouse.id,
            warehouseName: userWarehouse.name,
            productId: prod.productId,
            productName: prod.productName,
            sku: prod.sku || sku,
            category: prod.category,
            quantity: prod.availableQuantity,
            unit: prod.unit,
            unitCost: prod.price,
            batchCode: `B-${todayIsoDate().slice(2).replace(/-/g, '')}`,
          }).catch(() => {});
        }

        const uiListing = mapProductDocToListing({
          ...prod,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        set((s) => ({
          listings: [uiListing, ...s.listings.filter((l) => l.id !== uiListing.id)],
          syncError: null,
        }));
        return { ok: true, listing: uiListing };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save listing to Firestore.';
        set({ syncError: message });
        return { ok: false, error: message };
      }
    }

    const newListing: ProductListing = {
      ...input,
      id: generateId('lst'),
      businessId: biz.id,
      businessName: biz.name,
      ownerRole: user.activeRole,
      physicalStock: input.availableQuantity,
      reservedStock: 0,
      sku,
      isAvailable: input.availableQuantity > 0,
      updatedAt: new Date().toISOString(),
    };

    const newInvItem: InventoryItem = {
      id: generateId('inv'),
      businessId: biz.id,
      listingId: newListing.id,
      productName: newListing.name,
      sku: newListing.sku,
      category: newListing.category,
      warehouseId: userWarehouse?.id || 'wh-default',
      warehouseName: userWarehouse?.name || `${biz.city} Main Depot`,
      physicalStock: newListing.physicalStock,
      reservedStock: 0,
      incomingStock: 0,
      outgoingStock: 0,
      unit: newListing.unit,
      reorderLevel: Math.max(10, Math.round(newListing.physicalStock * 0.25)),
      safetyStock: Math.max(5, Math.round(newListing.physicalStock * 0.15)),
      unitCost: newListing.pricePerUnit,
      batches: [
        {
          id: generateId('bat'),
          batchCode: `B-${todayIsoDate().slice(2).replace(/-/g, '')}`,
          productName: newListing.name,
          quantity: newListing.physicalStock,
          unit: newListing.unit,
          manufacturedDate: todayIsoDate(),
          qualityGrade: 'Standard',
          warehouseId: userWarehouse?.id || 'wh-default',
          status: 'available',
        },
      ],
      updatedAt: new Date().toISOString(),
    };

    set((s) => ({
      listings: [newListing, ...s.listings],
      inventory: [newInvItem, ...s.inventory],
      stockMovements: [
        {
          id: generateId('mov'),
          inventoryId: newInvItem.id,
          productName: newInvItem.productName,
          businessId: biz.id,
          warehouseId: newInvItem.warehouseId,
          warehouseName: newInvItem.warehouseName,
          type: 'initial',
          quantity: newInvItem.physicalStock,
          unit: newInvItem.unit,
          previousPhysical: 0,
          newPhysical: newInvItem.physicalStock,
          previousReserved: 0,
          newReserved: 0,
          referenceId: newListing.sku,
          note: 'Opening stock added when creating marketplace listing.',
          timestamp: new Date().toISOString(),
        },
        ...s.stockMovements,
      ],
    }));

    return { ok: true, listing: newListing };
  },

  updateListing: (listingId, patch) => {
    const user = get().currentUser;
    const existing = get().listings.find((l) => l.id === listingId);
    if (!user || !existing) return { ok: false, error: 'Listing not found.' };
    if (existing.businessId !== user.businessId) {
      return { ok: false, error: 'Permission denied: you can only edit your own listings.' };
    }

    const nextPhysical = patch.availableQuantity !== undefined
      ? Math.max(existing.reservedStock, patch.availableQuantity + existing.reservedStock)
      : existing.physicalStock;
    const nextAvailable = patch.availableQuantity !== undefined
      ? patch.availableQuantity
      : existing.availableQuantity;
    const nextMoq = patch.moq !== undefined ? patch.moq : existing.moq;

    if (nextMoq > nextAvailable) {
      return { ok: false, error: `MOQ (${nextMoq}) cannot exceed available quantity (${nextAvailable}).` };
    }

    // Notice: confirmed orders are NEVER touched here (Price Snapshot Rule!)
    set((s) => ({
      listings: s.listings.map((l) =>
        l.id === listingId
          ? {
              ...l,
              ...patch,
              physicalStock: nextPhysical,
              availableQuantity: nextAvailable,
              isAvailable: nextAvailable > 0,
              updatedAt: new Date().toISOString(),
            }
          : l
      ),
      inventory: s.inventory.map((inv) =>
        inv.listingId === listingId
          ? {
              ...inv,
              productName: patch.name ?? inv.productName,
              physicalStock: nextPhysical,
              updatedAt: new Date().toISOString(),
            }
          : inv
      ),
    }));

    if (isFirebaseConfigured) {
      updateProduct({
        actorUserId: user.id,
        businessId: user.businessId,
        productId: listingId,
        patch: {
          productName: patch.name,
          category: patch.category,
          description: patch.description,
          price: patch.pricePerUnit,
          unit: patch.unit,
          availableQuantity: patch.availableQuantity,
          MOQ: patch.moq,
          dispatchTime: patch.dispatchTimeDays,
          additionalInfo: patch.additionalInfo,
          specifications: patch.specifications,
          packaging: patch.packaging,
          storageConditions: patch.storageConditions,
          certifications: patch.certifications,
        },
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Failed to update listing.' });
      });
    }

    return { ok: true };
  },

  addStock: (inventoryId, quantityToAdd, note, batchCode) => {
    if (!Number.isFinite(quantityToAdd) || quantityToAdd <= 0) {
      return { ok: false, error: 'Quantity to add must be greater than zero.' };
    }
    const item = get().inventory.find((i) => i.id === inventoryId);
    const user = get().currentUser;
    if (!item || !user) return { ok: false, error: 'Inventory record not found.' };
    if (item.businessId !== user.businessId) {
      return { ok: false, error: 'Permission denied: cannot modify another stakeholder’s inventory.' };
    }

    const newPhysical = item.physicalStock + quantityToAdd; // ADD, never overwrite
    const newAvailable = computeAvailableStock(newPhysical, item.reservedStock);

    const newBatch = batchCode
      ? [
          {
            id: generateId('bat'),
            batchCode,
            productName: item.productName,
            quantity: quantityToAdd,
            unit: item.unit,
            manufacturedDate: todayIsoDate(),
            qualityGrade: 'Verified',
            warehouseId: item.warehouseId,
            status: 'available' as const,
          },
          ...item.batches,
        ]
      : item.batches;

    const movement: StockMovement = {
      id: generateId('mov'),
      inventoryId: item.id,
      productName: item.productName,
      businessId: item.businessId,
      warehouseId: item.warehouseId,
      warehouseName: item.warehouseName,
      type: 'stock_added',
      quantity: quantityToAdd,
      unit: item.unit,
      previousPhysical: item.physicalStock,
      newPhysical,
      previousReserved: item.reservedStock,
      newReserved: item.reservedStock,
      referenceId: batchCode || 'MANUAL-ADD',
      note: note.trim() || `Added ${quantityToAdd} ${item.unit} to physical stock.`,
      timestamp: new Date().toISOString(),
    };

    set((s) => ({
      inventory: s.inventory.map((i) =>
        i.id === inventoryId
          ? { ...i, physicalStock: newPhysical, batches: newBatch, updatedAt: new Date().toISOString() }
          : i
      ),
      listings: s.listings.map((l) =>
        l.id === item.listingId
          ? {
              ...l,
              physicalStock: newPhysical,
              availableQuantity: newAvailable,
              isAvailable: newAvailable > 0,
              updatedAt: new Date().toISOString(),
            }
          : l
      ),
      stockMovements: [movement, ...s.stockMovements],
    }));

    if (isFirebaseConfigured) {
      addInventoryStock({
        actorUserId: user.id,
        businessId: user.businessId,
        inventoryId,
        quantityToAdd,
        note,
        batchCode,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Stock transaction failed.' });
      });
    }

    return { ok: true };
  },

  sendEnquiry: (toBusinessId, toBusinessName, message, listingId, productName) => {
    const biz = get().getCurrentBusiness();
    const user = get().currentUser;
    if (!biz) return;
    const enquiry: Enquiry = {
      id: generateId('enq'),
      fromBusinessId: biz.id,
      fromBusinessName: biz.name,
      toBusinessId,
      toBusinessName,
      listingId,
      productName,
      message,
      createdAt: new Date().toISOString(),
      status: 'sent',
    };
    set((s) => ({ enquiries: [enquiry, ...s.enquiries] }));
    if (isFirebaseConfigured && user && listingId) {
      createOrderOrQuotationRequest({
        actorUserId: user.id,
        orderType: 'quotation_request',
        buyerBusinessId: biz.id,
        supplierBusinessId: toBusinessId,
        productId: listingId,
        quantity: 1,
        unit: 'units',
        unitPrice: 1,
        dispatchTimeDays: 3,
        deliveryLocation: biz.city,
        requiredDeliveryDate: todayIsoDate(),
        paymentTerms: 'To be quoted',
        remarks: message,
      }).catch(() => {});
    }
    get().pushNotification({
      type: 'new_purchase_request',
      title: `Enquiry Sent to ${toBusinessName}`,
      message: productName ? `Regarding ${productName}: ${message.slice(0, 70)}` : message.slice(0, 80),
      severity: 'info',
    });
  },

  createOrder: async (payload) => {
    const user = get().currentUser;

    if (isFirebaseConfigured) {
      if (!user) {
        return { ok: false, error: 'You must be signed in to place an order.' };
      }
      try {
        const orderDoc = await createOrderOrQuotationRequest({
          actorUserId: user.id,
          orderType:
            payload.journeyType === 'transfer'
              ? 'warehouse_transfer'
              : payload.journeyType === 'sales'
              ? 'sales_proposal'
              : 'purchase_request',
          buyerBusinessId: payload.buyerBusinessId,
          supplierBusinessId: payload.supplierBusinessId,
          productId: payload.listingId || payload.sku || `transfer-${Date.now().toString(36)}`,
          productName: payload.productName,
          quantity: payload.quantity,
          unit: payload.unit,
          unitPrice: payload.unitPrice,
          dispatchTimeDays: payload.dispatchTimeDays,
          deliveryLocation: payload.deliveryLocation,
          requiredDeliveryDate: payload.requiredDeliveryDate,
          paymentTerms: payload.paymentTerms,
          expectedBudget: payload.expectedBudget,
          remarks: payload.remarks,
          sourceWarehouseId: payload.sourceWarehouseId,
          destinationWarehouseId: payload.destinationWarehouseId,
          transporterBusinessId: payload.transporterBusinessId,
          transporterName: payload.transporterName,
          sku: payload.sku,
        });

        const uiOrder = mapOrderDocToUi(orderDoc);
        // Upsert using the EXACT Firestore document ID so OrderDetailScreen finds it immediately
        // and stays matched when onSnapshot refreshes `orders`.
        set((s) => ({
          orders: [uiOrder, ...s.orders.filter((o) => o.id !== uiOrder.id)],
          syncError: null,
        }));
        return { ok: true, order: uiOrder };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create order in Firestore.';
        console.warn('[SupplySync createOrder failed]', message);
        set({ syncError: message });
        return { ok: false, error: message };
      }
    }

    const orderNumber = `ORD-2026-${Math.floor(1100 + Math.random() * 8800)}`;
    const isTransfer = payload.journeyType === 'transfer';
    const total = payload.quantity * payload.unitPrice;
    const newOrder: Order = {
      id: generateId('ord'),
      orderNumber,
      journeyType: payload.journeyType,
      buyerBusinessId: payload.buyerBusinessId,
      buyerBusinessName: payload.buyerBusinessName,
      supplierBusinessId: payload.supplierBusinessId,
      supplierBusinessName: payload.supplierBusinessName,
      sourceWarehouseId: payload.sourceWarehouseId,
      destinationWarehouseId: payload.destinationWarehouseId,
      transporterBusinessId: payload.transporterBusinessId,
      transporterName: payload.transporterName,
      status: isTransfer ? 'confirmed' : payload.journeyType === 'sales' ? 'quotation_received' : 'request_sent',
      item: {
        productName: payload.productName,
        sku: payload.sku || `SKU-${Math.floor(100 + Math.random() * 899)}`,
        listingId: payload.listingId,
        quantity: payload.quantity,
        unit: payload.unit,
        unitPrice: payload.unitPrice,
        totalPrice: total,
        dispatchTimeDays: payload.dispatchTimeDays,
      },
      isLocked: isTransfer,
      buyerConfirmed: payload.journeyType === 'purchase' || isTransfer,
      supplierConfirmed: payload.journeyType === 'sales' || isTransfer,
      confirmedSnapshot: isTransfer
        ? {
            confirmedAt: new Date().toISOString(),
            productName: payload.productName,
            quantity: payload.quantity,
            unit: payload.unit,
            unitPrice: payload.unitPrice,
            totalPrice: total,
            dispatchTimeDays: payload.dispatchTimeDays,
            deliveryLocation: payload.deliveryLocation,
            paymentTerms: payload.paymentTerms,
            deliveryDate: payload.requiredDeliveryDate,
          }
        : undefined,
      deliveryLocation: payload.deliveryLocation,
      requiredDeliveryDate: payload.requiredDeliveryDate,
      expectedBudget: payload.expectedBudget,
      paymentTerms: payload.paymentTerms,
      remarks: payload.remarks,
      quotations: [],
      amendments: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    set((s) => ({ orders: [newOrder, ...s.orders] }));

    get().pushNotification({
      type: 'new_purchase_request',
      title:
        payload.journeyType === 'transfer'
          ? `Transfer Created: ${orderNumber}`
          : payload.journeyType === 'sales'
          ? `Sales Proposal Sent: ${orderNumber}`
          : `Purchase Request Sent: ${orderNumber}`,
      message: `${payload.quantity} ${payload.unit} of ${payload.productName} with ${
        payload.journeyType === 'sales' ? payload.buyerBusinessName : payload.supplierBusinessName
      }.`,
      referenceType: 'order',
      referenceId: newOrder.id,
      severity: 'info',
    });

    return { ok: true, order: newOrder };
  },

  fetchOrderById: async (orderId) => {
    const existing = get().orders.find((o) => o.id === orderId);
    if (existing) return existing;
    if (!isFirebaseConfigured || !orderId) return null;
    try {
      const docData = await getOrderById(orderId);
      if (!docData) return null;
      const uiOrder = mapOrderDocToUi(docData);
      set((s) => ({
        orders: [uiOrder, ...s.orders.filter((o) => o.id !== uiOrder.id)],
      }));
      return uiOrder;
    } catch (err) {
      console.warn('[SupplySync fetchOrderById]', err instanceof Error ? err.message : err);
      return null;
    }
  },

  updateDraftOrder: (orderId, patch) => {
    const order = get().orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.isLocked) {
      return {
        ok: false,
        error: 'This order is confirmed and locked. Submit an Amendment Request instead.',
      };
    }

    set((s) => ({
      orders: s.orders.map((o) => {
        if (o.id !== orderId) return o;
        const nextQty = patch.quantity ?? o.item.quantity;
        const nextPrice = patch.unitPrice ?? o.item.unitPrice;
        return {
          ...o,
          item: {
            ...o.item,
            quantity: nextQty,
            unitPrice: nextPrice,
            totalPrice: nextQty * nextPrice,
          },
          deliveryLocation: patch.deliveryLocation ?? o.deliveryLocation,
          requiredDeliveryDate: patch.requiredDeliveryDate ?? o.requiredDeliveryDate,
          remarks: patch.remarks ?? o.remarks,
          status: 'negotiation',
          updatedAt: new Date().toISOString(),
        };
      }),
    }));

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      updateDraftOrderInFirestore({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        orderId,
        patch,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Draft order update failed.' });
      });
    }

    return { ok: true };
  },

  sendQuotation: (orderId, quote) => {
    const newQuote: Quotation = {
      ...quote,
      id: generateId('quo'),
      orderId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    set((s) => ({
      orders: s.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'quotation_received',
              supplierConfirmed: true,
              buyerConfirmed: false,
              item: {
                ...o.item,
                quantity: quote.quantity,
                unitPrice: quote.unitPrice,
                totalPrice: quote.quantity * quote.unitPrice,
                dispatchTimeDays: quote.dispatchTimeDays,
              },
              quotations: [
                newQuote,
                ...o.quotations.map((q) => ({ ...q, status: 'superseded' as const })),
              ],
              updatedAt: new Date().toISOString(),
            }
          : o
      ),
    }));

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      submitQuotationResponse({
        actorUserId: user.id,
        supplierBusinessId: user.businessId,
        orderId,
        quote,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Quotation submission failed.' });
      });
    } else {
      get().pushNotification({
        type: 'quotation_received',
        title: `Quotation Sent (${quote.quantity} ${quote.unit})`,
        message: `${quote.fromBusinessName} quoted ₹${quote.unitPrice}/${quote.unit}. Review to confirm.`,
        referenceType: 'order',
        referenceId: orderId,
        severity: 'info',
      });
    }
  },

  acceptOrderSide: async (orderId, side) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.isLocked) return { ok: true, locked: true };

    const buyerConfirmed = side === 'buyer' ? true : order.buyerConfirmed;
    const supplierConfirmed = side === 'supplier' ? true : order.supplierConfirmed;
    const bothConfirmed = buyerConfirmed && supplierConfirmed;

    if (bothConfirmed && order.item.listingId) {
      const listing = state.listings.find((l) => l.id === order.item.listingId);
      if (listing && order.item.quantity > listing.availableQuantity) {
        return {
          ok: false,
          error: `Insufficient available stock (${listing.availableQuantity} ${listing.unit}) to confirm ${order.item.quantity} ${order.item.unit}.`,
        };
      }
    }

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      try {
        const res = await confirmOrderSideTransaction({
          actorUserId: user.id,
          actorBusinessId: user.businessId,
          orderId,
          side,
        });
        return { ok: true, locked: res.locked };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Order confirmation transaction failed.';
        set({ syncError: message });
        return { ok: false, error: message };
      }
    }

    const latestQuote = order.quotations[0];
    const snapshotPrice = latestQuote ? latestQuote.unitPrice : order.item.unitPrice;
    const snapshotQty = latestQuote ? latestQuote.quantity : order.item.quantity;

    set((s) => {
      const updatedOrders = s.orders.map((o) => {
        if (o.id !== orderId) return o;
        return {
          ...o,
          buyerConfirmed,
          supplierConfirmed,
          isLocked: bothConfirmed,
          status: bothConfirmed ? ('confirmed' as OrderStatus) : ('accepted' as OrderStatus),
          item: bothConfirmed
            ? { ...o.item, unitPrice: snapshotPrice, quantity: snapshotQty, totalPrice: snapshotPrice * snapshotQty }
            : o.item,
          confirmedSnapshot: bothConfirmed
            ? {
                confirmedAt: new Date().toISOString(),
                productName: o.item.productName,
                quantity: snapshotQty,
                unit: o.item.unit,
                unitPrice: snapshotPrice,
                totalPrice: snapshotPrice * snapshotQty,
                dispatchTimeDays: o.item.dispatchTimeDays,
                deliveryLocation: o.deliveryLocation,
                paymentTerms: o.paymentTerms,
                deliveryDate: o.requiredDeliveryDate,
              }
            : o.confirmedSnapshot,
          quotations: bothConfirmed
            ? o.quotations.map((q, idx) => (idx === 0 ? { ...q, status: 'accepted' as const } : q))
            : o.quotations,
          updatedAt: new Date().toISOString(),
        };
      });

      let updatedListings = s.listings;
      let updatedInventory = s.inventory;
      let updatedMovements = s.stockMovements;

      if (bothConfirmed && order.item.listingId) {
        const targetListing = s.listings.find((l) => l.id === order.item.listingId);
        if (targetListing) {
          const nextReserved = targetListing.reservedStock + snapshotQty;
          const nextAvailable = computeAvailableStock(targetListing.physicalStock, nextReserved);
          updatedListings = s.listings.map((l) =>
            l.id === targetListing.id
              ? {
                  ...l,
                  reservedStock: nextReserved,
                  availableQuantity: nextAvailable,
                  isAvailable: nextAvailable > 0,
                }
              : l
          );
        }

        const invMatch = s.inventory.find((i) => i.listingId === order.item.listingId);
        if (invMatch) {
          const nextRes = Math.min(invMatch.physicalStock, invMatch.reservedStock + snapshotQty);
          updatedInventory = s.inventory.map((i) =>
            i.id === invMatch.id ? { ...i, reservedStock: nextRes, outgoingStock: i.outgoingStock + snapshotQty } : i
          );
          updatedMovements = [
            {
              id: generateId('mov'),
              inventoryId: invMatch.id,
              productName: invMatch.productName,
              businessId: invMatch.businessId,
              warehouseId: invMatch.warehouseId,
              warehouseName: invMatch.warehouseName,
              type: 'reserved',
              quantity: snapshotQty,
              unit: invMatch.unit,
              previousPhysical: invMatch.physicalStock,
              newPhysical: invMatch.physicalStock,
              previousReserved: invMatch.reservedStock,
              newReserved: nextRes,
              referenceId: order.orderNumber,
              note: `Reserved on confirmation of ${order.orderNumber} (price locked at ₹${snapshotPrice}/${invMatch.unit}).`,
              timestamp: new Date().toISOString(),
            },
            ...updatedMovements,
          ];
        }
      }

      return {
        orders: updatedOrders,
        listings: updatedListings,
        inventory: updatedInventory,
        stockMovements: updatedMovements,
      };
    });

    if (bothConfirmed) {
      get().pushNotification({
        type: 'order_confirmed',
        title: `Order Confirmed & Locked: ${order.orderNumber}`,
        message: `${snapshotQty} ${order.item.unit} of ${order.item.productName} locked at ₹${snapshotPrice}/${order.item.unit}. Inventory reserved.`,
        referenceType: 'order',
        referenceId: order.id,
        severity: 'success',
      });
    } else {
      get().pushNotification({
        type: 'supplier_accepted',
        title: `${side === 'buyer' ? 'Buyer' : 'Supplier'} Approved ${order.orderNumber}`,
        message: 'Awaiting counterparty confirmation to lock commercial terms.',
        referenceType: 'order',
        referenceId: order.id,
        severity: 'info',
      });
    }

    return { ok: true, locked: bothConfirmed };
  },

  updateOrderStatus: (orderId, status) => {
    const order = get().orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const shouldRelease =
      status === 'cancelled' &&
      order.isLocked &&
      ['confirmed', 'preparing_for_dispatch'].includes(order.status);

    set((s) => {
      let updatedListings = s.listings;
      let updatedInventory = s.inventory;
      let updatedMovements = s.stockMovements;

      if (shouldRelease && order.item.listingId) {
        const qty = order.confirmedSnapshot?.quantity ?? order.item.quantity;
        updatedListings = s.listings.map((l) => {
          if (l.id !== order.item.listingId) return l;
          const nextRes = Math.max(0, l.reservedStock - qty);
          return {
            ...l,
            reservedStock: nextRes,
            availableQuantity: computeAvailableStock(l.physicalStock, nextRes),
            isAvailable: true,
          };
        });
        const inv = s.inventory.find((i) => i.listingId === order.item.listingId);
        if (inv) {
          const nextRes = Math.max(0, inv.reservedStock - qty);
          updatedInventory = s.inventory.map((i) =>
            i.id === inv.id ? { ...i, reservedStock: nextRes, outgoingStock: Math.max(0, i.outgoingStock - qty) } : i
          );
          updatedMovements = [
            {
              id: generateId('mov'),
              inventoryId: inv.id,
              productName: inv.productName,
              businessId: inv.businessId,
              type: 'reservation_released',
              quantity: qty,
              unit: inv.unit,
              previousPhysical: inv.physicalStock,
              newPhysical: inv.physicalStock,
              previousReserved: inv.reservedStock,
              newReserved: nextRes,
              referenceId: order.orderNumber,
              note: `Released reservation after cancelling ${order.orderNumber} before dispatch.`,
              timestamp: new Date().toISOString(),
            },
            ...updatedMovements,
          ];
        }
      }

      return {
        orders: s.orders.map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o
        ),
        listings: updatedListings,
        inventory: updatedInventory,
        stockMovements: updatedMovements,
      };
    });

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      updateOrderStatusWithReason({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        orderId,
        nextStatus: uiOrderStatusToCanonical(status),
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Order status update failed.' });
      });
    }

    return { ok: true };
  },

  rejectOrder: async (orderId, reason) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Authentication required.' };
    try {
      if (isFirebaseConfigured) {
        await rejectOrderBySupplier({
          actorUserId: user.id,
          actorBusinessId: user.businessId,
          orderId,
          reason,
        });
      }
      set((s) => ({
        orders: s.orders.map((o) => (o.id === orderId ? { ...o, status: 'rejected', updatedAt: new Date().toISOString() } : o)),
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to reject order.' };
    }
  },

  requestTransporter: async (params) => {
    const user = get().currentUser;
    const order = get().orders.find((o) => o.id === params.orderId);
    if (!user || !order) return { ok: false, error: 'Order or user not found.' };
    try {
      const supBiz = get().businesses.find((b) => b.id === order.supplierBusinessId);
      const buyBiz = get().businesses.find((b) => b.id === order.buyerBusinessId);
      const shp = await requestTransporterForOrder({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        orderId: params.orderId,
        transporterId: params.transporterId,
        transporterBusinessId: params.transporterBusinessId,
        transporterName: params.transporterName,
        pickupLocation: {
          label: supBiz?.name || order.supplierBusinessName,
          city: supBiz?.city || 'Rajkot',
          state: supBiz?.state || 'Gujarat',
        },
        destinationLocation: {
          label: order.deliveryLocation || buyBiz?.city || order.buyerBusinessName,
          city: buyBiz?.city || 'Rajkot',
          state: buyBiz?.state || 'Gujarat',
        },
        pickupDate: params.pickupDate,
        pickupTime: params.pickupTime,
        totalWeight: params.totalWeight,
        weightUnit: params.weightUnit,
        vehicleId: params.vehicleId,
        vehicleLabel: params.vehicleLabel,
        notes: params.notes,
      });
      return { ok: true, shipmentId: shp.shipmentId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to request transporter.' };
    }
  },

  respondToTransportAssignment: async (params) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Authentication required.' };
    try {
      await respondToTransportRequest({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        shipmentId: params.shipmentId,
        accept: params.accept,
        vehicleId: params.vehicleId,
        vehicleLabel: params.vehicleLabel,
        vehicleType: params.vehicleType,
        vehicleNumber: params.vehicleNumber,
        notes: params.notes,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to respond to transport request.' };
    }
  },

  advanceShipmentMilestone: async (params) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Authentication required.' };
    try {
      await updateShipmentStatus({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        shipmentId: params.shipmentId,
        status: params.status,
        locationLabel: params.locationLabel,
        notes: params.notes,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to update shipment milestone.' };
    }
  },

  requestOrderAmendment: (orderId, amendment) => {
    const biz = get().getCurrentBusiness();
    const user = get().currentUser;
    const order = get().orders.find((o) => o.id === orderId);
    if (!biz || !order) return;

    const newAmendment: OrderAmendment = {
      id: generateId('amd'),
      orderId,
      version: order.amendments.length + 1,
      requestedByBusinessId: biz.id,
      requestedByName: biz.name,
      reason: amendment.reason,
      previousQuantity: order.confirmedSnapshot?.quantity ?? order.item.quantity,
      proposedQuantity: amendment.proposedQuantity,
      previousUnitPrice: order.confirmedSnapshot?.unitPrice ?? order.item.unitPrice,
      proposedUnitPrice: amendment.proposedUnitPrice,
      previousDeliveryDate: order.confirmedSnapshot?.deliveryDate ?? order.requiredDeliveryDate,
      proposedDeliveryDate: amendment.proposedDeliveryDate,
      buyerApproved: biz.id === order.buyerBusinessId,
      supplierApproved: biz.id === order.supplierBusinessId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    set((s) => ({
      orders: s.orders.map((o) =>
        o.id === orderId
          ? { ...o, amendments: [newAmendment, ...o.amendments], updatedAt: new Date().toISOString() }
          : o
      ),
    }));

    if (isFirebaseConfigured && user) {
      addOrderAmendment({
        actorUserId: user.id,
        actorBusinessId: biz.id,
        actorBusinessName: biz.name,
        orderId,
        amendment: newAmendment,
      }).catch(() => {});
    }

    get().pushNotification({
      type: 'ai_optimization',
      title: `Amendment v${newAmendment.version} Requested`,
      message: `${order.orderNumber}: Proposed ${amendment.proposedQuantity} ${order.item.unit} at ₹${amendment.proposedUnitPrice}. Original terms stay preserved until both approve.`,
      referenceType: 'order',
      referenceId: orderId,
      severity: 'warning',
    });
  },

  respondToAmendment: (orderId, amendmentId, approve) => {
    const biz = get().getCurrentBusiness();
    const user = get().currentUser;
    if (!biz) return;
    set((s) => ({
      orders: s.orders.map((o) => {
        if (o.id !== orderId) return o;
        return {
          ...o,
          amendments: o.amendments.map((a) => {
            if (a.id !== amendmentId) return a;
            if (!approve) return { ...a, status: 'rejected' as const };
            return {
              ...a,
              buyerApproved: true,
              supplierApproved: true,
              status: 'approved' as const,
            };
          }),
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
    if (isFirebaseConfigured && user) {
      respondToOrderAmendmentInFirestore({
        actorUserId: user.id,
        actorBusinessId: biz.id,
        orderId,
        amendmentId,
        approve,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Amendment response failed.' });
      });
    }
    get().pushNotification({
      type: approve ? 'order_confirmed' : 'supplier_rejected',
      title: approve ? 'Amendment Approved (New Version Logged)' : 'Amendment Rejected',
      message: approve
        ? 'Original confirmed order terms remain intact for audit; amendment version recorded.'
        : 'Original confirmed order terms continue unchanged.',
      referenceType: 'order',
      referenceId: orderId,
      severity: approve ? 'success' : 'error',
    });
  },

  addVehicle: (vehicle) => {
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Login required.' };
    const profile = get().transporters.find((t) => t.businessId === user.businessId);
    if (!profile) {
      return { ok: false, error: 'No transporter profile linked to this account.' };
    }
    const newVeh: Vehicle = { ...vehicle, id: generateId('veh'), transporterId: profile.id };
    set((s) => ({
      transporters: s.transporters.map((t) =>
        t.id === profile.id ? { ...t, vehicles: [newVeh, ...t.vehicles] } : t
      ),
    }));
    if (isFirebaseConfigured) {
      addVehicleToTransporter({
        actorUserId: user.id,
        businessId: user.businessId,
        transporterId: profile.id,
        vehicle,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Failed to save vehicle.' });
      });
    }
    return { ok: true };
  },

  sendTransportRequest: (req) => {
    const newReq: TransportRequest = {
      ...req,
      id: generateId('trq'),
      status: 'requested',
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ transportRequests: [newReq, ...s.transportRequests] }));
    get().pushNotification({
      type: 'shipment_collected',
      title: `Transport Request Sent`,
      message: `${req.transporterName} requested for ${req.productName} (${req.pickupLocation} → ${req.dropLocation}).`,
      referenceType: 'transport',
      referenceId: newReq.id,
      severity: 'info',
    });
    return newReq;
  },

  updateTransportRequestStatus: (requestId, status) => {
    set((s) => ({
      transportRequests: s.transportRequests.map((r) => (r.id === requestId ? { ...r, status } : r)),
    }));
    const req = get().transportRequests.find((r) => r.id === requestId);
    if (req) {
      get().pushNotification({
        type: status === 'accepted' ? 'supplier_accepted' : status === 'rejected' ? 'supplier_rejected' : 'shipment_location_updated',
        title: `Transport Request ${status.replace('_', ' ')}`,
        message: `${req.transporterName} · ${req.vehicleType} (${req.pickupLocation} → ${req.dropLocation})`,
        severity: status === 'accepted' ? 'success' : status === 'rejected' ? 'error' : 'info',
      });
    }
  },

  createShipmentForOrder: async (orderId, transporterName = 'DeshLine Freight & Logistics') => {
    const order = get().orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.shipmentId) {
      const existing = get().shipments.find((sh) => sh.id === order.shipmentId);
      if (existing) return { ok: true, shipment: existing };
    }

    const user = get().currentUser;
    if (isFirebaseConfigured) {
      if (!user) return { ok: false, error: 'Authentication required.' };
      try {
        const supplierBiz = get().businesses.find((b) => b.id === order.supplierBusinessId);
        const buyerBiz = get().businesses.find((b) => b.id === order.buyerBusinessId);
        const shipmentDoc = await createShipmentFromOrder({
          actorUserId: user.id,
          actorBusinessId: user.businessId,
          orderId,
          transporterName,
          pickupLocation: {
            label: order.supplierBusinessName,
            city: supplierBiz?.city || 'Origin',
            state: supplierBiz?.state || 'India',
          },
          destinationLocation: {
            label: order.buyerBusinessName,
            city: buyerBiz?.city || order.deliveryLocation.split(',')[0]?.trim() || 'Destination',
            state: buyerBiz?.state || 'India',
          },
          estimatedDeliveryTime: order.requiredDeliveryDate,
        });
        const uiShipment = mapShipmentDocToUi(shipmentDoc, []);
        set((s) => ({
          shipments: [uiShipment, ...s.shipments.filter((sh) => sh.id !== uiShipment.id)],
          orders: s.orders.map((o) =>
            o.id === orderId
              ? { ...o, shipmentId: uiShipment.id, status: 'preparing_for_dispatch' }
              : o
          ),
          syncError: null,
        }));
        return { ok: true, shipment: uiShipment };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Shipment creation failed.';
        console.warn('[SupplySync createShipmentForOrder failed]', message);
        set({ syncError: message });
        return { ok: false, error: message };
      }
    }

    const shpId = generateId('shp');
    const code = `SHP-2026-${Math.floor(500 + Math.random() * 499)}`;
    const qty = order.confirmedSnapshot?.quantity ?? order.item.quantity;
    const newShipment: Shipment = {
      id: shpId,
      shipmentCode: code,
      orderId: order.id,
      orderNumber: order.orderNumber,
      productName: order.item.productName,
      quantity: qty,
      unit: order.item.unit,
      batchNumber: `LOT-${todayIsoDate().slice(2).replace(/-/g, '')}`,
      status: 'preparing',
      sourceName: order.supplierBusinessName,
      sourceCity: 'Origin Hub',
      destinationName: order.buyerBusinessName,
      destinationCity: order.deliveryLocation.split(',')[0] || 'Destination',
      currentLocation: 'Awaiting Dispatch & Live Bill Capture',
      latestUpdate: 'Ready for dispatch verification and camera-only invoice capture.',
      assignedTransporterName: order.transporterName || transporterName,
      vehicleLabel: 'Assigned Vehicle Pending',
      driverName: 'To be assigned',
      estimatedArrival: order.requiredDeliveryDate,
      progressPercent: 18,
      distanceKm: 420,
      waypoints: [
        { label: order.supplierBusinessName.slice(0, 14), city: 'Origin', role: 'Sender', xPercent: 14, yPercent: 72, completed: true, isCurrent: true },
        { label: 'Regional Hub', city: 'Midpoint', role: 'Warehouse', xPercent: 50, yPercent: 48, completed: false },
        { label: order.buyerBusinessName.slice(0, 14), city: 'Dest.', role: 'Receiver', xPercent: 86, yPercent: 24, completed: false },
      ],
      stages: [
        {
          id: generateId('stg'),
          sequence: 1,
          type: 'order_confirmed',
          title: 'Order Confirmed & Locked',
          senderName: order.buyerBusinessName,
          senderRole: 'buyer',
          receiverName: order.supplierBusinessName,
          receiverRole: 'supplier',
          location: order.deliveryLocation,
          date: todayIsoDate(),
          time: nowTimeLabel(),
          productName: order.item.productName,
          quantity: qty,
          unit: order.item.unit,
          handoverStatus: 'completed',
          verificationStatus: 'fully_matched',
        },
        {
          id: generateId('stg'),
          sequence: 2,
          type: 'dispatch_verification',
          title: 'Dispatch Verification & Invoice Capture',
          senderName: order.supplierBusinessName,
          senderRole: 'supplier',
          receiverName: transporterName,
          receiverRole: 'transporter',
          location: 'Dispatch Gate',
          date: todayIsoDate(),
          time: 'Pending',
          productName: order.item.productName,
          quantity: qty,
          unit: order.item.unit,
          handoverStatus: 'pending',
          verificationStatus: 'pending_verification',
        },
      ],
      discrepancies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    set((s) => ({
      shipments: [newShipment, ...s.shipments],
      orders: s.orders.map((o) =>
        o.id === orderId ? { ...o, shipmentId: shpId, status: 'preparing_for_dispatch' } : o
      ),
    }));

    return { ok: true, shipment: newShipment };
  },

  fetchShipmentById: async (shipmentId) => {
    const existing = get().shipments.find((sh) => sh.id === shipmentId);
    if (existing) return existing;
    if (!isFirebaseConfigured || !shipmentId) return null;
    try {
      const docData = await getShipmentById(shipmentId);
      if (!docData) return null;
      const uiShipment = mapShipmentDocToUi(docData, []);
      set((s) => ({
        shipments: [uiShipment, ...s.shipments.filter((sh) => sh.id !== uiShipment.id)],
      }));
      return uiShipment;
    } catch (err) {
      console.warn('[SupplySync fetchShipmentById]', err instanceof Error ? err.message : err);
      return null;
    }
  },

  submitDispatch: (payload) => {
    const shipment = get().shipments.find((sh) => sh.id === payload.shipmentId);
    if (!shipment) return { ok: false, error: 'Shipment not found.' };

    const trimmedInvoiceUrl = (payload.externalInvoiceUrl ?? '').trim();
    if (trimmedInvoiceUrl && !/^https?:\/\/\S+$/i.test(trimmedInvoiceUrl)) {
      return {
        ok: false,
        error: 'Optional external invoice URL must start with http:// or https://.',
      };
    }

    const dispatchRecord = {
      ...payload,
      externalInvoiceUrl: trimmedInvoiceUrl || undefined,
      isUploadedFile: false,
      id: generateId('dsp'),
      stageId: generateId('stg'),
      submittedBy: get().currentUser?.fullName || 'Dispatcher',
      submittedAt: new Date().toISOString(),
    };

    const invoiceRecord = {
      id: generateId('invdoc'),
      invoiceNumber: payload.invoiceReference,
      shipmentId: payload.shipmentId,
      orderId: shipment.orderId,
      imageUri: payload.invoiceImageUri || undefined,
      externalInvoiceUrl: trimmedInvoiceUrl || undefined,
      isUploadedFile: false,
      capturedAt: new Date().toISOString(),
      capturedBy: get().currentUser?.fullName || 'Dispatcher',
      isDemoOcr: true,
      extractedProductName: payload.productName,
      extractedQuantity: payload.quantity,
      extractedUnit: payload.unit,
      extractedPackageCount: payload.packageCount,
      extractedBatchNumber: payload.batchNumber || shipment.batchNumber,
      extractedAmount: payload.quantity * 15,
    };

    set((s) => {
      const linkedOrder = s.orders.find((o) => o.id === shipment.orderId);
      let updatedInventory = s.inventory;
      let updatedListings = s.listings;
      let updatedMovements = s.stockMovements;

      if (linkedOrder?.item.listingId) {
        const inv = s.inventory.find((i) => i.listingId === linkedOrder.item.listingId);
        if (inv) {
          const nextPhys = Math.max(0, inv.physicalStock - payload.quantity);
          const nextRes = Math.max(0, inv.reservedStock - payload.quantity);
          updatedInventory = s.inventory.map((i) =>
            i.id === inv.id ? { ...i, physicalStock: nextPhys, reservedStock: nextRes } : i
          );
          updatedListings = s.listings.map((l) =>
            l.id === inv.listingId
              ? {
                  ...l,
                  physicalStock: nextPhys,
                  reservedStock: nextRes,
                  availableQuantity: computeAvailableStock(nextPhys, nextRes),
                }
              : l
          );
          updatedMovements = [
            {
              id: generateId('mov'),
              inventoryId: inv.id,
              productName: inv.productName,
              businessId: inv.businessId,
              type: 'dispatched',
              quantity: payload.quantity,
              unit: inv.unit,
              previousPhysical: inv.physicalStock,
              newPhysical: nextPhys,
              previousReserved: inv.reservedStock,
              newReserved: nextRes,
              referenceId: shipment.shipmentCode,
              note: `Dispatched with live camera invoice ${payload.invoiceReference}.`,
              timestamp: new Date().toISOString(),
            },
            ...updatedMovements,
          ];
        }
      }

      return {
        shipments: s.shipments.map((sh) => {
          if (sh.id !== payload.shipmentId) return sh;
          return {
            ...sh,
            status: 'in_transit' as const,
            progressPercent: Math.max(sh.progressPercent, 45),
            currentLocation: `Dispatched from ${payload.senderName}`,
            latestUpdate: `Live camera invoice ${payload.invoiceReference} verified. In transit via ${payload.transporterName}.`,
            invoice: invoiceRecord,
            stages: [
              ...sh.stages.filter((st) => st.type !== 'dispatch_verification'),
              {
                id: dispatchRecord.stageId,
                sequence: sh.stages.length + 1,
                type: 'dispatch_verification' as const,
                title: 'Dispatch Verification & Invoice Captured',
                senderName: payload.senderName,
                senderRole: 'supplier' as StakeholderRole,
                receiverName: payload.transporterName,
                receiverRole: 'transporter' as StakeholderRole,
                location: payload.senderName,
                date: payload.dispatchDate,
                time: payload.dispatchTime,
                productName: payload.productName,
                quantity: payload.quantity,
                unit: payload.unit,
                batchNumber: payload.batchNumber,
                invoiceRef: payload.invoiceReference,
                handoverStatus: 'completed' as const,
                verificationStatus: 'fully_matched' as const,
                dispatchRecord,
                notes: payload.remarks,
              },
            ],
            updatedAt: new Date().toISOString(),
          };
        }),
        orders: s.orders.map((o) =>
          o.id === shipment.orderId ? { ...o, status: 'in_transit' } : o
        ),
        inventory: updatedInventory,
        listings: updatedListings,
        stockMovements: updatedMovements,
      };
    });

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      recordDispatchWithInvoice({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        shipmentId: payload.shipmentId,
        invoiceNumber: payload.invoiceReference,
        externalInvoiceUrl: trimmedInvoiceUrl || null,
        productName: payload.productName,
        quantity: payload.quantity,
        unit: payload.unit,
        packageCount: payload.packageCount,
        totalWeight: payload.totalWeight,
        weightUnit: payload.weightUnit,
        vehicleLabel: payload.vehicleLabel,
        dispatchDate: payload.dispatchDate,
        dispatchTime: payload.dispatchTime,
        batchNumber: payload.batchNumber || shipment.batchNumber,
        senderName: payload.senderName,
        transporterName: payload.transporterName,
        remarks: payload.remarks,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Dispatch sync failed.' });
      });
    } else {
      get().pushNotification({
        type: 'order_dispatched',
        title: `Dispatched: ${shipment.shipmentCode}`,
        message: `${payload.quantity} ${payload.unit} of ${payload.productName} dispatched with live camera bill (${payload.invoiceReference}).`,
        referenceType: 'shipment',
        referenceId: shipment.id,
        severity: 'info',
      });
    }

    return { ok: true };
  },

  submitReceiving: (payload) => {
    const shipment = get().shipments.find((sh) => sh.id === payload.shipmentId);
    if (!shipment) return { ok: false, error: 'Shipment not found.' };

    const invoiceQty = shipment.invoice?.extractedQuantity ?? shipment.quantity;
    const dispatchQty = shipment.quantity;
    const diff = payload.quantity - dispatchQty;
    const productMatches =
      payload.productName.trim().toLowerCase() === shipment.productName.trim().toLowerCase();

    let status: VerificationStatus = 'fully_matched';
    if (payload.reportedIssueType && payload.reportedIssueType !== 'fully_matched') {
      status = payload.reportedIssueType;
    } else if (!productMatches) {
      status = 'product_mismatch';
    } else if (diff !== 0) {
      status = 'quantity_mismatch';
    }

    const trimmedEvidenceUrl = (payload.externalEvidenceUrl ?? '').trim();
    if (trimmedEvidenceUrl && !/^https?:\/\/\S+$/i.test(trimmedEvidenceUrl)) {
      return {
        ok: false,
        error: 'Optional external evidence URL must start with http:// or https://.',
      };
    }

    const receivingRecord: ReceivingRecord = {
      ...payload,
      externalEvidenceUrl: trimmedEvidenceUrl || undefined,
      id: generateId('rcv'),
      stageId: generateId('stg'),
      verificationStatus: status,
      quantityDifference: diff,
      submittedBy: get().currentUser?.fullName || 'Receiver',
      submittedAt: new Date().toISOString(),
    };

    let discrepancy: DiscrepancyReport | undefined;
    if (status !== 'fully_matched') {
      discrepancy = {
        id: generateId('dsc'),
        shipmentId: payload.shipmentId,
        orderId: shipment.orderId,
        stageId: receivingRecord.stageId,
        reportedBy: receivingRecord.submittedBy,
        issueType: status,
        invoiceQty,
        dispatchQty,
        receivedQty: payload.quantity,
        unit: payload.unit,
        description:
          payload.discrepancyNote?.trim() ||
          `Detected ${status.replace('_', ' ')}: Invoice ${invoiceQty} ${payload.unit}, Dispatch ${dispatchQty} ${payload.unit}, Received ${payload.quantity} ${payload.unit}.`,
        evidenceDescription: payload.evidenceDescription?.trim() || undefined,
        externalEvidenceUrl: trimmedEvidenceUrl || undefined,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
    }

    set((s) => ({
      shipments: s.shipments.map((sh) => {
        if (sh.id !== payload.shipmentId) return sh;
        return {
          ...sh,
          status: status === 'fully_matched' ? ('completed' as const) : ('disputed' as const),
          progressPercent: 100,
          currentLocation: `${payload.receiverName} (Verified)`,
          latestUpdate:
            status === 'fully_matched'
              ? `Fully matched receipt confirmed (${payload.quantity} ${payload.unit}). Sender notified.`
              : `Discrepancy flagged: ${status.replace('_', ' ')} (${diff} ${payload.unit}).`,
          discrepancies: discrepancy ? [discrepancy, ...sh.discrepancies] : sh.discrepancies,
          stages: [
            ...sh.stages.filter((st) => st.type !== 'buyer_verification'),
            {
              id: receivingRecord.stageId,
              sequence: sh.stages.length + 1,
              type: 'buyer_verification' as const,
              title: status === 'fully_matched' ? 'Buyer Verification — Fully Matched' : 'Buyer Verification — Discrepancy Logged',
              senderName: payload.transporterName,
              senderRole: 'transporter' as StakeholderRole,
              receiverName: payload.receiverName,
              receiverRole: 'buyer' as StakeholderRole,
              location: payload.receiverName,
              date: payload.receiveDate,
              time: payload.receiveTime,
              productName: payload.productName,
              quantity: payload.quantity,
              unit: payload.unit,
              batchNumber: payload.batchNumber,
              invoiceRef: payload.invoiceReference,
              handoverStatus: 'completed' as const,
              verificationStatus: status,
              receivingRecord,
              notes: payload.conditionNotes,
            },
          ],
          waypoints: sh.waypoints.map((wp) => ({ ...wp, completed: true, isCurrent: false })),
          updatedAt: new Date().toISOString(),
        };
      }),
      orders: s.orders.map((o) =>
        o.id === shipment.orderId
          ? { ...o, status: status === 'fully_matched' ? 'completed' : 'disputed' }
          : o
      ),
    }));

    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      recordReceivingAndVerify({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        shipmentId: payload.shipmentId,
        receivedQuantity: payload.quantity,
        productName: payload.productName,
        unit: payload.unit,
        reportedIssueType: payload.reportedIssueType,
        conditionNotes: payload.conditionNotes,
        discrepancyNote: payload.discrepancyNote,
        evidenceDescription: payload.evidenceDescription?.trim() || null,
        externalEvidenceUrl: trimmedEvidenceUrl || null,
        isFinalBuyerReceipt: true,
      }).catch((err) => {
        set({ syncError: err instanceof Error ? err.message : 'Receiving verification sync failed.' });
      });
    } else if (status === 'fully_matched') {
      get().pushNotification({
        type: 'goods_received',
        title: `Receipt Confirmed: ${shipment.shipmentCode}`,
        message: `${payload.receiverName} verified ${payload.quantity} ${payload.unit} of ${payload.productName}. Simulated alert sent to ${payload.senderName}.`,
        referenceType: 'shipment',
        referenceId: shipment.id,
        severity: 'success',
      });
    } else {
      get().pushNotification({
        type: 'discrepancy_reported',
        title: `Discrepancy Reported: ${shipment.shipmentCode}`,
        message: `${status.replace('_', ' ')} — Received ${payload.quantity} vs Dispatched ${dispatchQty} ${payload.unit}.`,
        referenceType: 'shipment',
        referenceId: shipment.id,
        severity: 'error',
      });
    }

    return { ok: true, receipt: receivingRecord, discrepancy };
  },

  updateAIRecommendationStatus: (id, status, note) => {
    set((s) => ({
      aiRecommendations: s.aiRecommendations.map((r) => (r.id === id ? { ...r, status } : r)),
    }));
    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      updateAIRecommendationStatusInFirestore({
        actorUserId: user.id,
        actorBusinessId: user.businessId,
        recommendationId: id,
        status,
      }).catch(() => {});
      return;
    }
    const rec = get().aiRecommendations.find((r) => r.id === id);
    if (rec) {
      get().pushNotification({
        type: 'ai_optimization',
        title: `AI Action ${status.replace('_', ' ')}`,
        message: note || `${rec.title} (${rec.relatedReference || 'Control Tower'})`,
        referenceType: 'ai',
        referenceId: id,
        severity: status === 'accepted' ? 'success' : status === 'rejected' ? 'warning' : 'info',
      });
    }
  },

  refreshAIBackendHealth: async (wakeColdServer = false) => {
    const health = await checkAIBackendHealth({ wakeColdServer });
    const presets = health.reachable
      ? await fetchDisruptionScenariosFromBackend()
      : PRESET_DISRUPTION_SCENARIOS;
    set({ aiBackendHealth: health, scenarioPresets: presets });
    return health;
  },

  setActiveRunId: (runId) => set({ activeRunId: runId }),

  runAutonomousControlTower: async (input) => {
    const user = get().currentUser;
    const biz = get().getCurrentBusiness();
    const businessId = user?.businessId || biz?.id;
    if (!user || !businessId) {
      return { ok: false, error: 'Sign in with an active business account first.' };
    }

    set({ isRunningAgents: true, syncError: null });
    try {
      const liveRun = await startControlTowerRunViaBackend({
        ...input,
        businessId,
      });
      set((s) => ({
        isRunningAgents: false,
        activeRunId: liveRun.runId,
        agentRuns: [liveRun, ...s.agentRuns.filter((r) => r.runId !== liveRun.runId)],
      }));
      return { ok: true, run: liveRun };
    } catch {
      // Transparently fall back to on-device multi-agent engine when FastAPI isn't reachable
      const localRun = runLocalControlTowerFallback({
        businessId,
        userId: user.id,
        businesses: get().businesses,
        warehouses: get().warehouses,
        listings: get().listings,
        inventory: get().inventory,
        shipments: get().shipments,
        scenarioId: input.scenarioId,
        scenarioTitle: input.scenarioTitle,
        customDisruptions: input.customDisruptions,
        budgetCapInr: input.budgetCapInr ?? 120000,
        targetSlaPercent: input.targetSlaPercent ?? 94,
        executionMode: input.executionMode ?? 'human_in_the_loop',
      });
      set((s) => ({
        isRunningAgents: false,
        activeRunId: localRun.runId,
        agentRuns: [localRun, ...s.agentRuns.filter((r) => r.runId !== localRun.runId)],
      }));
      return { ok: true, run: localRun };
    }
  },

  executeControlTowerPlan: async (runId, planId, note) => {
    const user = get().currentUser;
    const biz = get().getCurrentBusiness();
    const run = get().agentRuns.find((r) => r.runId === runId);
    if (!user || !run) return { ok: false, error: 'Agent run not found.' };

    const plan = run.paretoPlans.find((p) => p.planId === planId) || run.paretoPlans[0];
    if (!plan) return { ok: false, error: 'Selected Pareto plan not found.' };

    if (run.sourceEngine === 'langgraph_backend') {
      try {
        const updated = await executeControlTowerPlanViaBackend({
          runId,
          businessId: run.businessId,
          planId: plan.planId,
          approvedByNote: note,
        });
        set((s) => ({
          agentRuns: s.agentRuns.map((r) => (r.runId === runId ? updated : r)),
        }));
        return { ok: true, run: updated };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Backend plan execution failed.',
        };
      }
    }

    // Local/Hybrid execution: commit REAL orders directly through store.createOrder (writes to Firestore!)
    const createdOrderIds: string[] = [];
    for (const tr of plan.transferDirectives) {
      const res = await get().createOrder({
        journeyType: 'transfer',
        buyerBusinessId: run.businessId,
        buyerBusinessName: tr.toWarehouseName,
        supplierBusinessId: run.businessId,
        supplierBusinessName: tr.fromWarehouseName,
        sourceWarehouseId: tr.fromWarehouseId,
        destinationWarehouseId: tr.toWarehouseId,
        transporterName: tr.carrierName,
        productName: tr.productName,
        listingId: tr.productId,
        quantity: tr.quantity,
        unit: (tr.unit as MeasurementUnit) || 'kg',
        unitPrice: 0,
        dispatchTimeDays: Math.max(1, Math.round(tr.transitDays)),
        deliveryLocation: tr.toWarehouseName,
        requiredDeliveryDate: todayIsoDate(),
        paymentTerms: 'Autonomous Warehouse Transfer',
        remarks: `Executed from AI Control Tower (${plan.label}, Run ${run.runId}).`,
      });
      if (res.ok && res.order) createdOrderIds.push(res.order.id);
    }

    for (const po of plan.reorderDirectives) {
      const res = await get().createOrder({
        journeyType: 'purchase',
        buyerBusinessId: run.businessId,
        buyerBusinessName: biz?.name || 'Buyer Hub',
        supplierBusinessId: po.supplierBusinessId,
        supplierBusinessName: po.supplierName,
        productName: po.productName,
        listingId: po.productId,
        quantity: po.quantity,
        unit: (po.unit as MeasurementUnit) || 'kg',
        unitPrice: po.unitPriceInr,
        dispatchTimeDays: Math.max(1, Math.round(po.leadTimeDays)),
        deliveryLocation: po.destinationWarehouseName,
        requiredDeliveryDate: todayIsoDate(),
        paymentTerms: 'Net 15 Days after Verified Receipt',
        remarks: `Autonomous replenishment via ${po.mode} (${plan.label}, Run ${run.runId}).`,
      });
      if (res.ok && res.order) createdOrderIds.push(res.order.id);
    }

    const executedRun: AgentRunRecord = {
      ...run,
      selectedPlanId: plan.planId,
      status: 'executed',
      committedRecords: {
        orderIds: createdOrderIds,
        shipmentIds: plan.rerouteDirectives.map((r) => r.shipmentId),
        notificationIds: plan.supplierCommunications.map((c) => c.id),
      },
      executionLogs: [
        ...run.executionLogs,
        {
          step: run.executionLogs.length + 1,
          agent: 'execution_coordinator',
          phase: 'execution',
          status: 'ok',
          toolName: 'closed_loop_order_committer',
          durationMs: 120,
          summary: `Executed ${plan.label}: committed ${createdOrderIds.length} live order(s) & ${plan.supplierCommunications.length} supplier schedule(s).`,
          details: { orderIds: createdOrderIds },
          timestamp: new Date().toISOString(),
        },
      ],
      updatedAt: new Date().toISOString(),
    };

    set((s) => ({
      agentRuns: s.agentRuns.map((r) => (r.runId === runId ? executedRun : r)),
    }));
    get().pushNotification({
      type: 'ai_optimization',
      title: `Autonomous Plan Executed: ${plan.label}`,
      message: `Committed ${createdOrderIds.length} order(s). Fill rate ${plan.kpis.fillRatePercent}%, delay recovered ${plan.deltaVsBaseline.delayRecoveredDays}d.`,
      referenceType: 'ai',
      referenceId: runId,
      severity: 'success',
    });

    return { ok: true, run: executedRun };
  },

  pushNotification: (n) => {
    const item: AppNotification = {
      ...n,
      id: generateId('ntf'),
      timestamp: new Date().toISOString(),
      read: false,
    };
    set((s) => ({ notifications: [item, ...s.notifications] }));
  },

  markNotificationRead: (id) => {
    set((s) => ({
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
    if (isFirebaseConfigured) {
      markNotificationAsRead(id).catch(() => {});
    }
  },

  markAllNotificationsRead: () => {
    set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    const user = get().currentUser;
    if (isFirebaseConfigured && user) {
      markAllNotificationsAsRead(user.id).catch(() => {});
    }
  },

  updateNotificationPrefs: (patch) => {
    const next = { ...get().notificationPrefs, ...patch };
    set({ notificationPrefs: next });
    AsyncStorage.setItem(STORAGE_KEYS.NOTIF_PREFS, JSON.stringify(next)).catch(() => {});
  },
}));
