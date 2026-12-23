/**
 * Real-time Firestore Synchronization Manager.
 *
 * Subscribes to the authenticated user's authorized collections and marketplace
 * feeds, pushing updates into the Zustand store without redesigning any screen.
 */

import type { Unsubscribe } from 'firebase/firestore';
import type {
  AIRecommendation,
  AppNotification,
  Business,
  InventoryItem,
  Order,
  ProductListing,
  Shipment,
  TransporterProfile,
  Warehouse,
} from '../../types';
import type { AgentRunRecord } from '../../types/controlTower';
import type { DisputeDoc, ShipmentDoc } from '../../types/firestore';
import {
  mapAIRecommendationDocToUi,
  mapBusinessDocToUi,
  mapInventoryDocToUi,
  mapNotificationDocToUi,
  mapOrderDocToUi,
  mapProductDocToListing,
  mapShipmentDocToUi,
  mapTransporterDocToUi,
  mapWarehouseDocToUi,
} from './mappers';
import { subscribeToActiveBusinesses } from './businessService';
import { subscribeToMarketplaceProducts } from './productService';
import { subscribeToOrdersForBusiness } from './orderService';
import { subscribeToBusinessInventory } from './inventoryService';
import { subscribeToActiveWarehouses } from './warehouseService';
import { subscribeToActiveTransporters } from './transporterService';
import { subscribeToShipmentsForBusiness } from './shipmentService';
import { subscribeToDisputesForBusiness } from './disputeService';
import { subscribeToUserNotifications } from './notificationService';
import { subscribeToBusinessAIRecommendations } from './aiService';
import { subscribeToBusinessAgentRuns } from './agentRunService';

export interface SyncCallbacks {
  onBusinesses: (items: Business[]) => void;
  onListings: (items: ProductListing[]) => void;
  onOrders: (items: Order[]) => void;
  onInventory: (items: InventoryItem[]) => void;
  onWarehouses: (items: Warehouse[]) => void;
  onTransporters: (items: TransporterProfile[]) => void;
  onShipments: (items: Shipment[]) => void;
  onNotifications: (items: AppNotification[]) => void;
  onAIRecommendations: (items: AIRecommendation[]) => void;
  onAgentRuns?: (items: AgentRunRecord[]) => void;
  onError?: (scope: string, err: Error) => void;
}

export function startRealtimeBusinessSync(
  userId: string,
  businessId: string,
  cb: SyncCallbacks
): () => void {
  let latestShipments: ShipmentDoc[] = [];
  let latestDisputes: DisputeDoc[] = [];

  const emitShipments = () => {
    cb.onShipments(latestShipments.map((s) => mapShipmentDocToUi(s, latestDisputes)));
  };

  const unsubs: Unsubscribe[] = [
    subscribeToActiveBusinesses(
      (docs) => cb.onBusinesses(docs.map(mapBusinessDocToUi)),
      (err) => cb.onError?.('businesses', err)
    ),
    subscribeToMarketplaceProducts(
      (docs) => cb.onListings(docs.map(mapProductDocToListing)),
      (err) => cb.onError?.('products', err)
    ),
    subscribeToOrdersForBusiness(
      businessId,
      (docs) => cb.onOrders(docs.map(mapOrderDocToUi)),
      (err) => cb.onError?.('orders', err)
    ),
    subscribeToBusinessInventory(
      businessId,
      (docs) => cb.onInventory(docs.map(mapInventoryDocToUi)),
      (err) => cb.onError?.('inventory', err)
    ),
    subscribeToActiveWarehouses(
      (docs) => cb.onWarehouses(docs.map(mapWarehouseDocToUi)),
      (err) => cb.onError?.('warehouses', err)
    ),
    subscribeToActiveTransporters(
      (docs) => cb.onTransporters(docs.map(mapTransporterDocToUi)),
      (err) => cb.onError?.('transporters', err)
    ),
    subscribeToShipmentsForBusiness(
      businessId,
      (docs) => {
        latestShipments = docs;
        emitShipments();
      },
      (err) => cb.onError?.('shipments', err)
    ),
    subscribeToDisputesForBusiness(
      businessId,
      (docs) => {
        latestDisputes = docs;
        emitShipments();
      },
      (err) => cb.onError?.('disputes', err)
    ),
    subscribeToUserNotifications(
      userId,
      (docs) => cb.onNotifications(docs.map(mapNotificationDocToUi)),
      (err) => cb.onError?.('notifications', err)
    ),
    subscribeToBusinessAIRecommendations(
      businessId,
      (docs) => cb.onAIRecommendations(docs.map(mapAIRecommendationDocToUi)),
      (err) => cb.onError?.('aiRecommendations', err)
    ),
    ...(cb.onAgentRuns
      ? [
          subscribeToBusinessAgentRuns(
            businessId,
            (runs) => cb.onAgentRuns?.(runs),
            (err) => cb.onError?.('agentRuns', err)
          ),
        ]
      : []),
  ];

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // Safe cleanup
      }
    });
  };
}
