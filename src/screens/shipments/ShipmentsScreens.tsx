import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  MEASUREMENT_UNITS,
  SHIPMENT_STATUS_META,
  VERIFICATION_STATUS_META,
} from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { MeasurementUnit, VerificationStatus } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { formatQty, nowTimeLabel, todayIsoDate } from '../../utils/format';
import { validatePositiveNumber, validatePositiveWholeNumber } from '../../utils/validation';
import { HelpIcon } from '../../components/app-guide/ContextualHelp';
import { LiveInvoiceCameraModal } from '../../components/camera/LiveInvoiceCamera';
import { SimulatedRouteMap } from '../../components/tracking/SimulatedRouteMap';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  DemoBanner,
  EmptyState,
  InputField,
  KeyValueRow,
  PrimaryButton,
  ProgressBar,
  Screen,
} from '../../components/common/UI';

type ShpTab = 'active' | 'verification' | 'discrepancies' | 'completed';

export function ShipmentsListScreen({ navigation }: any) {
  const shipments = useAppStore((s) => s.shipments);
  const [tab, setTab] = useState<ShpTab>('active');

  const filtered = useMemo(() => {
    return shipments.filter((sh) => {
      if (tab === 'completed') return sh.status === 'completed' || sh.status === 'delivered';
      if (tab === 'verification') return sh.status === 'verification_pending' || sh.status === 'preparing';
      if (tab === 'discrepancies') return sh.discrepancies.length > 0 || sh.status === 'disputed';
      return !['completed', 'cancelled'].includes(sh.status);
    });
  }, [shipments, tab]);

  return (
    <Screen edges={['top']}>
      <View style={styles.topHeader}>
        <Text style={styles.bigHeader}>My Shipments</Text>
        <Text style={styles.subHeader}>Multi-stage tracking, camera bills & handover verification</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}
        style={{ flexGrow: 0 }}
      >
        {(
          [
            { k: 'active', l: 'Active' },
            { k: 'verification', l: 'Verification' },
            { k: 'discrepancies', l: 'Discrepancies' },
            { k: 'completed', l: 'Completed' },
          ] as { k: ShpTab; l: string }[]
        ).map((t) => (
          <Chip key={t.k} label={t.l} selected={tab === t.k} onPress={() => setTab(t.k)} />
        ))}
      </ScrollView>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}
        showsVerticalScrollIndicator={false}
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="cube-outline"
            title="No shipments here"
            message="Active multi-stage deliveries and verification tasks will appear here."
          />
        ) : (
          filtered.map((sh) => {
            const meta = SHIPMENT_STATUS_META[sh.status];
            return (
              <Card
                key={sh.id}
                onPress={() => navigation.navigate('ShipmentDetail', { shipmentId: sh.id })}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.codeText}>{sh.shipmentCode}</Text>
                  <Badge label={meta.label} tone={meta.tone} />
                </View>
                <Text style={styles.itemTitle}>{sh.productName}</Text>
                <Text style={styles.metaText}>
                  {formatQty(sh.quantity, sh.unit)} · Batch {sh.batchNumber} · {sh.stages.length} stages
                </Text>
                <Text style={styles.routeLine}>
                  {sh.sourceCity} → {sh.destinationCity} · {sh.assignedTransporterName}
                </Text>
                <View style={{ marginTop: spacing.sm }}>
                  <ProgressBar
                    percent={sh.progressPercent}
                    color={sh.status === 'delayed' ? colors.warning : sh.status === 'disputed' ? colors.error : colors.leafGreen}
                  />
                </View>
                {sh.discrepancies.length > 0 ? (
                  <Badge
                    label={`${sh.discrepancies.length} Discrepancy Flagged`}
                    tone="error"
                    icon="alert-circle-outline"
                    style={{ marginTop: spacing.sm }}
                  />
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

export function ShipmentDetailScreen({ navigation, route }: any) {
  const shipmentId = route?.params?.shipmentId;
  const shipment = useAppStore((s) => s.shipments.find((sh) => sh.id === shipmentId));
  const currentUser = useAppStore((s) => s.currentUser);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const order = useAppStore((s) =>
    s.orders.find((o) => o.id === shipment?.orderId)
  );
  const advanceShipmentMilestone = useAppStore((s) => s.advanceShipmentMilestone);
  const fetchShipmentById = useAppStore((s) => s.fetchShipmentById);
  const [fetchedShipmentId, setFetchedShipmentId] = useState<string | null>(null);
  const [milestoneBusy, setMilestoneBusy] = useState(false);
  const loadingShipment = Boolean(!shipment && shipmentId && fetchedShipmentId !== shipmentId);

  useEffect(() => {
    let active = true;
    if (!shipment && shipmentId && fetchedShipmentId !== shipmentId) {
      fetchShipmentById(shipmentId).finally(() => {
        if (active) setFetchedShipmentId(shipmentId);
      });
    }
    return () => {
      active = false;
    };
  }, [shipment, shipmentId, fetchedShipmentId, fetchShipmentById]);

  if (!shipment) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Shipment Tracking" onBack={() => navigation.goBack()} />
        {loadingShipment ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
            <ActivityIndicator size="large" color={colors.leafGreen} />
            <Text style={styles.metaText}>Loading shipment from Firebase...</Text>
          </View>
        ) : (
          <EmptyState icon="cube-outline" title="Shipment not found" message="Check the shipment reference and try again." />
        )}
      </Screen>
    );
  }

  const meta = SHIPMENT_STATUS_META[shipment.status];
  const isSupplier = currentUser?.activeRole === 'supplier' || (order && currentBiz?.id === order.supplierBusinessId);
  const isTransporter = currentUser?.activeRole === 'transporter' || Boolean(currentBiz?.id && currentBiz.id === shipment.requestedTransporterBusinessId);
  const isRetailer = currentUser?.activeRole === 'retailer' || currentUser?.activeRole === 'buyer' || (order && currentBiz?.id === order.buyerBusinessId);

  const orderedQty = shipment.orderedQuantity ?? order?.confirmedSnapshot?.quantity ?? order?.item.quantity ?? shipment.quantity;
  const dispatchQty = shipment.dispatchedQuantity ?? shipment.invoice?.extractedQuantity ?? shipment.quantity;
  const lastRcvStage = shipment.stages.find((s) => s.type === 'buyer_verification');
  const receivedQty = shipment.receivedQuantity ?? lastRcvStage?.receivingRecord?.quantity ?? lastRcvStage?.quantity;
  const diff = receivedQty !== undefined ? receivedQty - dispatchQty : dispatchQty - orderedQty;

  const handleMilestone = async (status: 'picked_up' | 'in_transit' | 'delivered', loc: string, note: string) => {
    setMilestoneBusy(true);
    const r = await advanceShipmentMilestone({
      shipmentId: shipment.id,
      status,
      locationLabel: loc,
      notes: note,
    });
    setMilestoneBusy(false);
    if (!r.ok) Alert.alert('Error', r.error);
    else Alert.alert('Status Updated', note);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title={shipment.shipmentCode}
          subtitle={`Order ${shipment.orderNumber}`}
          onBack={() => navigation.goBack()}
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
          {/* Simulated Route Map */}
          <SimulatedRouteMap
            waypoints={shipment.waypoints}
            isDelayed={shipment.status === 'delayed'}
          />

          {/* Summary Card */}
          <Card>
            <View style={styles.rowBetween}>
              <Badge label={meta.label} tone={meta.tone} />
              <Text style={styles.etaText}>ETA: {shipment.estimatedArrival}</Text>
            </View>
            <Text style={styles.itemTitle}>{shipment.productName}</Text>
            <Text style={styles.metaText}>{shipment.latestUpdate}</Text>
            <View style={{ marginTop: spacing.sm }}>
              <KeyValueRow label="Quantity" value={formatQty(shipment.quantity, shipment.unit)} />
              <KeyValueRow label="Batch / Lot" value={shipment.batchNumber} />
              <KeyValueRow label="Transporter" value={shipment.assignedTransporterName} />
              <KeyValueRow label="Vehicle" value={shipment.vehicleLabel} />
              <KeyValueRow label="Driver" value={shipment.driverName} />
              <KeyValueRow label="Current Location" value={shipment.currentLocation} />
              <KeyValueRow label="Distance" value={`${shipment.distanceKm} km (Simulated)`} />
            </View>
          </Card>

          {/* Primary Role-Aware Actions */}
          <Card>
            <Text style={styles.secHeading}>Handover & Verification Actions</Text>
            <View style={{ gap: spacing.sm }}>
              {isSupplier && (
                <PrimaryButton
                  title="Dispatch & Record Bill Details"
                  icon="camera-outline"
                  onPress={() => navigation.navigate('DispatchForm', { shipmentId: shipment.id })}
                />
              )}
              {isTransporter && (
                <>
                  <PrimaryButton
                    title="Confirm Physical Pickup"
                    icon="cube-outline"
                    loading={milestoneBusy}
                    disabled={milestoneBusy || shipment.transportStatus === 'delivered'}
                    onPress={() =>
                      handleMilestone(
                        'picked_up',
                        `Picked up from ${shipment.sourceName}`,
                        `Transporter confirmed physical pickup of ${dispatchQty} ${shipment.unit}.`
                      )
                    }
                  />
                  <PrimaryButton
                    title="Mark In Transit"
                    icon="navigate-outline"
                    variant="outline"
                    loading={milestoneBusy}
                    disabled={milestoneBusy || shipment.transportStatus === 'delivered'}
                    onPress={() =>
                      handleMilestone(
                        'in_transit',
                        `En route to ${shipment.destinationCity}`,
                        `Shipment is in transit toward ${shipment.destinationName}.`
                      )
                    }
                  />
                  <PrimaryButton
                    title="Confirm Arrival & Delivery"
                    icon="checkmark-done-outline"
                    loading={milestoneBusy}
                    disabled={milestoneBusy || shipment.transportStatus === 'delivered'}
                    onPress={() =>
                      handleMilestone(
                        'delivered',
                        `${shipment.destinationName}, ${shipment.destinationCity}`,
                        `Shipment arrived & delivered to ${shipment.destinationName}. Retailer notified to verify.`
                      )
                    }
                  />
                </>
              )}
              {isRetailer && (
                <PrimaryButton
                  title="Verify Received Goods"
                  icon="shield-checkmark-outline"
                  variant={shipment.status === 'delivered' ? 'primary' : 'outline'}
                  onPress={() => navigation.navigate('ReceivingVerification', { shipmentId: shipment.id })}
                />
              )}
              {!isSupplier && !isTransporter && !isRetailer && (
                <DemoBanner text="View-only mode for this shipment." />
              )}
            </View>
          </Card>

          {/* 3-Way Quantity Matching Panel */}
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.secHeading}>3-Way Quantity Matching</Text>
              <HelpIcon topic="demoOcr" />
            </View>
            <View style={styles.matchGrid}>
              <View style={styles.matchBox}>
                <Text style={styles.matchLabel}>ORDERED</Text>
                <Text style={styles.matchNum}>{orderedQty} {shipment.unit}</Text>
              </View>
              <View style={styles.matchBox}>
                <Text style={styles.matchLabel}>DISPATCHED</Text>
                <Text style={styles.matchNum}>{dispatchQty} {shipment.unit}</Text>
              </View>
              <View style={styles.matchBox}>
                <Text style={styles.matchLabel}>RECEIVED</Text>
                <Text
                  style={[
                    styles.matchNum,
                    { color: receivedQty === undefined ? colors.textMuted : diff === 0 && dispatchQty === orderedQty ? colors.success : colors.error },
                  ]}
                >
                  {receivedQty !== undefined ? `${receivedQty} ${shipment.unit}` : 'Pending'}
                </Text>
              </View>
            </View>
            <View style={[styles.matchResult, { backgroundColor: receivedQty !== undefined && diff === 0 && dispatchQty === orderedQty ? colors.successBg : shipment.discrepancyFlag || (receivedQty !== undefined && diff !== 0) ? colors.errorBg : colors.infoBg }]}>
              <Ionicons
                name={receivedQty !== undefined && diff === 0 && dispatchQty === orderedQty ? 'checkmark-circle' : shipment.discrepancyFlag || (receivedQty !== undefined && diff !== 0) ? 'alert-circle' : 'information-circle'}
                size={18}
                color={receivedQty !== undefined && diff === 0 && dispatchQty === orderedQty ? colors.success : shipment.discrepancyFlag || (receivedQty !== undefined && diff !== 0) ? colors.error : colors.info}
              />
              <Text style={[styles.matchResultText, { color: receivedQty !== undefined && diff === 0 && dispatchQty === orderedQty ? colors.success : shipment.discrepancyFlag || (receivedQty !== undefined && diff !== 0) ? colors.error : colors.info }]}>
                {receivedQty !== undefined
                  ? diff === 0 && dispatchQty === orderedQty
                    ? 'Fully Matched across Ordered, Dispatched & Received'
                    : `Discrepancy: Ordered ${orderedQty} / Dispatched ${dispatchQty} / Received ${receivedQty} ${shipment.unit}`
                  : dispatchQty !== orderedQty
                  ? `Dispatch variance: Ordered ${orderedQty} vs Dispatched ${dispatchQty} ${shipment.unit}`
                  : 'Awaiting retailer receipt verification.'}
              </Text>
            </View>

            {shipment.invoice ? (
              <View style={{ marginTop: spacing.md, gap: 6 }}>
                <Text style={styles.matchLabel}>INVOICE REFERENCE (NOT UPLOADED TO APP STORAGE)</Text>
                <KeyValueRow label="Invoice No." value={shipment.invoice.invoiceNumber} />
                {shipment.invoice.externalInvoiceUrl ? (
                  <KeyValueRow label="External URL" value={shipment.invoice.externalInvoiceUrl} />
                ) : (
                  <Text style={styles.metaText}>
                    No external invoice URL provided. Files are not uploaded or stored by SupplySync AI.
                  </Text>
                )}
              </View>
            ) : null}
            {shipment.invoice?.imageUri ? (
              <View style={{ marginTop: spacing.md }}>
                <Text style={styles.matchLabel}>LOCAL CAMERA PREVIEW (DEVICE ONLY)</Text>
                <Image
                  source={{ uri: shipment.invoice.imageUri }}
                  style={styles.capturedThumb}
                  resizeMode="cover"
                />
              </View>
            ) : null}
          </Card>

          {/* Discrepancy Reports */}
          {shipment.discrepancies.length > 0 && (
            <Card style={{ borderColor: colors.errorBorder }}>
              <Text style={[styles.secHeading, { color: colors.error }]}>
                Discrepancy Reports ({shipment.discrepancies.length})
              </Text>
              {shipment.discrepancies.map((d) => (
                <View key={d.id} style={styles.dscBox}>
                  <View style={styles.rowBetween}>
                    <Badge label={VERIFICATION_STATUS_META[d.issueType].label} tone="error" />
                    <Badge label={d.status.toUpperCase()} tone="warning" />
                  </View>
                  <Text style={styles.metaText}>{d.description}</Text>
                  {d.evidenceDescription ? (
                    <Text style={styles.metaText}>
                      Evidence description (text only — no uploaded file): {d.evidenceDescription}
                    </Text>
                  ) : null}
                  {d.externalEvidenceUrl ? (
                    <Text style={styles.metaText}>
                      External evidence URL: {d.externalEvidenceUrl}
                    </Text>
                  ) : null}
                  <Text style={styles.dscSub}>
                    Reported by {d.reportedBy} · Inv {d.invoiceQty} / Disp {d.dispatchQty} / Rcv {d.receivedQty} {d.unit}
                  </Text>
                </View>
              ))}
            </Card>
          )}

          {/* Multi-Stage Shipment Timeline */}
          <Card>
            <Text style={styles.secHeading}>Multi-Stage Handover Timeline</Text>
            {shipment.stages.map((st, idx) => {
              const isLast = idx === shipment.stages.length - 1;
              const isDone = st.handoverStatus === 'completed';
              const isDelayed = st.handoverStatus === 'delayed';
              const dotColor = isDelayed
                ? colors.warning
                : st.verificationStatus === 'quantity_mismatch'
                ? colors.error
                : isDone
                ? colors.leafGreen
                : colors.borderStrong;

              return (
                <View key={st.id} style={styles.timelineRow}>
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, { backgroundColor: dotColor }]} />
                    {!isLast ? <View style={styles.timelineLine} /> : null}
                  </View>
                  <View style={styles.timelineContent}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.timelineTitle}>{st.sequence}. {st.title}</Text>
                      <Text style={styles.timelineDate}>{st.date}</Text>
                    </View>
                    <Text style={styles.metaText}>
                      {st.senderName} → {st.receiverName}
                    </Text>
                    <Text style={styles.timelineLoc}>
                      {st.location} · {st.time} · {formatQty(st.quantity, st.unit)}
                      {st.invoiceRef ? ` · ${st.invoiceRef}` : ''}
                    </Text>
                    {st.notes ? <Text style={styles.timelineNote}>{st.notes}</Text> : null}
                  </View>
                </View>
              );
            })}
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

