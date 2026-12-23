import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { estimateFreightCost } from '../../services/mockServices';
import { useAppStore } from '../../store/useAppStore';
import { Vehicle } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { formatINR, formatQty, todayIsoDate } from '../../utils/format';
import { DonutProgress } from '../../components/charts/SimpleCharts';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  EmptyState,
  InputField,
  KeyValueRow,
  PrimaryButton,
  ProgressBar,
  Screen,
} from '../../components/common/UI';

export function TransportersScreen({ navigation, route }: any) {
  const transporters = useAppStore((s) => s.transporters);
  const shipments = useAppStore((s) => s.shipments);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const respondToTransportAssignment = useAppStore((s) => s.respondToTransportAssignment);
  const [tab, setTab] = useState<'directory' | 'requests'>(route?.params?.tab || 'directory');
  const [selectedVehicleByShip, setSelectedVehicleByShip] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveRequests = shipments.filter(
    (s) => Boolean(s.transportStatus) || s.requestedTransporterBusinessId === currentBiz?.id
  );
  const myTrn = transporters.find((t) => t.businessId === currentBiz?.id) || transporters[0];

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Transporters & Fleet"
          subtitle="Partner-controlled pricing & delivery requests"
          onBack={() => navigation.goBack()}
        />
        <View style={styles.tabRow}>
          <Chip label="Directory" selected={tab === 'directory'} onPress={() => setTab('directory')} />
          <Chip label={`Requests (${liveRequests.length})`} selected={tab === 'requests'} onPress={() => setTab('requests')} />
        </View>
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.xs }}>
          {tab === 'directory' ? (
            transporters.length === 0 ? (
              <EmptyState icon="bus-outline" title="No transporters available" message="Configured transporters will appear here." />
            ) : (
              transporters.map((trn) => (
                <Card
                  key={trn.id}
                  onPress={() => navigation.navigate('TransporterDetail', { transporterId: trn.id })}
                >
                  <View style={styles.rowBetween}>
                    <Badge label={`${trn.vehicles.length} Vehicles`} tone="info" icon="bus-outline" />
                    <Text style={styles.metaText}>{trn.headquartersCity}, {trn.state}</Text>
                  </View>
                  <Text style={styles.title}>{trn.businessName}</Text>
                  <Text style={styles.metaText}>{trn.description}</Text>
                  <Text style={styles.serviceLine}>
                    Service Areas: {trn.serviceAreas.join(', ')}
                  </Text>
                  {trn.vehicles.length > 0 ? (
                    <View style={[styles.rowBetween, { marginTop: spacing.sm }]}>
                      <Text style={styles.priceText}>
                        From ₹{Math.min(...trn.vehicles.map((v) => v.pricePerKm))}/km · {trn.vehicles.map((v) => v.registrationNumber).join(', ')}
                      </Text>
                      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                    </View>
                  ) : null}
                </Card>
              ))
            )
          ) : liveRequests.length === 0 ? (
            <EmptyState
              icon="bus-outline"
              title="No transport requests yet"
              message="Transportation requests for confirmed orders will appear here."
            />
          ) : (
            liveRequests.map((sh) => {
              const isTransporterOwner = sh.requestedTransporterBusinessId === currentBiz?.id;
              const chosenVehId = selectedVehicleByShip[sh.id] || sh.vehicleId || myTrn?.vehicles[0]?.id || '';
              const statusTone =
                sh.transportStatus === 'accepted' || sh.transportStatus === 'delivered'
                  ? 'success'
                  : sh.transportStatus === 'declined'
                  ? 'error'
                  : 'warning';
              return (
                <Card
                  key={sh.id}
                  onPress={() => navigation.navigate('ShipmentDetail', { shipmentId: sh.id })}
                >
                  <View style={styles.rowBetween}>
                    <Badge label={(sh.transportStatus || sh.status).toUpperCase()} tone={statusTone} />
                    <Text style={styles.priceText}>{sh.orderNumber}</Text>
                  </View>
                  <Text style={styles.title}>{sh.productName}</Text>
                  <Text style={styles.metaText}>
                    Pickup: {sh.sourceName} ({sh.sourceCity}) → Drop: {sh.destinationName} ({sh.destinationCity})
                  </Text>
                  <Text style={styles.metaText}>
                    Qty: {formatQty(sh.quantity, sh.unit)}
                    {sh.totalWeight ? ` · Weight: ${sh.totalWeight} ${sh.weightUnit || 'kg'}` : ''}
                  </Text>
                  {sh.pickupDate ? (
                    <Text style={styles.metaText}>
                      Pickup: {sh.pickupDate} {sh.pickupTime ? `at ${sh.pickupTime}` : ''}
                    </Text>
                  ) : null}
                  {sh.vehicleLabel ? (
                    <Text style={styles.metaText}>Vehicle: {sh.vehicleLabel}</Text>
                  ) : null}

                  {isTransporterOwner && sh.transportStatus === 'requested' && myTrn ? (
                    <View style={{ marginTop: spacing.sm, gap: spacing.xs }}>
                      <Text style={styles.metaText}>Select Vehicle:</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {myTrn.vehicles.map((v) => (
                          <Chip
                            key={v.id}
                            label={`${v.registrationNumber} (${v.capacityValue} ${v.capacityUnit})`}
                            selected={chosenVehId === v.id}
                            onPress={() => setSelectedVehicleByShip((m) => ({ ...m, [sh.id]: v.id }))}
                          />
                        ))}
                      </View>
                      <View style={[styles.row2, { marginTop: spacing.sm }]}>
                        <PrimaryButton
                          title="Decline"
                          size="sm"
                          variant="secondary"
                          loading={busyId === sh.id}
                          onPress={async () => {
                            setBusyId(sh.id);
                            await respondToTransportAssignment({ shipmentId: sh.id, accept: false });
                            setBusyId(null);
                          }}
                          style={{ flex: 1 }}
                        />
                        <PrimaryButton
                          title="Accept Request"
                          size="sm"
                          loading={busyId === sh.id}
                          onPress={async () => {
                            const v = myTrn.vehicles.find((x) => x.id === chosenVehId) || myTrn.vehicles[0];
                            setBusyId(sh.id);
                            const r = await respondToTransportAssignment({
                              shipmentId: sh.id,
                              accept: true,
                              vehicleId: v?.id,
                              vehicleLabel: v ? `${v.registrationNumber} (${v.capacityValue} ${v.capacityUnit})` : undefined,
                              vehicleType: v?.vehicleType,
                              vehicleNumber: v?.registrationNumber,
                            });
                            setBusyId(null);
                            if (!r.ok) Alert.alert('Error', r.error);
                            else Alert.alert('Accepted', `Assigned ${v?.registrationNumber}. Wait for supplier dispatch & bill.`);
                          }}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </View>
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

export function TransporterDetailScreen({ navigation, route }: any) {
  const transporterId = route?.params?.transporterId;
  const trn = useAppStore((s) => s.transporters.find((t) => t.id === transporterId));
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const sendTransportRequest = useAppStore((s) => s.sendTransportRequest);

  const [selectedVeh, setSelectedVeh] = useState<Vehicle | null>(null);
  const [pickup, setPickup] = useState(currentBiz?.city || 'Rajkot');
  const [drop, setDrop] = useState('Surat');
  const [distance, setDistance] = useState('445');
  const [productName, setProductName] = useState('Shankar-6 Organic Raw Cotton');
  const [qty, setQty] = useState('500');

  if (!trn) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Transporter Profile" onBack={() => navigation.goBack()} />
        <EmptyState icon="bus-outline" title="Not found" message="Transporter profile unavailable." />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title={trn.businessName} subtitle={trn.headquartersCity} onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md }}>
          <Card>
            <Text style={styles.metaText}>{trn.description}</Text>
            <KeyValueRow label="Contact" value={trn.contactPerson} />
            <KeyValueRow label="Phone" value={trn.phone} />
            <KeyValueRow label="Email" value={trn.email} />
            <KeyValueRow label="Hours" value={trn.operatingHours} />
            <KeyValueRow label="Completed Trips" value={String(trn.completedTripsCount)} />
            <KeyValueRow label="Service Areas" value={trn.serviceAreas.join(', ')} />
          </Card>

          <Text style={styles.secHeading}>Available Vehicles & Pricing</Text>
          {trn.vehicles.map((v) => (
            <Card key={v.id}>
              <View style={styles.rowBetween}>
                <Badge label={v.vehicleType} tone="brand" />
                <Badge label={v.available ? 'Available' : 'On Trip'} tone={v.available ? 'success' : 'warning'} />
              </View>
              <Text style={styles.title}>{v.registrationNumber}</Text>
              <KeyValueRow label="Capacity" value={`${v.capacityValue} ${v.capacityUnit}`} />
              <KeyValueRow label="Rate per km" value={`${formatINR(v.pricePerKm)} / km`} />
              <KeyValueRow label="Flat Trip Charge" value={formatINR(v.flatTripCharge)} />
              <KeyValueRow label="Est. Delivery" value={`${v.estimatedDeliveryDays} day(s)`} />
              <KeyValueRow label="Current City" value={v.currentCity} />
              <Text style={styles.noteText}>{v.additionalChargesNote}</Text>
              <PrimaryButton
                title="Request This Vehicle"
                size="sm"
                icon="send-outline"
                disabled={!v.available}
                onPress={() => setSelectedVeh(v)}
                style={{ marginTop: spacing.sm }}
              />
            </Card>
          ))}
        </Screen>
      </Screen>

      <Modal visible={Boolean(selectedVeh)} transparent animationType="slide" onRequestClose={() => setSelectedVeh(null)}>
        <Pressable style={styles.modalOverlay} onPress={() => setSelectedVeh(null)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Send Transport Request</Text>
            <Text style={styles.metaText}>
              {selectedVeh?.vehicleType} · {selectedVeh?.registrationNumber}
            </Text>
            <InputField label="Product" value={productName} onChangeText={setProductName} containerStyle={{ marginTop: spacing.sm }} />
            <View style={styles.row2}>
              <InputField label="Pickup City" value={pickup} onChangeText={setPickup} containerStyle={{ flex: 1 }} />
              <InputField label="Drop City" value={drop} onChangeText={setDrop} containerStyle={{ flex: 1 }} />
            </View>
            <View style={styles.row2}>
              <InputField label="Distance (km)" keyboardType="number-pad" value={distance} onChangeText={setDistance} containerStyle={{ flex: 1 }} />
              <InputField label="Quantity (kg)" keyboardType="numeric" value={qty} onChangeText={setQty} containerStyle={{ flex: 1 }} />
            </View>
            {selectedVeh ? (
              <Text style={styles.estBox}>
                Estimated Freight:{' '}
                {formatINR(estimateFreightCost(Number(distance) || 200, selectedVeh.pricePerKm, selectedVeh.flatTripCharge))}
              </Text>
            ) : null}
            <View style={styles.row2}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setSelectedVeh(null)} style={{ flex: 1 }} />
              <PrimaryButton
                title="Send Request"
                onPress={() => {
                  if (!selectedVeh || !currentBiz) return;
                  const dist = Number(distance) || 200;
                  sendTransportRequest({
                    requesterBusinessId: currentBiz.id,
                    requesterName: currentBiz.name,
                    transporterId: trn.id,
                    transporterName: trn.businessName,
                    vehicleId: selectedVeh.id,
                    vehicleType: selectedVeh.vehicleType,
                    productName,
                    quantity: Number(qty) || 100,
                    unit: 'kg',
                    pickupLocation: pickup,
                    dropLocation: drop,
                    distanceKm: dist,
                    quotedPrice: estimateFreightCost(dist, selectedVeh.pricePerKm, selectedVeh.flatTripCharge),
                    pickupDate: todayIsoDate(),
                  });
                  setSelectedVeh(null);
                  Alert.alert('Request Sent', `${trn.businessName} will review your pickup request (simulated).`);
                }}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function WarehousesScreen({ navigation }: any) {
  const warehouses = useAppStore((s) => s.warehouses);

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Warehouses"
          subtitle="Storage capacity, utilisation & handovers"
          onBack={() => navigation.goBack()}
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md }}>
          {warehouses.map((wh) => {
            const pct = Math.round((wh.usedCapacityTonnes / Math.max(1, wh.totalCapacityTonnes)) * 100);
            return (
              <Card
                key={wh.id}
                onPress={() => navigation.navigate('WarehouseDetail', { warehouseId: wh.id })}
              >
                <View style={styles.whRow}>
                  <DonutProgress
                    percent={pct}
                    color={pct > 80 ? colors.warning : colors.leafGreen}
                    label="USED"
                  />
                  <View style={{ flex: 1 }}>
                    <Badge label={wh.storageType} tone="brand" />
                    <Text style={styles.title}>{wh.name}</Text>
                    <Text style={styles.metaText}>{wh.city}, {wh.state}</Text>
                    <Text style={styles.metaText}>
                      Available: {wh.availableCapacityTonnes} / {wh.totalCapacityTonnes} tonnes
                    </Text>
                    <Text style={styles.serviceLine}>
                      {wh.incomingCount} incoming · {wh.outgoingCount} outgoing
                    </Text>
                  </View>
                </View>
              </Card>
            );
          })}
        </Screen>
      </Screen>
    </View>
  );
}

export function WarehouseDetailScreen({ navigation, route }: any) {
  const warehouseId = route?.params?.warehouseId;
  const wh = useAppStore((s) => s.warehouses.find((w) => w.id === warehouseId));
  const inventory = useAppStore((s) => s.inventory.filter((i) => i.warehouseId === warehouseId));

  if (!wh) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Warehouse Profile" onBack={() => navigation.goBack()} />
        <EmptyState icon="business-outline" title="Not found" message="Warehouse unavailable." />
      </Screen>
    );
  }

  const pct = Math.round((wh.usedCapacityTonnes / Math.max(1, wh.totalCapacityTonnes)) * 100);

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title={wh.name} subtitle={`${wh.city}, ${wh.state}`} onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md }}>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.secHeading}>Capacity Utilisation</Text>
              <Badge label={`${pct}% Occupied`} tone={pct > 80 ? 'warning' : 'success'} />
            </View>
            <ProgressBar percent={pct} height={12} color={pct > 80 ? colors.warning : colors.leafGreen} />
            <View style={{ marginTop: spacing.md }}>
              <KeyValueRow label="Operator" value={wh.operatorName} />
              <KeyValueRow label="Storage Type" value={wh.storageType} />
              <KeyValueRow label="Total Capacity" value={`${wh.totalCapacityTonnes} tonnes`} />
              <KeyValueRow label="Available Capacity" value={`${wh.availableCapacityTonnes} tonnes`} />
              <KeyValueRow label="Address" value={wh.address} />
              <KeyValueRow label="Phone" value={wh.phone} />
              <KeyValueRow label="Email" value={wh.email} />
              <KeyValueRow label="Operating Hours" value={wh.operatingHours} />
            </View>
          </Card>

          <Card>
            <Text style={styles.secHeading}>Stored Inventory ({inventory.length} SKUs)</Text>
            {inventory.length === 0 ? (
              <Text style={styles.metaText}>No SKU lots linked in demo snapshot for this warehouse.</Text>
            ) : (
              inventory.map((i) => (
                <View key={i.id} style={styles.storedRow}>
                  <Text style={styles.storedTitle}>{i.productName}</Text>
                  <Text style={styles.metaText}>
                    Physical: {formatQty(i.physicalStock, i.unit)} · Reserved: {formatQty(i.reservedStock, i.unit)}
                  </Text>
                </View>
              ))
            )}
          </Card>

          <PrimaryButton
            title="Start Warehouse Transfer"
            icon="swap-horizontal-outline"
            onPress={() => navigation.navigate('JourneyTab')}
          />
        </Screen>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  tabRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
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
    marginTop: spacing.sm,
  },
  title: {
    ...typography.h3,
    fontSize: 16,
    marginTop: 6,
  },
  metaText: {
    ...typography.caption,
    marginTop: 2,
    lineHeight: 18,
  },
  serviceLine: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.leafGreen,
    marginTop: 4,
  },
  priceText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  secHeading: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: spacing.xs,
  },
  noteText: {
    fontSize: 11.5,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: 4,
  },
  whRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  storedRow: {
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  storedTitle: {
    ...typography.bodySemiBold,
    fontSize: 14,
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
  },
  estBox: {
    backgroundColor: colors.lightSage,
    padding: spacing.md,
    borderRadius: radius.md,
    fontWeight: '700',
    color: colors.darkGreen,
    textAlign: 'center',
    marginVertical: spacing.xs,
  },
});
