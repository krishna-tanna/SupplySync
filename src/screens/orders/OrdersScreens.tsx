import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ORDER_STATUS_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { colors, radius, spacing, typography } from '../../theme';
import { formatINR, formatQty, formatShortDate } from '../../utils/format';
import { HelpIcon } from '../../components/app-guide/ContextualHelp';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  ConfirmModal,
  DemoBanner,
  EmptyState,
  InputField,
  KeyValueRow,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

type OrderTab = 'all' | 'incoming' | 'outgoing' | 'quotes' | 'history';

export function OrdersListScreen({ navigation, route }: any) {
  const orders = useAppStore((s) => s.orders);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const [tab, setTab] = useState<OrderTab>(route?.params?.tab || 'all');

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (tab === 'incoming') return o.supplierBusinessId === currentBiz?.id;
      if (tab === 'outgoing') return o.buyerBusinessId === currentBiz?.id;
      if (tab === 'quotes') return o.status === 'quotation_received' || o.quotations.length > 0;
      if (tab === 'history') return ['completed', 'cancelled', 'rejected', 'delivered'].includes(o.status);
      return true;
    });
  }, [orders, tab, currentBiz?.id]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Order Management"
          subtitle="Quotations, locked confirmations & amendments"
          onBack={() => navigation.goBack()}
          right={
            <PrimaryButton
              title="+ New"
              size="sm"
              onPress={() => navigation.navigate('JourneyTab')}
            />
          }
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={{ flexGrow: 0 }}
        >
          {(
            [
              { k: 'all', l: 'All Orders' },
              { k: 'incoming', l: 'Incoming' },
              { k: 'outgoing', l: 'Outgoing' },
              { k: 'quotes', l: 'Quotations' },
              { k: 'history', l: 'History' },
            ] as { k: OrderTab; l: string }[]
          ).map((t) => (
            <Chip key={t.k} label={t.l} selected={tab === t.k} onPress={() => setTab(t.k)} />
          ))}
        </ScrollView>

        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.sm, paddingTop: spacing.xs }}>
          {filtered.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No orders in this view"
              message="Start a Purchase, Sales, or Transfer journey to create an order."
              actionTitle="Start Journey"
              onAction={() => navigation.navigate('JourneyTab')}
            />
          ) : (
            filtered.map((ord) => {
              const meta = ORDER_STATUS_META[ord.status];
              return (
                <Card
                  key={ord.id}
                  onPress={() => navigation.navigate('OrderDetail', { orderId: ord.id })}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.ordCode}>{ord.orderNumber}</Text>
                    <Badge
                      label={meta.label}
                      tone={meta.tone}
                      icon={ord.isLocked ? 'lock-closed' : undefined}
                    />
                  </View>
                  <Text style={styles.ordTitle}>{ord.item.productName}</Text>
                  <Text style={styles.ordSub}>
                    {ord.buyerBusinessName} ← {ord.supplierBusinessName}
                  </Text>
                  <View style={[styles.rowBetween, { marginTop: spacing.sm }]}>
                    <Text style={styles.ordPrice}>
                      {formatQty(ord.item.quantity, ord.item.unit)} · {formatINR(ord.item.unitPrice)}/{ord.item.unit}
                    </Text>
                    <Text style={styles.ordTotal}>{formatINR(ord.item.totalPrice)}</Text>
                  </View>
                  {ord.amendments.some((a) => a.status === 'pending') ? (
                    <Badge
                      label="Amendment Pending Approval"
                      tone="warning"
                      icon="git-branch-outline"
                      style={{ marginTop: spacing.sm }}
                    />
                  ) : null}
                </Card>
              );
            })
          )}
        </Screen>
      </Screen>
    </View>
  );
}

