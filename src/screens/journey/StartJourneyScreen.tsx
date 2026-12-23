import React, { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MEASUREMENT_UNITS } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { JourneyType, MeasurementUnit, ProductListing } from '../../types';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { formatINR, formatQty, todayIsoDate } from '../../utils/format';
import { validatePositiveNumber } from '../../utils/validation';
import {
  Badge,
  Card,
  Chip,
  DemoBanner,
  InputField,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

export function StartJourneyScreen({ navigation }: any) {
  const listings = useAppStore((s) => s.listings);
  const businesses = useAppStore((s) => s.businesses);
  const warehouses = useAppStore((s) => s.warehouses);
  const transporters = useAppStore((s) => s.transporters);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const createOrder = useAppStore((s) => s.createOrder);
  const createShipmentForOrder = useAppStore((s) => s.createShipmentForOrder);

  const [journeyType, setJourneyType] = useState<JourneyType | null>(null);

  // Purchase state
  const [pStep, setPStep] = useState<1 | 2 | 3>(1);
  const [pProduct, setPProduct] = useState('');
  const [pQty, setPQty] = useState('10');
  const [pUnit, setPUnit] = useState<MeasurementUnit>('bags');
  const [pBudget, setPBudget] = useState('');
  const [pDate, setPDate] = useState('2026-12-28');
  const [pLocation, setPLocation] = useState(
    currentBiz ? `${currentBiz.address}, ${currentBiz.city}` : 'Indira Circle, Rajkot'
  );
  const [pNotes, setPNotes] = useState('');
  const [selectedListing, setSelectedListing] = useState<ProductListing | null>(null);

  // Sales state
  const [sListingId, setSListingId] = useState<string>(listings[0]?.id || '');
  const [sBuyerId, setSBuyerId] = useState<string>(
    businesses.find((b) => b.id !== currentBiz?.id)?.id || businesses[0]?.id || ''
  );
  const [sQty, setSQty] = useState('100');
  const [sPrice, setSPrice] = useState('190');
  const [sDispatchDays, setSDispatchDays] = useState('2');
  const [sNotes, setSNotes] = useState('');

  // Transfer state
  const [tSourceWhId, setTSourceWhId] = useState<string>(warehouses[0]?.id || '');
  const [tDestWhId, setTDestWhId] = useState<string>(warehouses[1]?.id || warehouses[0]?.id || '');
  const [tProduct, setTProduct] = useState(listings[0]?.name || '');
  const [tQty, setTQty] = useState('10');
  const [tUnit, setTUnit] = useState<MeasurementUnit>(listings[0]?.unit || 'bags');
  const [tTransporterName, setTTransporterName] = useState(
    transporters[0]?.businessName || 'xyz Transport Services'
  );
  const [tDate, setTDate] = useState('2026-12-25');

  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const matchingSuppliers = useMemo(() => {
    const q = pProduct.trim().toLowerCase();
    return listings.filter((l) => {
      if (l.businessId === currentBiz?.id) return false;
      if (!q) return true;
      return `${l.name} ${l.category} ${l.businessName} ${l.description}`.toLowerCase().includes(q);
    });
  }, [listings, pProduct, currentBiz?.id]);

  const myListings = listings.filter((l) => l.businessId === currentBiz?.id);
  const saleCatalog = myListings.length > 0 ? myListings : listings;
  const buyerOptions = businesses.filter((b) => b.id !== currentBiz?.id);

  const resetAll = () => {
    setJourneyType(null);
    setPStep(1);
    setSelectedListing(null);
    setErr(null);
  };

  const handleSubmitPurchase = async () => {
    if (!selectedListing || !currentBiz) {
      setErr('Select a matching supplier listing to continue.');
      return;
    }
    const qty = Number(pQty);
    if (qty > selectedListing.availableQuantity) {
      setErr(`Requested qty (${qty}) exceeds available stock (${selectedListing.availableQuantity} ${selectedListing.unit}).`);
      return;
    }
    setErr(null);
    setSubmitting(true);
    const res = await createOrder({
      journeyType: 'purchase',
      buyerBusinessId: currentBiz.id,
      buyerBusinessName: currentBiz.name,
      supplierBusinessId: selectedListing.businessId,
      supplierBusinessName: selectedListing.businessName,
      productName: selectedListing.name,
      sku: selectedListing.sku,
      listingId: selectedListing.id,
      quantity: qty,
      unit: selectedListing.unit,
      unitPrice: selectedListing.pricePerUnit,
      dispatchTimeDays: selectedListing.dispatchTimeDays,
      deliveryLocation: pLocation,
      requiredDeliveryDate: pDate,
      expectedBudget: Number(pBudget) || undefined,
      paymentTerms: 'Net 15 Days after Verified Receipt',
      remarks: pNotes || `Created via Purchase Journey.`,
    });
    setSubmitting(false);
    if (!res.ok || !res.order) {
      setErr(res.error || 'Failed to place purchase request.');
      return;
    }
    resetAll();
    navigation.navigate('OrderDetail', { orderId: res.order.id });
  };

  const handleSubmitSales = async () => {
    const qtyErr = validatePositiveNumber(sQty, 'Quantity');
    const priceErr = validatePositiveNumber(sPrice, 'Proposed price');
    if (qtyErr || priceErr) {
      setErr(qtyErr || priceErr);
      return;
    }
    const prod = saleCatalog.find((l) => l.id === sListingId) || saleCatalog[0];
    const buyer = buyerOptions.find((b) => b.id === sBuyerId) || buyerOptions[0];
    if (!prod || !buyer || !currentBiz) {
      setErr('Select a product and buyer business to continue.');
      return;
    }

    setErr(null);
    setSubmitting(true);
    const res = await createOrder({
      journeyType: 'sales',
      buyerBusinessId: buyer.id,
      buyerBusinessName: buyer.name,
      supplierBusinessId: currentBiz.id,
      supplierBusinessName: currentBiz.name,
      productName: prod.name,
      sku: prod.sku,
      listingId: prod.id,
      quantity: Number(sQty),
      unit: prod.unit,
      unitPrice: Number(sPrice),
      dispatchTimeDays: Math.max(1, parseInt(sDispatchDays, 10) || 2),
      deliveryLocation: `${buyer.city}, ${buyer.state}`,
      requiredDeliveryDate: todayIsoDate(),
      paymentTerms: '50% Advance, 50% on Delivery',
      remarks: sNotes || 'Quotation proposal sent via Sales Journey.',
    });
    setSubmitting(false);
    if (!res.ok || !res.order) {
      setErr(res.error || 'Failed to send sales quotation.');
      return;
    }
    resetAll();
    navigation.navigate('OrderDetail', { orderId: res.order.id });
  };

  const handleSubmitTransfer = async () => {
    const qtyErr = validatePositiveNumber(tQty, 'Transfer quantity');
    if (qtyErr) {
      setErr(qtyErr);
      return;
    }
    if (tSourceWhId === tDestWhId) {
      setErr('Source and destination warehouses must be different.');
      return;
    }
    const src = warehouses.find((w) => w.id === tSourceWhId);
    const dst = warehouses.find((w) => w.id === tDestWhId);
    if (!src || !dst || !currentBiz) {
      setErr('Select source and destination warehouses.');
      return;
    }

    setErr(null);
    setSubmitting(true);
    const res = await createOrder({
      journeyType: 'transfer',
      buyerBusinessId: currentBiz.id,
      buyerBusinessName: dst.name,
      supplierBusinessId: currentBiz.id,
      supplierBusinessName: src.name,
      sourceWarehouseId: src.id,
      destinationWarehouseId: dst.id,
      transporterName: tTransporterName,
      productName: tProduct.trim() || 'Bulk Stock Transfer',
      quantity: Number(tQty),
      unit: tUnit,
      unitPrice: 0,
      dispatchTimeDays: 1,
      deliveryLocation: `${dst.name}, ${dst.city}`,
      requiredDeliveryDate: tDate,
      paymentTerms: 'Internal Warehouse Transfer',
      remarks: `Transfer from ${src.name} to ${dst.name} via ${tTransporterName}.`,
    });
    if (!res.ok || !res.order) {
      setSubmitting(false);
      setErr(res.error || 'Failed to create warehouse transfer.');
      return;
    }
    const shpRes = await createShipmentForOrder(res.order.id, tTransporterName);
    setSubmitting(false);
    resetAll();
    Alert.alert(
      'Transfer Scheduled',
      `Internal transfer ${res.order.orderNumber} created${
        shpRes.shipment ? ` with shipment ${shpRes.shipment.shipmentCode}` : ''
      }. Ready for dispatch & receiving verification.`
    );
    navigation.navigate('OrderDetail', { orderId: res.order.id });
  };

  return (
    <Screen edges={['top']}>
      <View style={styles.topHeader}>
        {journeyType ? (
          <TouchableOpacity onPress={resetAll} style={styles.backCircle}>
            <Ionicons name="chevron-back" size={20} color={colors.darkGreen} />
          </TouchableOpacity>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {journeyType === 'purchase'
              ? 'Purchase Journey'
              : journeyType === 'sales'
              ? 'Sales Journey'
              : journeyType === 'transfer'
              ? 'Goods Transfer Journey'
              : 'Start Journey'}
          </Text>
          <Text style={styles.sub}>
            {journeyType
              ? 'Guided end-to-end transaction & verification workflow'
              : 'Choose the supply chain flow you want to launch'}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {err ? (
            <DemoBanner text={err} tone="warning" style={{ marginBottom: spacing.md }} />
          ) : null}

          {!journeyType && (
            <View style={{ gap: spacing.md }}>
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.journeyCard, shadows.card]}
                onPress={() => { setJourneyType('purchase'); setPStep(1); setErr(null); }}
              >
                <View style={[styles.jIcon, { backgroundColor: colors.lightSage }]}>
                  <Ionicons name="cart-outline" size={26} color={colors.leafGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Badge label="10-Step Flow" tone="brand" style={{ marginBottom: 6 }} />
                  <Text style={styles.jTitle}>Purchase Journey</Text>
                  <Text style={styles.jDesc}>
                    Enter requirements → match suppliers in marketplace → compare MOQ/dispatch → send request & lock order.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.journeyCard, shadows.card]}
                onPress={() => { setJourneyType('sales'); setErr(null); }}
              >
                <View style={[styles.jIcon, { backgroundColor: colors.infoBg }]}>
                  <Ionicons name="trending-up-outline" size={26} color={colors.info} />
                </View>
                <View style={{ flex: 1 }}>
                  <Badge label="Quotation Flow" tone="info" style={{ marginBottom: 6 }} />
                  <Text style={styles.jTitle}>Sales Journey</Text>
                  <Text style={styles.jDesc}>
                    Select your product → pick buyer → propose quantity, price & dispatch → send quotation for acceptance.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.journeyCard, shadows.card]}
                onPress={() => { setJourneyType('transfer'); setErr(null); }}
              >
                <View style={[styles.jIcon, { backgroundColor: colors.warningBg }]}>
                  <Ionicons name="swap-horizontal-outline" size={26} color={colors.warning} />
                </View>
                <View style={{ flex: 1 }}>
                  <Badge label="Warehouse Transfer" tone="warning" style={{ marginBottom: 6 }} />
                  <Text style={styles.jTitle}>Goods Transfer Journey</Text>
                  <Text style={styles.jDesc}>
                    Move inventory between authorised warehouses with assigned transport, dispatch & receiving verification.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
              </TouchableOpacity>

              <Card style={{ marginTop: spacing.sm }}>
                <Text style={styles.cardHeading}>Quick Jump</Text>
                <View style={styles.row2}>
                  <PrimaryButton
                    title="My Orders"
                    icon="receipt-outline"
                    variant="secondary"
                    size="sm"
                    onPress={() => navigation.navigate('Orders')}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Transporters"
                    icon="bus-outline"
                    variant="secondary"
                    size="sm"
                    onPress={() => navigation.navigate('Transporters')}
                    style={{ flex: 1 }}
                  />
                </View>
              </Card>
            </View>
          )}

          {/* PURCHASE JOURNEY */}
          {journeyType === 'purchase' && (
            <View style={{ gap: spacing.md }}>
              <View style={styles.stepPillRow}>
                {[
                  { n: 1, label: 'Requirements' },
                  { n: 2, label: 'Match Suppliers' },
                  { n: 3, label: 'Confirm Request' },
                ].map((st) => (
                  <View
                    key={st.n}
                    style={[
                      styles.stepChip,
                      pStep === st.n && { backgroundColor: colors.leafGreen },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stepChipText,
                        pStep === st.n && { color: colors.white },
                      ]}
                    >
                      {st.n}. {st.label}
                    </Text>
                  </View>
                ))}
              </View>

              {pStep === 1 && (
                <Card>
                  <Text style={styles.cardHeading}>Enter Purchase Requirements</Text>
                  <InputField
                    label="Product / Material Name"
                    required
                    placeholder="e.g. cotton, yarn, dye"
                    value={pProduct}
                    onChangeText={setPProduct}
                  />
                  <View style={styles.row2}>
                    <InputField
                      label="Required Quantity"
                      required
                      keyboardType="numeric"
                      value={pQty}
                      onChangeText={setPQty}
                      containerStyle={{ flex: 1 }}
                    />
                    <InputField
                      label="Budget (₹ total)"
                      keyboardType="numeric"
                      value={pBudget}
                      onChangeText={setPBudget}
                      containerStyle={{ flex: 1 }}
                    />
                  </View>
                  <Text style={styles.fieldLabel}>Measurement Unit</Text>
                  <View style={styles.chipWrap}>
                    {MEASUREMENT_UNITS.slice(0, 6).map((u) => (
                      <Chip key={u.value} label={u.value} selected={pUnit === u.value} onPress={() => setPUnit(u.value)} />
                    ))}
                  </View>
                  <View style={styles.row2}>
                    <InputField
                      label="Delivery Date"
                      value={pDate}
                      onChangeText={setPDate}
                      placeholder="YYYY-MM-DD"
                      containerStyle={{ flex: 1 }}
                    />
                    <InputField
                      label="Delivery City"
                      value={pLocation}
                      onChangeText={setPLocation}
                      containerStyle={{ flex: 1 }}
                    />
                  </View>
                  <InputField
                    label="Additional Requirements"
                    multiline
                    placeholder="Moisture limits, certifications, packaging..."
                    value={pNotes}
                    onChangeText={setPNotes}
                  />
                  <PrimaryButton
                    title="Search Matching Suppliers"
                    icon="search-outline"
                    onPress={() => {
                      const qErr = validatePositiveNumber(pQty, 'Required quantity');
                      if (qErr) { setErr(qErr); return; }
                      setErr(null);
                      setPStep(2);
                    }}
                  />
                </Card>
              )}

              {pStep === 2 && (
                <View style={{ gap: spacing.sm }}>
                  <Text style={styles.subBold}>
                    {matchingSuppliers.length} matching supplier listing{matchingSuppliers.length === 1 ? '' : 's'} for “{pProduct}”
                  </Text>
                  {matchingSuppliers.map((item) => {
                    const selected = selectedListing?.id === item.id;
                    return (
                      <Card
                        key={item.id}
                        style={selected ? { borderColor: colors.leafGreen, borderWidth: 1.8 } : undefined}
                        onPress={() => { setSelectedListing(item); setErr(null); }}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={styles.itemTitle}>{item.businessName}</Text>
                          <Text style={styles.priceText}>{formatINR(item.pricePerUnit)}/{item.unit}</Text>
                        </View>
                        <Text style={styles.itemSub}>{item.name}</Text>
                        <Text style={styles.itemMeta}>
                          Available: {formatQty(item.availableQuantity, item.unit)} · MOQ: {formatQty(item.moq, item.unit)} · Dispatch: {item.dispatchTimeDays}d · {item.locationCity}
                        </Text>
                        <View style={[styles.row2, { marginTop: spacing.sm }]}>
                          <PrimaryButton
                            title="View Profile"
                            size="sm"
                            variant="secondary"
                            onPress={() => navigation.navigate('BusinessProfile', { businessId: item.businessId })}
                            style={{ flex: 1 }}
                          />
                          <PrimaryButton
                            title={selected ? 'Selected ✓' : 'Select Supplier'}
                            size="sm"
                            variant={selected ? 'primary' : 'outline'}
                            onPress={() => { setSelectedListing(item); setErr(null); }}
                            style={{ flex: 1 }}
                          />
                        </View>
                      </Card>
                    );
                  })}
                  <View style={[styles.row2, { marginTop: spacing.sm }]}>
                    <PrimaryButton title="Back" variant="secondary" onPress={() => setPStep(1)} style={{ flex: 1 }} />
                    <PrimaryButton
                      title="Review Request"
                      disabled={!selectedListing}
                      onPress={() => setPStep(3)}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              )}

              {pStep === 3 && selectedListing && (
                <Card>
                  <Text style={styles.cardHeading}>Confirm Purchase Request</Text>
                  <Text style={styles.itemMeta}>Supplier: {selectedListing.businessName}</Text>
                  <Text style={styles.itemMeta}>Product: {selectedListing.name}</Text>
                  <Text style={styles.itemMeta}>Quantity: {formatQty(Number(pQty), selectedListing.unit)}</Text>
                  <Text style={styles.itemMeta}>Current Unit Price: {formatINR(selectedListing.pricePerUnit)}/{selectedListing.unit}</Text>
                  <Text style={styles.itemMeta}>Est. Merchandise Total: {formatINR(Number(pQty) * selectedListing.pricePerUnit)}</Text>
                  <Text style={styles.itemMeta}>Delivery: {pLocation} by {pDate}</Text>
                  <DemoBanner
                    text="Sending this purchase request creates an editable draft/request order. Commercial terms lock only after both parties confirm."
                    style={{ marginVertical: spacing.md }}
                  />
                  <View style={styles.row2}>
                    <PrimaryButton title="Back" variant="secondary" onPress={() => setPStep(2)} style={{ flex: 1 }} />
                    <PrimaryButton title="Send Request" icon="send-outline" loading={submitting} disabled={submitting} onPress={handleSubmitPurchase} style={{ flex: 1 }} />
                  </View>
                </Card>
              )}
            </View>
          )}

          {/* SALES JOURNEY */}
          {journeyType === 'sales' && (
            <Card>
              <Text style={styles.cardHeading}>Create Sales Quotation / Proposal</Text>
              <Text style={styles.fieldLabel}>Select Product</Text>
              <View style={styles.chipWrap}>
                {saleCatalog.slice(0, 5).map((l) => (
                  <Chip key={l.id} label={l.name.slice(0, 22)} selected={sListingId === l.id} onPress={() => { setSListingId(l.id); setSPrice(String(l.pricePerUnit)); }} />
                ))}
              </View>
              <Text style={styles.fieldLabel}>Select Buyer</Text>
              <View style={styles.chipWrap}>
                {buyerOptions.slice(0, 5).map((b) => (
                  <Chip key={b.id} label={b.name.slice(0, 20)} selected={sBuyerId === b.id} onPress={() => setSBuyerId(b.id)} />
                ))}
              </View>
              <View style={styles.row2}>
                <InputField label="Quantity" required keyboardType="numeric" value={sQty} onChangeText={setSQty} containerStyle={{ flex: 1 }} />
                <InputField label="Proposed Price (₹)" required keyboardType="numeric" value={sPrice} onChangeText={setSPrice} containerStyle={{ flex: 1 }} />
              </View>
              <InputField label="Dispatch Time (Days)" keyboardType="number-pad" value={sDispatchDays} onChangeText={setSDispatchDays} />
              <InputField label="Terms / Remarks" multiline placeholder="Delivery schedule, payment terms..." value={sNotes} onChangeText={setSNotes} />
              <PrimaryButton title="Send Sales Quotation" icon="send-outline" size="lg" loading={submitting} disabled={submitting} onPress={handleSubmitSales} />
            </Card>
          )}

          {/* GOODS TRANSFER JOURNEY */}
          {journeyType === 'transfer' && (
            <Card>
              <Text style={styles.cardHeading}>Internal Warehouse Goods Transfer</Text>
              <Text style={styles.fieldLabel}>Source Warehouse</Text>
              <View style={styles.chipWrap}>
                {warehouses.map((w) => (
                  <Chip key={w.id} label={`${w.city}: ${w.name.slice(0, 14)}`} selected={tSourceWhId === w.id} onPress={() => setTSourceWhId(w.id)} />
                ))}
              </View>
              <Text style={styles.fieldLabel}>Destination Warehouse</Text>
              <View style={styles.chipWrap}>
                {warehouses.map((w) => (
                  <Chip key={w.id} label={`${w.city}: ${w.name.slice(0, 14)}`} selected={tDestWhId === w.id} onPress={() => setTDestWhId(w.id)} />
                ))}
              </View>
              <InputField label="Product / Material" required value={tProduct} onChangeText={setTProduct} />
              <View style={styles.row2}>
                <InputField label="Quantity" required keyboardType="numeric" value={tQty} onChangeText={setTQty} containerStyle={{ flex: 1 }} />
                <InputField label="Expected Arrival" value={tDate} onChangeText={setTDate} containerStyle={{ flex: 1 }} />
              </View>
              <Text style={styles.fieldLabel}>Measurement Unit</Text>
              <View style={styles.chipWrap}>
                {MEASUREMENT_UNITS.slice(0, 5).map((u) => (
                  <Chip key={u.value} label={u.value} selected={tUnit === u.value} onPress={() => setTUnit(u.value)} />
                ))}
              </View>
              <Text style={styles.fieldLabel}>Assigned Transporter</Text>
              <View style={styles.chipWrap}>
                {transporters.map((tr) => (
                  <Chip key={tr.id} label={tr.businessName.slice(0, 22)} selected={tTransporterName === tr.businessName} onPress={() => setTTransporterName(tr.businessName)} />
                ))}
              </View>
              <PrimaryButton title="Create Transfer & Dispatch Plan" icon="swap-horizontal-outline" size="lg" loading={submitting} disabled={submitting} onPress={handleSubmitTransfer} />
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  backCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typography.h1,
  },
  sub: {
    ...typography.caption,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  journeyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  jIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jTitle: {
    ...typography.h3,
    marginBottom: 2,
  },
  jDesc: {
    ...typography.caption,
    lineHeight: 18,
  },
  cardHeading: {
    ...typography.h3,
    marginBottom: spacing.md,
  },
  fieldLabel: {
    ...typography.bodySemiBold,
    fontSize: 13,
    marginBottom: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepPillRow: {
    flexDirection: 'row',
    gap: 6,
  },
  stepChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.ivoryDeep,
    alignItems: 'center',
  },
  stepChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  subBold: {
    ...typography.bodySemiBold,
    marginBottom: 4,
  },
  itemTitle: {
    ...typography.bodySemiBold,
    flex: 1,
    marginRight: spacing.sm,
  },
  itemSub: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.leafGreen,
    marginTop: 2,
  },
  itemMeta: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
  },
  priceText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.darkGreen,
  },
});