export function DispatchFormScreen({ navigation, route }: any) {
  const shipmentId = route?.params?.shipmentId;
  const shipment = useAppStore((s) => s.shipments.find((sh) => sh.id === shipmentId));
  const submitDispatch = useAppStore((s) => s.submitDispatch);

  const [productName, setProductName] = useState(shipment?.productName || '');
  // Intentionally empty by default so supplier manually enters actual dispatched qty
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<MeasurementUnit>(shipment?.unit || 'bags');
  const [packageCount, setPackageCount] = useState('');
  const [totalWeight, setTotalWeight] = useState(shipment?.totalWeight ? String(shipment.totalWeight) : '');
  const [weightUnit, setWeightUnit] = useState(shipment?.weightUnit || 'kg');
  const [vehicleLabel, setVehicleLabel] = useState(shipment?.vehicleLabel || '');
  const [batchNumber, setBatchNumber] = useState(shipment?.batchNumber || '');
  const [invoiceReference, setInvoiceReference] = useState(
    shipment?.invoice?.invoiceNumber || `INV-${todayIsoDate().replace(/-/g, '')}-01`
  );
  const [dispatchDate, setDispatchDate] = useState(todayIsoDate());
  const [dispatchTime, setDispatchTime] = useState(nowTimeLabel());
  const [senderName, setSenderName] = useState(shipment?.sourceName || '');
  const [receiverName, setReceiverName] = useState(shipment?.destinationName || '');
  const [transporterName, setTransporterName] = useState(shipment?.assignedTransporterName || '');
  const [remarks, setRemarks] = useState('');
  const [externalInvoiceUrl, setExternalInvoiceUrl] = useState(
    shipment?.invoice?.externalInvoiceUrl || ''
  );
  const [invoiceImageUri, setInvoiceImageUri] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!shipment) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Dispatch Form" onBack={() => navigation.goBack()} />
        <EmptyState icon="cube-outline" title="Shipment not found" message="Cannot load dispatch details." />
      </Screen>
    );
  }

  const handleSubmit = () => {
    if (!productName.trim()) { setError('Product name is required.'); return; }
    const qErr = validatePositiveNumber(quantity, 'Dispatch quantity');
    if (qErr) { setError(qErr); return; }
    const pErr = validatePositiveWholeNumber(packageCount, 'Number of packages');
    if (pErr) { setError(pErr); return; }
    if (!invoiceReference.trim()) { setError('Bill / invoice reference is required.'); return; }
    const trimmedUrl = externalInvoiceUrl.trim();
    if (trimmedUrl && !/^https?:\/\/\S+$/i.test(trimmedUrl)) {
      setError('Optional external invoice URL must start with http:// or https://.');
      return;
    }

    setError(null);
    const res = submitDispatch({
      shipmentId: shipment.id,
      productName: productName.trim(),
      quantity: Number(quantity),
      unit,
      packageCount: parseInt(packageCount, 10),
      totalWeight: totalWeight ? Number(totalWeight) : undefined,
      weightUnit: weightUnit.trim() || 'kg',
      vehicleLabel: vehicleLabel.trim() || undefined,
      batchNumber: batchNumber.trim(),
      invoiceReference: invoiceReference.trim(),
      invoiceImageUri: invoiceImageUri || undefined,
      externalInvoiceUrl: trimmedUrl || undefined,
      dispatchDate,
      dispatchTime,
      senderName: senderName.trim(),
      receiverName: receiverName.trim(),
      transporterName: transporterName.trim(),
      remarks: remarks.trim(),
    });

    if (!res.ok) {
      setError(res.error || 'Could not record dispatch.');
      return;
    }

    Alert.alert(
      'Dispatch Recorded',
      `Invoice reference saved in Firestore (file is not uploaded or stored by the app) and stock adjusted. Shipment ${shipment.shipmentCode} is now In Transit.`
    );
    navigation.goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Dispatch Verification"
          subtitle={shipment.shipmentCode}
          onBack={() => navigation.goBack()}
          right={<HelpIcon topic="cameraOnly" />}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
            {error ? <DemoBanner text={error} tone="warning" /> : null}

            {/* Invoice Reference & Optional External URL Block */}
            <Card>
              <View style={styles.rowBetween}>
                <Text style={styles.secHeading}>Invoice Reference & Optional Link</Text>
                <Badge label="No File Upload" tone="brand" icon="shield-checkmark-outline" />
              </View>
              <Text style={styles.metaText}>
                Files are not uploaded or stored by SupplySync AI. Enter your invoice reference below, optionally paste an external invoice URL, or capture a local-only preview on this device.
              </Text>
              <InputField
                label="External Invoice URL (Optional)"
                placeholder="https://drive.google.com/... or hosted invoice link"
                value={externalInvoiceUrl}
                onChangeText={setExternalInvoiceUrl}
                autoCapitalize="none"
                keyboardType="url"
                containerStyle={{ marginTop: spacing.md }}
              />
              {invoiceImageUri ? (
                <View style={{ marginTop: spacing.sm, gap: spacing.sm }}>
                  <Image source={{ uri: invoiceImageUri }} style={styles.capturedThumb} resizeMode="cover" />
                  <PrimaryButton
                    title="Retake Local Preview"
                    icon="camera-outline"
                    variant="outline"
                    onPress={() => setCameraOpen(true)}
                  />
                </View>
              ) : (
                <PrimaryButton
                  title="Open Live Camera (Local Preview Only)"
                  icon="camera"
                  variant="outline"
                  onPress={() => setCameraOpen(true)}
                  style={{ marginTop: spacing.sm }}
                />
              )}
            </Card>

            <Card>
              <Text style={styles.secHeading}>Dispatch Details</Text>
              <InputField label="Product Name" required value={productName} onChangeText={setProductName} />
              <View style={styles.row2}>
                <InputField label="Quantity" required keyboardType="numeric" value={quantity} onChangeText={setQuantity} containerStyle={{ flex: 1 }} />
                <InputField label="No. of Packages" required keyboardType="number-pad" value={packageCount} onChangeText={setPackageCount} containerStyle={{ flex: 1 }} />
              </View>
              <Text style={styles.fieldLabel}>Measurement Unit</Text>
              <View style={styles.chipWrap}>
                {MEASUREMENT_UNITS.map((u) => (
                  <Chip key={u.value} label={u.value} selected={unit === u.value} onPress={() => setUnit(u.value)} />
                ))}
              </View>
              <View style={styles.row2}>
                <InputField label="Total Weight" keyboardType="numeric" value={totalWeight} onChangeText={setTotalWeight} placeholder="e.g. 500" containerStyle={{ flex: 1 }} />
                <InputField label="Weight Unit" value={weightUnit} onChangeText={setWeightUnit} placeholder="kg / tonnes" containerStyle={{ flex: 1 }} />
              </View>
              <InputField label="Vehicle Details" value={vehicleLabel} onChangeText={setVehicleLabel} placeholder="e.g. Truck 1 (2000 tonnes)" />
              {quantity && Number(quantity) !== (shipment.orderedQuantity ?? shipment.quantity) ? (
                <DemoBanner
                  text={`Discrepancy notice: Ordered qty is ${shipment.orderedQuantity ?? shipment.quantity} ${shipment.unit}, entered dispatched qty is ${quantity} ${unit}. This variance will be recorded.`}
                  tone="warning"
                />
              ) : null}
              <View style={styles.row2}>
                <InputField label="Batch / Lot No." value={batchNumber} onChangeText={setBatchNumber} containerStyle={{ flex: 1 }} />
                <InputField label="Invoice Ref." required value={invoiceReference} onChangeText={setInvoiceReference} containerStyle={{ flex: 1 }} />
              </View>
              <View style={styles.row2}>
                <InputField label="Dispatch Date" value={dispatchDate} onChangeText={setDispatchDate} containerStyle={{ flex: 1 }} />
                <InputField label="Dispatch Time" value={dispatchTime} onChangeText={setDispatchTime} containerStyle={{ flex: 1 }} />
              </View>
              <InputField label="Sender" value={senderName} onChangeText={setSenderName} />
              <InputField label="Receiver" value={receiverName} onChangeText={setReceiverName} />
              <InputField label="Transporter" value={transporterName} onChangeText={setTransporterName} />
              <InputField label="Additional Remarks" multiline value={remarks} onChangeText={setRemarks} placeholder="Seal number, loading bay notes..." />

              <PrimaryButton
                title="Confirm Dispatch"
                icon="checkmark-circle-outline"
                size="lg"
                onPress={handleSubmit}
              />
            </Card>
          </Screen>
        </KeyboardAvoidingView>
      </Screen>

      <LiveInvoiceCameraModal
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onConfirm={(uri) => {
          setInvoiceImageUri(uri);
          setCameraOpen(false);
          setError(null);
        }}
      />
    </View>
  );
}

