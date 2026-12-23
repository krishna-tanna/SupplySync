import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ORDER_STATUS_META, ROLE_META, SHIPMENT_STATUS_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { StakeholderRole } from '../../types';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { computeAvailableStock, formatINR, formatQty, formatTimeAgo } from '../../utils/format';
import {
  Badge,
  Card,
  PrimaryButton,
  ProgressBar,
  Screen,
  SectionHeader,
  StatCard,
} from '../../components/common/UI';

export function HomeScreen({ navigation }: any) {
  const user = useAppStore((s) => s.currentUser);
  const business = useAppStore((s) => s.getCurrentBusiness());
  const switchActiveRole = useAppStore((s) => s.switchActiveRole);
  const orders = useAppStore((s) => s.orders);
  const shipments = useAppStore((s) => s.shipments);
  const inventory = useAppStore((s) => s.inventory);
  const listings = useAppStore((s) => s.listings);
  const warehouses = useAppStore((s) => s.warehouses);
  const transportRequests = useAppStore((s) => s.transportRequests);
  const notifications = useAppStore((s) => s.notifications);
  const aiRecommendations = useAppStore((s) => s.aiRecommendations);
  const agentRuns = useAppStore((s) => s.agentRuns);
  const disruptions = useAppStore((s) => s.disruptions);
  const latestRun = agentRuns[0] || null;
  const latestPlan = latestRun
    ? latestRun.paretoPlans.find((p) => p.planId === latestRun.selectedPlanId) ||
      latestRun.paretoPlans[0]
    : null;

  const [roleModalOpen, setRoleModalOpen] = useState(false);

  const activeRole: StakeholderRole = user?.activeRole || 'buyer';
  const roleInfo = ROLE_META[activeRole];
  const unreadCount = notifications.filter((n) => !n.read).length;
  const pendingAi = aiRecommendations.filter((r) => r.status === 'pending');

  const myInventory = useMemo(
    () => inventory.filter((i) => i.businessId === business?.id),
    [inventory, business?.id]
  );
  const myListings = useMemo(
    () => listings.filter((l) => l.businessId === business?.id),
    [listings, business?.id]
  );
  const myWarehouses = useMemo(
    () => warehouses.filter((w) => w.businessId === business?.id),
    [warehouses, business?.id]
  );

  const activeOrders = orders.filter(
    (o) => !['completed', 'cancelled', 'rejected'].includes(o.status)
  );
  const lowStockCount = myInventory.filter(
    (i) => computeAvailableStock(i.physicalStock, i.reservedStock) < i.reorderLevel
  ).length;
  const activeShipments = shipments.filter((sh) => !['completed', 'cancelled'].includes(sh.status));
  const pendingReceipts = shipments.filter((sh) => sh.status === 'verification_pending').length;

  const transporters = useAppStore((s) => s.transporters);
  const myFleetCount = useMemo(
    () =>
      transporters
        .filter((t) => t.businessId === business?.id)
        .reduce((sum, t) => sum + t.vehicles.length, 0),
    [transporters, business?.id]
  );

  const roleStats = useMemo(() => {
    switch (activeRole) {
      case 'supplier':
        return [
          { label: 'My Listings', value: myListings.length, icon: 'pricetag-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('MyListings') },
          { label: 'Open Requests', value: orders.filter((o) => o.status === 'request_sent' || o.status === 'pending_supplier_response').length, icon: 'mail-unread-outline' as const, tone: 'warning' as const, onPress: () => navigation.navigate('Orders', { tab: 'incoming' }) },
          { label: 'Accepted Orders', value: orders.filter((o) => ['confirmed', 'preparing_for_dispatch', 'dispatched'].includes(o.status)).length, icon: 'lock-closed-outline' as const, tone: 'success' as const, onPress: () => navigation.navigate('Orders') },
          { label: 'Low Stock SKUs', value: lowStockCount, icon: 'alert-circle-outline' as const, tone: lowStockCount > 0 ? 'error' as const : 'success' as const, onPress: () => navigation.navigate('Inventory') },
        ];
      case 'manufacturer':
        return [
          { label: 'Raw SKUs', value: myInventory.length, icon: 'cube-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('Inventory') },
          { label: 'Incoming Lots', value: shipments.filter((s) => s.status === 'in_transit' || s.status === 'verification_pending').length, icon: 'arrow-down-circle-outline' as const, tone: 'info' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'Stock Risk Alerts', value: lowStockCount, icon: 'warning-outline' as const, tone: 'error' as const, onPress: () => navigation.navigate('AIControlTower') },
          { label: 'Active Orders', value: activeOrders.length, icon: 'document-text-outline' as const, tone: 'success' as const, onPress: () => navigation.navigate('Orders') },
        ];
      case 'transporter':
        return [
          { label: 'Transport Requests', value: shipments.filter((s) => s.transportStatus === 'requested').length + transportRequests.filter((t) => t.status === 'requested').length, icon: 'notifications-outline' as const, tone: 'warning' as const, onPress: () => navigation.navigate('Transporters', { tab: 'requests' }) },
          { label: 'Accepted Jobs', value: shipments.filter((s) => s.transportStatus === 'accepted').length + transportRequests.filter((t) => t.status === 'accepted').length, icon: 'checkmark-circle-outline' as const, tone: 'success' as const, onPress: () => navigation.navigate('Transporters', { tab: 'requests' }) },
          { label: 'Active Trips', value: activeShipments.length, icon: 'navigate-outline' as const, tone: 'info' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'Fleet Vehicles', value: myFleetCount, icon: 'bus-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('Transporters') },
        ];
      case 'warehouse_operator': {
        const capTotal = myWarehouses.reduce((a, w) => a + w.totalCapacityTonnes, 0) || 1;
        const capUsed = myWarehouses.reduce((a, w) => a + w.usedCapacityTonnes, 0);
        return [
          { label: 'Capacity Used', value: `${Math.round((capUsed / capTotal) * 100)}%`, icon: 'pie-chart-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('Warehouses') },
          { label: 'Pending Handovers', value: pendingReceipts, icon: 'clipboard-outline' as const, tone: 'warning' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'Incoming Goods', value: myWarehouses.reduce((a, w) => a + w.incomingCount, 0), icon: 'enter-outline' as const, tone: 'info' as const, onPress: () => navigation.navigate('Warehouses') },
          { label: 'Outgoing Goods', value: myWarehouses.reduce((a, w) => a + w.outgoingCount, 0), icon: 'exit-outline' as const, tone: 'success' as const, onPress: () => navigation.navigate('Warehouses') },
        ];
      }
      case 'wholesaler':
      case 'retailer':
        return [
          { label: 'Available Suppliers', value: new Set(listings.map((l) => l.businessId)).size, icon: 'leaf-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('ExploreTab') },
          { label: 'Purchase Orders', value: activeOrders.length, icon: 'cart-outline' as const, tone: 'info' as const, onPress: () => navigation.navigate('Orders') },
          { label: 'Incoming Loads', value: activeShipments.length, icon: 'cube-outline' as const, tone: 'warning' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'Transporters', value: transporters.length, icon: 'bus-outline' as const, tone: 'success' as const, onPress: () => navigation.navigate('Transporters') },
        ];
      default: // buyer
        return [
          { label: 'Active Orders', value: activeOrders.length, icon: 'document-text-outline' as const, tone: 'brand' as const, onPress: () => navigation.navigate('Orders') },
          { label: 'Pending Receipts', value: pendingReceipts, icon: 'shield-checkmark-outline' as const, tone: pendingReceipts > 0 ? 'warning' as const : 'success' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'Incoming Loads', value: activeShipments.length, icon: 'cube-outline' as const, tone: 'info' as const, onPress: () => navigation.navigate('ShipmentsTab') },
          { label: 'AI Alerts', value: pendingAi.length, icon: 'analytics-outline' as const, tone: 'error' as const, onPress: () => navigation.navigate('AIControlTower') },
        ];
    }
  }, [activeRole, myListings.length, orders, lowStockCount, myInventory, shipments, transportRequests, activeShipments.length, myWarehouses, pendingReceipts, activeOrders.length, pendingAi.length, myFleetCount, listings, transporters.length, navigation]);

  const quickModules = [
    { label: 'Inventory', icon: 'file-tray-stacked-outline', screen: 'Inventory' },
    { label: 'Orders', icon: 'receipt-outline', screen: 'Orders' },
    { label: 'Warehouses', icon: 'business-outline', screen: 'Warehouses' },
    { label: 'Transporters', icon: 'bus-outline', screen: 'Transporters' },
    { label: 'AI Tower', icon: 'analytics-outline', screen: 'AIControlTower' },
    { label: 'My Listings', icon: 'pricetags-outline', screen: 'MyListings' },
  ];

  return (
    <Screen scroll edges={['top']}>
      {/* Top Greeting Bar */}
      <View style={styles.topBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.helloText}>
            Hello, {user?.fullName.split(' ')[0] || 'Partner'}
          </Text>
          <Text style={styles.bizText} numberOfLines={1}>
            {business?.name || 'SupplySync AI Workspace'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => navigation.navigate('Notifications')}
          accessibilityLabel="Open notifications"
        >
          <Ionicons name="notifications-outline" size={22} color={colors.darkGreen} />
          {unreadCount > 0 ? (
            <View style={styles.unreadDot}>
              <Text style={styles.unreadText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Active Role Switcher Pill */}
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={() => setRoleModalOpen(true)}
        style={styles.roleSwitcher}
      >
        <View style={styles.roleLeft}>
          <View style={styles.roleIconCircle}>
            <Ionicons name={roleInfo.icon as any} size={17} color={colors.leafGreen} />
          </View>
          <View>
            <Text style={styles.roleMicro}>ACTIVE STAKEHOLDER VIEW</Text>
            <Text style={styles.roleName}>{roleInfo.label}</Text>
          </View>
        </View>
        <View style={styles.switchTag}>
          <Text style={styles.switchTagText}>Switch</Text>
          <Ionicons name="chevron-down" size={14} color={colors.leafGreen} />
        </View>
      </TouchableOpacity>

      {/* Prominent PS-05 Autonomous Control Tower Hero Card */}
      <View style={[styles.journeyHero, shadows.floating]}>
        <View style={{ flex: 1 }}>
          <Badge label="PS-05 Multi-Agent Control Tower" tone="brand" style={{ marginBottom: spacing.sm }} />
          <Text style={styles.heroTitle}>
            {latestRun && latestPlan
              ? `Fill Rate ${latestPlan.kpis.fillRatePercent}% · -${latestPlan.deltaVsBaseline.delayRecoveredDays}d Delay`
              : 'Autonomous Supply Chain Optimizer'}
          </Text>
          <Text style={styles.heroDesc}>
            {latestRun
              ? `Latest run: ${latestRun.scenarioTitle} (${latestRun.status.replace('_', ' ')}). Inspect Pareto trade-offs & live agent logs.`
              : 'Inject cascading disruptions, watch 5 agents negotiate via OR-Tools MILP, and execute Cost vs. SLA directives.'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
          <PrimaryButton
            title="AI Control Tower"
            icon="analytics-outline"
            size="md"
            onPress={() => navigation.navigate('AIControlTower')}
            style={{ flex: 1, backgroundColor: colors.darkGreen }}
          />
          <PrimaryButton
            title="Journey"
            icon="navigate-circle-outline"
            size="md"
            variant="secondary"
            onPress={() => navigation.navigate('JourneyTab')}
            style={{ width: 112 }}
          />
        </View>
      </View>

      {/* Role KPI Grid */}
      <SectionHeader
        title={`${roleInfo.shortLabel} Overview`}
        actionLabel="See AI Tower"
        onAction={() => navigation.navigate('AIControlTower')}
      />
      <View style={styles.statsGrid}>
        <StatCard {...roleStats[0]} />
        <StatCard {...roleStats[1]} />
      </View>
      <View style={[styles.statsGrid, { marginTop: spacing.md }]}>
        <StatCard {...roleStats[2]} />
        <StatCard {...roleStats[3]} />
      </View>

      {/* Quick Module Shortcuts */}
      <SectionHeader title="Quick Access" />
      <View style={styles.modulesGrid}>
        {quickModules.map((mod) => (
          <TouchableOpacity
            key={mod.label}
            activeOpacity={0.8}
            onPress={() => navigation.navigate(mod.screen)}
            style={[styles.moduleTile, shadows.card]}
          >
            <View style={styles.moduleIcon}>
              <Ionicons name={mod.icon as any} size={20} color={colors.leafGreen} />
            </View>
            <Text style={styles.moduleLabel} numberOfLines={1}>
              {mod.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* AI Control Tower Spotlight */}
      {pendingAi.length > 0 && (
        <>
          <SectionHeader
            title="AI Control Tower Alerts (Simulated)"
            actionLabel="View All"
            onAction={() => navigation.navigate('AIControlTower')}
          />
          <Card
            style={styles.aiCard}
            onPress={() => navigation.navigate('AIRecommendationDetail', { id: pendingAi[0].id })}
          >
            <View style={styles.aiHeader}>
              <Badge
                label={`${disruptions.filter((d) => d.status === 'active').length} Active Risks`}
                tone="warning"
                icon="alert-circle-outline"
              />
              <Text style={styles.aiConf}>{pendingAi[0].confidencePercent}% est. confidence</Text>
            </View>
            <Text style={styles.aiTitle}>{pendingAi[0].title}</Text>
            <Text style={styles.aiBody}>{pendingAi[0].detectedIssue}</Text>
            <View style={styles.aiFoot}>
              <Text style={styles.aiBenefit} numberOfLines={1}>
                {pendingAi[0].slaImpact}
              </Text>
              <Ionicons name="arrow-forward" size={16} color={colors.leafGreen} />
            </View>
          </Card>
        </>
      )}

      {/* Active Shipments Snapshot */}
      <SectionHeader
        title="Active Shipments"
        actionLabel="Track All"
        onAction={() => navigation.navigate('ShipmentsTab')}
      />
      {activeShipments.length === 0 ? (
        <Card style={{ marginBottom: spacing.sm }}>
          <Text style={styles.shpRoute}>No active shipments yet.</Text>
        </Card>
      ) : (
        activeShipments.slice(0, 2).map((sh) => {
          const meta = SHIPMENT_STATUS_META[sh.status];
          return (
            <Card
              key={sh.id}
              style={{ marginBottom: spacing.sm }}
              onPress={() => navigation.navigate('ShipmentDetail', { shipmentId: sh.id })}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.shpCode}>{sh.shipmentCode}</Text>
                <Badge label={meta.label} tone={meta.tone} />
              </View>
              <Text style={styles.shpProd}>
                {sh.productName} · {formatQty(sh.quantity, sh.unit)}
              </Text>
              <Text style={styles.shpRoute}>
                {sh.sourceCity} → {sh.destinationCity} · {sh.currentLocation}
              </Text>
              <View style={{ marginTop: spacing.sm }}>
                <ProgressBar
                  percent={sh.progressPercent}
                  color={sh.status === 'delayed' ? colors.warning : colors.leafGreen}
                />
              </View>
            </Card>
          );
        })
      )}

      {/* Recent Orders */}
      <SectionHeader
        title="Recent Orders"
        actionLabel="Manage Orders"
        onAction={() => navigation.navigate('Orders')}
      />
      {orders.length === 0 ? (
        <Card style={{ marginBottom: spacing.sm }}>
          <Text style={styles.shpRoute}>No orders yet. Your orders will appear here.</Text>
        </Card>
      ) : (
        orders.slice(0, 3).map((ord) => {
          const meta = ORDER_STATUS_META[ord.status];
          return (
            <Card
              key={ord.id}
              style={{ marginBottom: spacing.sm }}
              onPress={() => navigation.navigate('OrderDetail', { orderId: ord.id })}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.shpCode}>{ord.orderNumber}</Text>
                <Badge
                  label={meta.label}
                  tone={meta.tone}
                  icon={ord.isLocked ? 'lock-closed' : undefined}
                />
              </View>
              <Text style={styles.shpProd}>{ord.item.productName}</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.shpRoute}>
                  {formatQty(ord.item.quantity, ord.item.unit)} · {formatINR(ord.item.unitPrice)}/{ord.item.unit}
                </Text>
                <Text style={styles.timeText}>{formatTimeAgo(ord.updatedAt)}</Text>
              </View>
            </Card>
          );
        })
      )}

      {/* Role Switcher Modal */}
      <Modal
        visible={roleModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRoleModalOpen(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setRoleModalOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Switch Stakeholder Role</Text>
            <Text style={styles.modalSub}>
              Switch dashboards across the roles assigned to {business?.name}.
            </Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {(user?.roles || []).map((role) => {
                const meta = ROLE_META[role];
                const selected = role === activeRole;
                return (
                  <TouchableOpacity
                    key={role}
                    onPress={() => {
                      switchActiveRole(role);
                      setRoleModalOpen(false);
                    }}
                    style={[styles.roleOption, selected && styles.roleOptionActive]}
                  >
                    <View style={styles.roleIconCircle}>
                      <Ionicons name={meta.icon as any} size={18} color={colors.leafGreen} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.roleOptionTitle}>{meta.label}</Text>
                      <Text style={styles.roleOptionSub}>{meta.description}</Text>
                    </View>
                    {selected ? (
                      <Ionicons name="checkmark-circle" size={22} color={colors.leafGreen} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <PrimaryButton
              title="Close"
              variant="secondary"
              onPress={() => setRoleModalOpen(false)}
              style={{ marginTop: spacing.md }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  helloText: {
    ...typography.h1,
  },
  bizText: {
    ...typography.caption,
    marginTop: 2,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  unreadText: {
    color: colors.white,
    fontSize: 9.5,
    fontWeight: '700',
  },
  roleSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.sage,
    marginBottom: spacing.md,
  },
  roleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  roleIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleMicro: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  roleName: {
    ...typography.bodySemiBold,
    color: colors.darkGreen,
  },
  switchTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.lightSage,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  switchTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.leafGreen,
  },
  journeyHero: {
    backgroundColor: colors.leafGreen,
    borderRadius: radius.xl,
    padding: spacing.xl,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.white,
    marginBottom: 4,
  },
  heroDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: '#E7EDE1',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  modulesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  moduleTile: {
    width: '31.5%',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  moduleIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  moduleLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.darkGreen,
  },
  aiCard: {
    borderColor: colors.warningBorder,
    backgroundColor: '#FFFDF7',
  },
  aiHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  aiConf: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  aiTitle: {
    ...typography.h3,
    fontSize: 15.5,
    marginBottom: 4,
  },
  aiBody: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  aiFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  aiBenefit: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.leafGreen,
    flex: 1,
    marginRight: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  shpCode: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.leafGreen,
  },
  shpProd: {
    ...typography.bodySemiBold,
    fontSize: 14.5,
  },
  shpRoute: {
    ...typography.caption,
    marginTop: 2,
  },
  timeText: {
    fontSize: 11,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
  },
  modalTitle: {
    ...typography.h2,
    marginBottom: 4,
  },
  modalSub: {
    ...typography.caption,
    marginBottom: spacing.md,
  },
  roleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    backgroundColor: colors.ivory,
  },
  roleOptionActive: {
    backgroundColor: colors.lightSage,
    borderColor: colors.leafGreen,
  },
  roleOptionTitle: {
    ...typography.bodySemiBold,
  },
  roleOptionSub: {
    ...typography.caption,
    fontSize: 11.5,
  },
});