export function OrderDetailScreen({ navigation, route }: any) {
  const orderId = route?.params?.orderId;
  const order = useAppStore((s) => s.orders.find((o) => o.id === orderId));
  const listings = useAppStore((s) => s.listings);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const fetchOrderById = useAppStore((s) => s.fetchOrderById);
  const acceptOrderSide = useAppStore((s) => s.acceptOrderSide);
  const sendQuotation = useAppStore((s) => s.sendQuotation);
  const updateDraftOrder = useAppStore((s) => s.updateDraftOrder);
  const updateOrderStatus = useAppStore((s) => s.updateOrderStatus);
  const requestOrderAmendment = useAppStore((s) => s.requestOrderAmendment);
  const respondToAmendment = useAppStore((s) => s.respondToAmendment);
  const createShipmentForOrder = useAppStore((s) => s.createShipmentForOrder);

  const [fetchedOrderId, setFetchedOrderId] = useState<string | null>(null);
  const loadingOrder = Boolean(!order && orderId && fetchedOrderId !== orderId);
  const [actionLoading, setActionLoading] = useState(false);

  const [quoteModal, setQuoteModal] = useState(false);
  const [qPrice, setQPrice] = useState(order ? String(order.item.unitPrice) : '');
  const [qQty, setQQty] = useState(order ? String(order.item.quantity) : '');
  const [qTransport, setQTransport] = useState('1200');
  const [qNotes, setQNotes] = useState('');

  const [amendModal, setAmendModal] = useState(false);
  const [aQty, setAQty] = useState(order ? String(order.item.quantity) : '');
  const [aPrice, setAPrice] = useState(order ? String(order.item.unitPrice) : '');
  const [aDate, setADate] = useState(order?.requiredDeliveryDate || '2026-12-28');
  const [aReason, setAReason] = useState('');

  const [cancelConfirm, setCancelConfirm] = useState(false);

  useEffect(() => {
    let active = true;
    if (!order && orderId && fetchedOrderId !== orderId) {
      fetchOrderById(orderId).finally(() => {
        if (active) setFetchedOrderId(orderId);
      });
    }
    return () => {
      active = false;
    };
  }, [order, orderId, fetchedOrderId, fetchOrderById]);

  if (!order) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Order Details" onBack={() => navigation.goBack()} />
        {loadingOrder ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
            <ActivityIndicator size="large" color={colors.leafGreen} />
            <Text style={styles.ordSub}>Loading order from Firebase...</Text>
          </View>
        ) : (
          <EmptyState icon="receipt-outline" title="Order not found" message="Unable to locate this order record." />
        )}
      </Screen>
    );
  }

  const meta = ORDER_STATUS_META[order.status];
  const currentListing = order.item.listingId
    ? listings.find((l) => l.id === order.item.listingId)
    : undefined;
  const priceDiffers =
    order.isLocked &&
    currentListing &&
    currentListing.pricePerUnit !== (order.confirmedSnapshot?.unitPrice ?? order.item.unitPrice);

  const handleConfirm = async (side: 'buyer' | 'supplier') => {
    setActionLoading(true);
    const res = await acceptOrderSide(order.id, side);
    setActionLoading(false);
    if (!res.ok) {
      Alert.alert('Cannot Confirm', res.error || 'Inventory check failed.');
      return;
    }
    Alert.alert(
      res.locked ? 'Order Locked & Stock Reserved' : 'Approval Recorded',
      res.locked
        ? 'Both parties confirmed. Commercial terms and unit price are now immutable, and inventory has been reserved.'
        : 'Awaiting the other party to confirm and lock this order.'
    );
  };

  const handleCreateShipment = async () => {
    setActionLoading(true);
    const res = await createShipmentForOrder(order.id);
    setActionLoading(false);
    if (!res.ok || !res.shipment) {
      Alert.alert('Could Not Create Shipment', res.error || 'Failed to prepare shipment.');
      return;
    }
    navigation.navigate('ShipmentDetail', { shipmentId: res.shipment.id });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title={order.orderNumber}
          subtitle={`${order.journeyType.toUpperCase()} ORDER`}
          onBack={() => navigation.goBack()}
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
          {/* Status + Lock Banner */}
          <Card>
            <View style={styles.rowBetween}>
              <Badge label={meta.label} tone={meta.tone} icon={order.isLocked ? 'lock-closed' : undefined} />
              <HelpIcon topic="orderConfirmation" />
            </View>
            <Text style={styles.bigTitle}>{order.item.productName}</Text>
            <Text style={styles.ordSub}>
              Buyer: {order.buyerBusinessName}{'\n'}Supplier: {order.supplierBusinessName}
            </Text>

            {order.isLocked ? (
              <View style={styles.lockBox}>
                <Ionicons name="lock-closed" size={16} color={colors.success} />
                <Text style={styles.lockBoxText}>
                  Confirmed & Locked on {formatShortDate(order.confirmedSnapshot?.confirmedAt || order.updatedAt)}. Quantity, unit price, and terms cannot be directly edited.
                </Text>
              </View>
            ) : null}

            {priceDiffers && currentListing ? (
              <View style={styles.snapshotBox}>
                <Ionicons name="shield-checkmark-outline" size={16} color={colors.info} />
                <Text style={styles.snapshotText}>
                  Price Snapshot Active: This confirmed order stays locked at{' '}
                  {formatINR(order.confirmedSnapshot?.unitPrice ?? order.item.unitPrice)}/{order.item.unit} even though the live listing is now{' '}
                  {formatINR(currentListing.pricePerUnit)}/{currentListing.unit}.
                </Text>
              </View>
            ) : null}
          </Card>

          {/* Commercial Terms */}
          <Card>
            <Text style={styles.secHeading}>
              {order.isLocked ? 'Frozen Confirmed Snapshot' : 'Current Order Terms'}
            </Text>
            <KeyValueRow label="Quantity" value={formatQty(order.confirmedSnapshot?.quantity ?? order.item.quantity, order.item.unit)} />
            <KeyValueRow label="Unit Price" value={`${formatINR(order.confirmedSnapshot?.unitPrice ?? order.item.unitPrice)} / ${order.item.unit}`} />
            <KeyValueRow label="Total Value" value={formatINR(order.confirmedSnapshot?.totalPrice ?? order.item.totalPrice)} />
            <KeyValueRow label="Dispatch Lead Time" value={`${order.item.dispatchTimeDays} days`} />
            <KeyValueRow label="Delivery Location" value={order.deliveryLocation} />
            <KeyValueRow label="Required By" value={order.requiredDeliveryDate} />
            <KeyValueRow label="Payment Terms" value={order.paymentTerms} />
            <KeyValueRow
              label="Buyer Confirmed"
              value={order.buyerConfirmed ? 'Yes ✓' : 'Pending'}
            />
            <KeyValueRow
              label="Supplier Confirmed"
              value={order.supplierConfirmed ? 'Yes ✓' : 'Pending'}
            />
          </Card>

          {/* Actions */}
          <Card>
            <Text style={styles.secHeading}>Workflow Actions</Text>
            {!order.isLocked ? (
              <View style={{ gap: spacing.sm }}>
                <PrimaryButton
                  title={order.buyerConfirmed ? 'Simulate Supplier Confirm & Lock' : 'Confirm Order (Buyer)'}
                  icon="checkmark-circle-outline"
                  loading={actionLoading}
                  disabled={actionLoading}
                  onPress={() => handleConfirm(order.buyerConfirmed ? 'supplier' : 'buyer')}
                />
                <PrimaryButton
                  title="Send / Revise Quotation"
                  icon="pricetag-outline"
                  variant="outline"
                  onPress={() => {
                    setQPrice(String(order.item.unitPrice));
                    setQQty(String(order.item.quantity));
                    setQuoteModal(true);
                  }}
                />
                <PrimaryButton
                  title="Quick Adjust Qty (+10)"
                  icon="create-outline"
                  variant="secondary"
                  onPress={() => {
                    const res = updateDraftOrder(order.id, { quantity: order.item.quantity + 10 });
                    if (!res.ok) Alert.alert('Locked', res.error);
                  }}
                />
              </View>
            ) : (
              <View style={{ gap: spacing.sm }}>
                {order.shipmentId ? (
                  <PrimaryButton
                    title="Open Shipment Tracking & Verification"
                    icon="navigate-outline"
                    onPress={() => navigation.navigate('ShipmentDetail', { shipmentId: order.shipmentId })}
                  />
                ) : (
                  <PrimaryButton
                    title="Prepare Shipment & Dispatch Bill"
                    icon="cube-outline"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onPress={handleCreateShipment}
                  />
                )}
                <PrimaryButton
                  title="Request Order Amendment (New Version)"
                  icon="git-branch-outline"
                  variant="outline"
                  onPress={() => {
                    setAQty(String(order.item.quantity));
                    setAPrice(String(order.item.unitPrice));
                    setADate(order.requiredDeliveryDate || '2026-12-28');
                    setAmendModal(true);
                  }}
                />
                {['confirmed', 'preparing_for_dispatch'].includes(order.status) ? (
                  <PrimaryButton
                    title="Cancel Order (Release Stock)"
                    icon="close-circle-outline"
                    variant="secondary"
                    onPress={() => setCancelConfirm(true)}
                  />
                ) : null}
              </View>
            )}
          </Card>

          {/* Quotations */}
          {order.quotations.length > 0 && (
            <Card>
              <Text style={styles.secHeading}>Quotations ({order.quotations.length})</Text>
              {order.quotations.map((q) => (
                <View key={q.id} style={styles.subCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.ordCode}>{q.fromBusinessName}</Text>
                    <Badge
                      label={q.status}
                      tone={q.status === 'accepted' ? 'success' : q.status === 'pending' ? 'info' : 'neutral'}
                    />
                  </View>
                  <Text style={styles.ordSub}>
                    {formatQty(q.quantity, q.unit)} × {formatINR(q.unitPrice)} + Freight {formatINR(q.transportCharge)} = {formatINR(q.totalAmount)}
                  </Text>
                  {q.notes ? <Text style={styles.noteText}>{q.notes}</Text> : null}
                </View>
              ))}
            </Card>
          )}

          {/* Amendments */}
          {order.amendments.length > 0 && (
            <Card>
              <Text style={styles.secHeading}>Amendment Requests (Audit Versions)</Text>
              {order.amendments.map((a) => (
                <View key={a.id} style={styles.subCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.ordCode}>Version {a.version}</Text>
                    <Badge
                      label={a.status}
                      tone={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'error' : 'warning'}
                    />
                  </View>
                  <Text style={styles.ordSub}>
                    Qty: {a.previousQuantity} → {a.proposedQuantity} {order.item.unit} | Price: {formatINR(a.previousUnitPrice)} → {formatINR(a.proposedUnitPrice)}
                  </Text>
                  <Text style={styles.noteText}>Reason: {a.reason}</Text>
                  {a.status === 'pending' ? (
                    <View style={[styles.row2, { marginTop: spacing.sm }]}>
                      <PrimaryButton
                        title="Reject"
                        size="sm"
                        variant="secondary"
                        onPress={() => respondToAmendment(order.id, a.id, false)}
                        style={{ flex: 1 }}
                      />
                      <PrimaryButton
                        title="Approve Both"
                        size="sm"
                        onPress={() => respondToAmendment(order.id, a.id, true)}
                        style={{ flex: 1 }}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          )}
        </Screen>
      </Screen>

      {/* Quote Modal */}
      <Modal visible={quoteModal} transparent animationType="slide" onRequestClose={() => setQuoteModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setQuoteModal(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.bigTitle}>Send Quotation</Text>
            <InputField label="Quantity" keyboardType="numeric" value={qQty} onChangeText={setQQty} />
            <InputField label="Unit Price (₹)" keyboardType="numeric" value={qPrice} onChangeText={setQPrice} />
            <InputField label="Transport Charge (₹)" keyboardType="numeric" value={qTransport} onChangeText={setQTransport} />
            <InputField label="Notes" value={qNotes} onChangeText={setQNotes} placeholder="Discount or delivery terms..." />
            <View style={styles.row2}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setQuoteModal(false)} style={{ flex: 1 }} />
              <PrimaryButton
                title="Send Quote"
                onPress={() => {
                  const qty = Number(qQty) || order.item.quantity;
                  const price = Number(qPrice) || order.item.unitPrice;
                  const tr = Number(qTransport) || 0;
                  sendQuotation(order.id, {
                    fromBusinessId: currentBiz?.id || order.supplierBusinessId,
                    fromBusinessName: currentBiz?.name || order.supplierBusinessName,
                    quantity: qty,
                    unit: order.item.unit,
                    unitPrice: price,
                    transportCharge: tr,
                    totalAmount: qty * price + tr,
                    dispatchTimeDays: order.item.dispatchTimeDays,
                    validUntil: '2026-12-30',
                    paymentTerms: order.paymentTerms,
                    notes: qNotes || 'Revised commercial quotation.',
                  });
                  setQuoteModal(false);
                }}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Amendment Modal */}
      <Modal visible={amendModal} transparent animationType="slide" onRequestClose={() => setAmendModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setAmendModal(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.bigTitle}>Request Amendment</Text>
            <DemoBanner
              text="Original confirmed order terms remain preserved. Amendments are recorded as a separate version requiring both approvals."
              style={{ marginVertical: spacing.sm }}
            />
            <InputField label="Proposed Quantity" keyboardType="numeric" value={aQty} onChangeText={setAQty} />
            <InputField label="Proposed Unit Price (₹)" keyboardType="numeric" value={aPrice} onChangeText={setAPrice} />
            <InputField label="Proposed Delivery Date" value={aDate} onChangeText={setADate} />
            <InputField label="Reason for Amendment" required value={aReason} onChangeText={setAReason} placeholder="Explain requested change..." />
            <View style={styles.row2}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setAmendModal(false)} style={{ flex: 1 }} />
              <PrimaryButton
                title="Submit Request"
                onPress={() => {
                  if (!aReason.trim()) return;
                  requestOrderAmendment(order.id, {
                    reason: aReason.trim(),
                    proposedQuantity: Number(aQty) || order.item.quantity,
                    proposedUnitPrice: Number(aPrice) || order.item.unitPrice,
                    proposedDeliveryDate: aDate,
                  });
                  setAmendModal(false);
                  setAReason('');
                }}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <ConfirmModal
        visible={cancelConfirm}
        title="Cancel Confirmed Order?"
        message="Cancelling before dispatch will release the reserved stock back into available marketplace inventory."
        confirmLabel="Cancel Order"
        destructive
        onCancel={() => setCancelConfirm(false)}
        onConfirm={() => {
          updateOrderStatus(order.id, 'cancelled');
          setCancelConfirm(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabsRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  ordCode: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.leafGreen,
  },
  ordTitle: {
    ...typography.h3,
    fontSize: 15.5,
    marginTop: 6,
  },
  bigTitle: {
    ...typography.h2,
    marginTop: spacing.sm,
  },
  ordSub: {
    ...typography.caption,
    marginTop: 4,
    lineHeight: 18,
  },
  ordPrice: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  ordTotal: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  secHeading: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: spacing.sm,
  },
  lockBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  lockBoxText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.darkGreen,
    lineHeight: 18,
  },
  snapshotBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.infoBg,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  snapshotText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.darkGreen,
    lineHeight: 18,
  },
  subCard: {
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noteText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
    fontStyle: 'italic',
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
});