export function ReceivingVerificationScreen({ navigation, route }: any) {
  const shipmentId = route?.params?.shipmentId;
  const shipment = useAppStore((s) => s.shipments.find((sh) => sh.id === shipmentId));
  const submitReceiving = useAppStore((s) => s.submitReceiving);

  const [productName, setProductName] = useState(shipment?.productName || '');
  // Intentionally empty so retailer manually enters actual received quantity
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<MeasurementUnit>(shipment?.unit || 'bags');
  const [packageCount, setPackageCount] = useState('1');
  const [batchNumber, setBatchNumber] = useState(shipment?.batchNumber || '');
  const [invoiceReference, setInvoiceReference] = useState(
    shipment?.billNumber || shipment?.invoice?.invoiceNumber || ''
  );
  const [receiveDate, setReceiveDate] = useState(todayIsoDate());
  const [receiveTime, setReceiveTime] = useState(nowTimeLabel());
  const [senderName, setSenderName] = useState(shipment?.sourceName || '');
  const [receiverName, setReceiverName] = useState(shipment?.destinationName || '');
  const [transporterName, setTransporterName] = useState(shipment?.assignedTransporterName || '');
  const [issueOverride, setIssueOverride] = useState<VerificationStatus>('fully_matched');
  const [conditionNotes, setConditionNotes] = useState('');
  const [evidenceDescription, setEvidenceDescription] = useState('');
  const [externalEvidenceUrl, setExternalEvidenceUrl] = useState('');
  const [receiptSummary, setReceiptSummary] = useState<any>(null);

  if (!shipment) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Receiving Verification" onBack={() => navigation.goBack()} />
        <EmptyState icon="shield-outline" title="Shipment not found" message="Unable to load receiving form." />
      </Screen>
    );
  }

  const enteredNum = Number(quantity) || 0;
  const expectedDispatched = shipment.dispatchedQuantity ?? shipment.quantity;
  const diff = enteredNum - expectedDispatched;

  const handleSubmit = () => {
    const qErr = validatePositiveNumber(quantity, 'Received quantity');
    if (qErr) {
      Alert.alert('Validation Error', qErr);
      return;
    }
    const res = submitReceiving({
      shipmentId: shipment.id,
      productName: productName.trim(),
      quantity: enteredNum,
      unit,
      packageCount: parseInt(packageCount, 10) || 1,
      batchNumber: batchNumber.trim(),
      invoiceReference: invoiceReference.trim(),
      receiveDate,
      receiveTime,
      senderName: senderName.trim(),
      receiverName: receiverName.trim(),
      transporterName: transporterName.trim(),
      conditionNotes: conditionNotes.trim(),
      evidenceDescription: evidenceDescription.trim() || undefined,
      externalEvidenceUrl: externalEvidenceUrl.trim() || undefined,
      reportedIssueType: issueOverride,
      discrepancyNote: conditionNotes.trim() || undefined,
    });
    if (!res.ok) {
      Alert.alert('Validation Error', res.error || 'Could not submit receiving verification.');
      return;
    }
    if (res.receipt) {
      setReceiptSummary(res);
    }
  };

  if (receiptSummary) {
    const r = receiptSummary.receipt;
    const isMatched = r.verificationStatus === 'fully_matched';
    return (
      <View style={{ flex: 1, backgroundColor: colors.ivory }}>
        <Screen edges={['top']}>
          <AppHeader title="Receipt Confirmation" subtitle={shipment.shipmentCode} onBack={() => navigation.goBack()} />
          <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
            <Card>
              <View style={{ alignItems: 'center', marginBottom: spacing.md }}>
                <Ionicons
                  name={isMatched ? 'checkmark-circle' : 'alert-circle'}
                  size={54}
                  color={isMatched ? colors.success : colors.error}
                />
                <Text style={[styles.bigHeader, { marginTop: spacing.sm, fontSize: 20 }]}>
                  {isMatched ? 'Receipt Verified & Confirmed' : 'Discrepancy Report Logged'}
                </Text>
                <Badge
                  label={VERIFICATION_STATUS_META[r.verificationStatus as VerificationStatus].label}
                  tone={isMatched ? 'success' : 'error'}
                  style={{ marginTop: 6 }}
                />
              </View>
              <KeyValueRow label="Receiver" value={r.receiverName} />
              <KeyValueRow label="Sender" value={r.senderName} />
              <KeyValueRow label="Date & Time" value={`${r.receiveDate}, ${r.receiveTime}`} />
              <KeyValueRow label="Product" value={r.productName} />
              <KeyValueRow label="Quantity Received" value={formatQty(r.quantity, r.unit)} />
              <KeyValueRow label="Dispatch Qty" value={formatQty(shipment.quantity, shipment.unit)} />
              <KeyValueRow label="Invoice Ref." value={r.invoiceReference} />
              <KeyValueRow label="Order ID" value={shipment.orderNumber} />
              <KeyValueRow label="Shipment ID" value={shipment.shipmentCode} />
              <DemoBanner
                text={
                  isMatched
                    ? `Simulated receipt notification has been delivered to ${r.senderName}.`
                    : `Discrepancy report logged for audit. Simulated alert sent to ${r.senderName}.`
                }
                style={{ marginVertical: spacing.md }}
              />
              <PrimaryButton title="Back to Shipment" onPress={() => navigation.goBack()} />
            </Card>
          </Screen>
        </Screen>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Receiving Verification"
          subtitle={`Compare against ${shipment.shipmentCode}`}
          onBack={() => navigation.goBack()}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
            {/* Live Comparison Card */}
            <Card style={{ borderColor: diff === 0 ? colors.successBorder : colors.errorBorder }}>
              <Text style={styles.secHeading}>Live Quantity Check</Text>
              <View style={styles.matchGrid}>
                <View style={styles.matchBox}>
                  <Text style={styles.matchLabel}>ORDERED</Text>
                  <Text style={styles.matchNum}>
                    {shipment.orderedQuantity ?? shipment.quantity} {shipment.unit}
                  </Text>
                </View>
                <View style={styles.matchBox}>
                  <Text style={styles.matchLabel}>DISPATCHED</Text>
                  <Text style={styles.matchNum}>
                    {shipment.dispatchedQuantity ?? shipment.quantity} {shipment.unit}
                  </Text>
                </View>
                <View style={styles.matchBox}>
                  <Text style={styles.matchLabel}>ENTERED</Text>
                  <Text style={[styles.matchNum, { color: diff === 0 ? colors.success : colors.error }]}>
                    {enteredNum} {unit}
                  </Text>
                </View>
              </View>
              {shipment.billNumber || shipment.vehicleLabel || shipment.assignedTransporterName ? (
                <View style={{ marginTop: spacing.sm }}>
                  <KeyValueRow label="Bill No." value={shipment.billNumber || shipment.invoice?.invoiceNumber || 'Not recorded'} />
                  <KeyValueRow label="Transporter" value={shipment.assignedTransporterName} />
                  <KeyValueRow label="Vehicle" value={shipment.vehicleLabel} />
                  {shipment.invoice?.externalInvoiceUrl ? (
                    <KeyValueRow label="Bill URL" value={shipment.invoice.externalInvoiceUrl} />
                  ) : null}
                </View>
              ) : null}
              {diff !== 0 ? (
                <Text style={styles.mismatchInline}>
                  Mismatch: {Math.abs(diff)} {unit} ({diff < 0 ? 'Shortage' : 'Excess'})
                </Text>
              ) : null}
            </Card>

            <Card>
              <Text style={styles.secHeading}>Enter Received Goods Details</Text>
              <InputField label="Product Name" required value={productName} onChangeText={setProductName} />
              <View style={styles.row2}>
                <InputField label="Received Quantity" required keyboardType="numeric" value={quantity} onChangeText={setQuantity} containerStyle={{ flex: 1 }} />
                <InputField label="Package Count" required keyboardType="number-pad" value={packageCount} onChangeText={setPackageCount} containerStyle={{ flex: 1 }} />
              </View>
              <Text style={styles.fieldLabel}>Measurement Unit</Text>
              <View style={styles.chipWrap}>
                {MEASUREMENT_UNITS.map((u) => (
                  <Chip key={u.value} label={u.value} selected={unit === u.value} onPress={() => setUnit(u.value)} />
                ))}
              </View>
              <View style={styles.row2}>
                <InputField label="Batch / Lot No." value={batchNumber} onChangeText={setBatchNumber} containerStyle={{ flex: 1 }} />
                <InputField label="Invoice Ref." value={invoiceReference} onChangeText={setInvoiceReference} containerStyle={{ flex: 1 }} />
              </View>
              <View style={styles.row2}>
                <InputField label="Receive Date" value={receiveDate} onChangeText={setReceiveDate} containerStyle={{ flex: 1 }} />
                <InputField label="Receive Time" value={receiveTime} onChangeText={setReceiveTime} containerStyle={{ flex: 1 }} />
              </View>
              <InputField label="Sender" value={senderName} onChangeText={setSenderName} />
              <InputField label="Receiver" value={receiverName} onChangeText={setReceiverName} />
              <InputField label="Transporter" value={transporterName} onChangeText={setTransporterName} />

              <Text style={styles.fieldLabel}>Inspection Outcome</Text>
              <View style={styles.chipWrap}>
                {(
                  [
                    'fully_matched',
                    'partially_received',
                    'quantity_mismatch',
                    'damaged_goods',
                  ] as VerificationStatus[]
                ).map((st) => (
                  <Chip
                    key={st}
                    label={VERIFICATION_STATUS_META[st].label}
                    selected={issueOverride === st}
                    onPress={() => setIssueOverride(st)}
                  />
                ))}
              </View>

              <InputField
                label="Inspection / Discrepancy Notes"
                multiline
                placeholder="Describe package condition, shortages, or damage..."
                value={conditionNotes}
                onChangeText={setConditionNotes}
              />

              <InputField
                label="Evidence Description (Optional · Text Only)"
                multiline
                placeholder="Describe handover proof or observed damage (no file is uploaded to app storage)..."
                value={evidenceDescription}
                onChangeText={setEvidenceDescription}
              />

              <InputField
                label="External Evidence URL (Optional)"
                placeholder="https://... (external link only — file is not stored by this app)"
                value={externalEvidenceUrl}
                onChangeText={setExternalEvidenceUrl}
                autoCapitalize="none"
                keyboardType="url"
              />

              <PrimaryButton
                title={diff === 0 && issueOverride === 'fully_matched' ? 'Confirm Receipt & Notify Sender' : 'Submit Discrepancy Report'}
                icon={diff === 0 && issueOverride === 'fully_matched' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                variant={diff === 0 && issueOverride === 'fully_matched' ? 'primary' : 'danger'}
                size="lg"
                onPress={handleSubmit}
              />
            </Card>
          </Screen>
        </KeyboardAvoidingView>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  topHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  bigHeader: {
    ...typography.h1,
  },
  subHeader: {
    ...typography.caption,
  },
  tabsRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  codeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.leafGreen,
  },
  etaText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  itemTitle: {
    ...typography.h3,
    fontSize: 16,
    marginTop: 6,
  },
  metaText: {
    ...typography.caption,
    marginTop: 3,
    lineHeight: 18,
  },
  routeLine: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.darkGreen,
    marginTop: 4,
  },
  secHeading: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: spacing.sm,
  },
  matchGrid: {
    flexDirection: 'row',
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  matchBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  matchLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  matchNum: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.darkGreen,
    marginTop: 2,
  },
  matchResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: spacing.md,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  matchResultText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  mismatchInline: {
    color: colors.error,
    fontWeight: '700',
    fontSize: 13,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  capturedThumb: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    backgroundColor: colors.ivoryDeep,
    marginTop: 6,
  },
  dscBox: {
    backgroundColor: colors.errorBg,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.xs,
  },
  dscSub: {
    fontSize: 11.5,
    color: colors.error,
    fontWeight: '600',
    marginTop: 4,
  },
  timelineRow: {
    flexDirection: 'row',
    minHeight: 62,
  },
  timelineRail: {
    width: 22,
    alignItems: 'center',
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  timelineLine: {
    flex: 1,
    width: 2,
    backgroundColor: colors.borderStrong,
    marginVertical: 2,
  },
  timelineContent: {
    flex: 1,
    paddingBottom: spacing.md,
    paddingLeft: spacing.xs,
  },
  timelineTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
    flex: 1,
  },
  timelineDate: {
    fontSize: 11,
    color: colors.textMuted,
  },
  timelineLoc: {
    fontSize: 11.5,
    color: colors.leafGreen,
    fontWeight: '600',
    marginTop: 2,
  },
  timelineNote: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginTop: 3,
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
});
