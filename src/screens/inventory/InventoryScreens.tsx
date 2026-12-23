import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../store/useAppStore';
import { InventoryItem } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { computeAvailableStock, formatQty, formatTimeAgo } from '../../utils/format';
import { validatePositiveNumber } from '../../utils/validation';
import { HelpIcon } from '../../components/app-guide/ContextualHelp';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  DemoBanner,
  EmptyState,
  InputField,
  PrimaryButton,
  ProgressBar,
  Screen,
} from '../../components/common/UI';

type InvTab = 'overview' | 'available' | 'reserved' | 'incoming' | 'outgoing' | 'history' | 'warehouses';

export function InventoryScreen({ navigation }: any) {
  const inventory = useAppStore((s) => s.inventory);
  const movements = useAppStore((s) => s.stockMovements);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const addStock = useAppStore((s) => s.addStock);

  const [tab, setTab] = useState<InvTab>('overview');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [addQty, setAddQty] = useState('');
  const [addBatch, setAddBatch] = useState('');
  const [addNote, setAddNote] = useState('');
  const [addErr, setAddErr] = useState<string | undefined>();

  const myInventory = useMemo(
    () => inventory.filter((i) => i.businessId === currentBiz?.id),
    [inventory, currentBiz?.id]
  );
  const myMovements = useMemo(
    () => movements.filter((m) => m.businessId === currentBiz?.id),
    [movements, currentBiz?.id]
  );

  const totalPhysical = myInventory.reduce((a, i) => a + i.physicalStock, 0);
  const totalReserved = myInventory.reduce((a, i) => a + i.reservedStock, 0);
  const totalAvailable = computeAvailableStock(totalPhysical, totalReserved);

  const handleAddStock = () => {
    if (!selectedItem) return;
    const err = validatePositiveNumber(addQty, 'Quantity to add');
    if (err) {
      setAddErr(err);
      return;
    }
    const res = addStock(selectedItem.id, Number(addQty), addNote, addBatch.trim() || undefined);
    if (!res.ok) {
      setAddErr(res.error);
      return;
    }
    Alert.alert(
      'Stock Added',
      `Added ${addQty} ${selectedItem.unit} to ${selectedItem.productName}. Available stock recalculated automatically.`
    );
    setSelectedItem(null);
    setAddQty('');
    setAddBatch('');
    setAddNote('');
    setAddErr(undefined);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Inventory Management"
          subtitle="Available = Physical − Reserved"
          onBack={() => navigation.goBack()}
          right={<HelpIcon topic="reservedStock" />}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={{ flexGrow: 0 }}
        >
          {(
            [
              { k: 'overview', l: 'Overview' },
              { k: 'available', l: 'Available' },
              { k: 'reserved', l: 'Reserved' },
              { k: 'incoming', l: 'Incoming' },
              { k: 'outgoing', l: 'Outgoing' },
              { k: 'warehouses', l: 'By Warehouse' },
              { k: 'history', l: 'Movement History' },
            ] as { k: InvTab; l: string }[]
          ).map((t) => (
            <Chip key={t.k} label={t.l} selected={tab === t.k} onPress={() => setTab(t.k)} />
          ))}
        </ScrollView>

        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.xs }}>
          {/* Formula Summary Card */}
          <Card style={styles.formulaCard}>
            <Text style={styles.formulaLabel}>LIVE INVENTORY EQUATION (ALL OWN SKUS)</Text>
            <View style={styles.eqRow}>
              <View style={styles.eqBox}>
                <Text style={styles.eqNum}>{totalPhysical.toLocaleString('en-IN')}</Text>
                <Text style={styles.eqSub}>Physical</Text>
              </View>
              <Text style={styles.eqOp}>−</Text>
              <View style={styles.eqBox}>
                <Text style={[styles.eqNum, { color: colors.warning }]}>
                  {totalReserved.toLocaleString('en-IN')}
                </Text>
                <Text style={styles.eqSub}>Reserved</Text>
              </View>
              <Text style={styles.eqOp}>=</Text>
              <View style={styles.eqBox}>
                <Text style={[styles.eqNum, { color: colors.leafGreen }]}>
                  {totalAvailable.toLocaleString('en-IN')}
                </Text>
                <Text style={styles.eqSub}>Available</Text>
              </View>
            </View>
          </Card>

          {tab === 'history' ? (
            myMovements.length === 0 ? (
              <EmptyState
                icon="time-outline"
                title="No movements recorded"
                message="Adding stock or confirming orders logs every change here."
              />
            ) : (
              myMovements.map((mov) => (
                <Card key={mov.id}>
                  <View style={styles.rowBetween}>
                    <Badge
                      label={mov.type.replace(/_/g, ' ').toUpperCase()}
                      tone={
                        mov.type === 'stock_added' || mov.type === 'received'
                          ? 'success'
                          : mov.type === 'reserved'
                          ? 'warning'
                          : 'info'
                      }
                    />
                    <Text style={styles.timeText}>{formatTimeAgo(mov.timestamp)}</Text>
                  </View>
                  <Text style={styles.itemTitle}>{mov.productName}</Text>
                  <Text style={styles.metaText}>{mov.note}</Text>
                  <Text style={styles.eqInline}>
                    Physical: {mov.previousPhysical} → {mov.newPhysical} {mov.unit} | Reserved: {mov.previousReserved} → {mov.newReserved} {mov.unit}
                  </Text>
                </Card>
              ))
            )
          ) : (
            <>
              {myInventory.length === 0 ? (
                <EmptyState
                  icon="file-tray-stacked-outline"
                  title="No inventory SKUs yet"
                  message="Publish a product listing to begin tracking Physical, Reserved, and Available stock."
                  actionTitle="Add Listing"
                  onAction={() => navigation.navigate('AddEditListing')}
                />
              ) : (
                myInventory
                  .filter((i) => {
                    const avail = computeAvailableStock(i.physicalStock, i.reservedStock);
                    if (tab === 'available') return avail > 0;
                    if (tab === 'reserved') return i.reservedStock > 0;
                    if (tab === 'incoming') return i.incomingStock > 0;
                    if (tab === 'outgoing') return i.outgoingStock > 0;
                    return true;
                  })
                  .map((item) => {
                    const avail = computeAvailableStock(item.physicalStock, item.reservedStock);
                    const isLow = avail < item.reorderLevel;
                    const reservedPct =
                      item.physicalStock > 0 ? (item.reservedStock / item.physicalStock) * 100 : 0;

                    return (
                      <Card key={item.id}>
                        <View style={styles.rowBetween}>
                          <Badge
                            label={isLow ? 'Low Stock Risk' : item.sku}
                            tone={isLow ? 'error' : 'brand'}
                          />
                          <Text style={styles.whTag}>{item.warehouseName}</Text>
                        </View>
                        <Text style={styles.itemTitle}>{item.productName}</Text>

                        <View style={styles.threeCol}>
                          <View style={styles.colBox}>
                            <Text style={styles.colLabel}>PHYSICAL</Text>
                            <Text style={styles.colVal}>{formatQty(item.physicalStock, item.unit)}</Text>
                          </View>
                          <View style={styles.colBox}>
                            <Text style={styles.colLabel}>RESERVED</Text>
                            <Text style={[styles.colVal, { color: colors.warning }]}>
                              {formatQty(item.reservedStock, item.unit)}
                            </Text>
                          </View>
                          <View style={styles.colBox}>
                            <Text style={styles.colLabel}>AVAILABLE</Text>
                            <Text style={[styles.colVal, { color: colors.leafGreen }]}>
                              {formatQty(avail, item.unit)}
                            </Text>
                          </View>
                        </View>

                        <View style={{ marginVertical: spacing.sm }}>
                          <Text style={styles.metaText}>
                            Reserved ratio: {Math.round(reservedPct)}% · Incoming: {formatQty(item.incomingStock, item.unit)} · Outgoing: {formatQty(item.outgoingStock, item.unit)}
                          </Text>
                          <View style={{ marginTop: 4 }}>
                            <ProgressBar
                              percent={reservedPct}
                              color={isLow ? colors.error : colors.leafGreen}
                            />
                          </View>
                        </View>

                        {/* Batch preview */}
                        {item.batches.length > 0 && (
                          <View style={styles.batchBox}>
                            <Text style={styles.batchHead}>Batches ({item.batches.length})</Text>
                            {item.batches.slice(0, 2).map((b) => (
                              <Text key={b.id} style={styles.batchLine}>
                                • {b.batchCode}: {formatQty(b.quantity, b.unit)} ({b.qualityGrade})
                              </Text>
                            ))}
                          </View>
                        )}

                        <PrimaryButton
                          title="Add Stock"
                          icon="add-circle-outline"
                          size="sm"
                          onPress={() => {
                            setSelectedItem(item);
                            setAddErr(undefined);
                          }}
                          style={{ marginTop: spacing.sm }}
                        />
                      </Card>
                    );
                  })
              )}
            </>
          )}
        </Screen>
      </Screen>

      {/* Add Stock Modal */}
      <Modal
        visible={Boolean(selectedItem)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedItem(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setSelectedItem(null)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Add Stock</Text>
            <Text style={styles.metaText}>
              {selectedItem?.productName} · Current Physical:{' '}
              {selectedItem ? formatQty(selectedItem.physicalStock, selectedItem.unit) : ''}
            </Text>
            <DemoBanner
              text="Adding stock increases Physical Stock rather than overwriting it, and immediately updates Marketplace availability."
              style={{ marginVertical: spacing.md }}
            />
            <InputField
              label={`Quantity to Add (${selectedItem?.unit || ''})`}
              required
              keyboardType="numeric"
              placeholder="e.g. 500"
              value={addQty}
              onChangeText={(t) => { setAddQty(t); setAddErr(undefined); }}
              error={addErr}
            />
            <InputField
              label="Batch / Lot Code (Optional)"
              placeholder="e.g. KV-26-12C"
              value={addBatch}
              onChangeText={setAddBatch}
            />
            <InputField
              label="Movement Note"
              placeholder="Production output, supplier receipt..."
              value={addNote}
              onChangeText={setAddNote}
            />
            <View style={styles.row2}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setSelectedItem(null)} style={{ flex: 1 }} />
              <PrimaryButton title="Add to Stock" icon="checkmark-outline" onPress={handleAddStock} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  tabsRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  formulaCard: {
    backgroundColor: colors.white,
    borderColor: colors.sage,
  },
  formulaLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  eqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  eqBox: {
    alignItems: 'center',
    flex: 1,
  },
  eqNum: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  eqSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  eqOp: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textMuted,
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
  whTag: {
    fontSize: 11.5,
    color: colors.textMuted,
    flexShrink: 1,
  },
  itemTitle: {
    ...typography.h3,
    fontSize: 15.5,
    marginTop: 6,
  },
  threeCol: {
    flexDirection: 'row',
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  colBox: {
    flex: 1,
    alignItems: 'center',
  },
  colLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textMuted,
  },
  colVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.darkGreen,
    marginTop: 2,
  },
  metaText: {
    ...typography.caption,
    marginTop: 2,
  },
  timeText: {
    fontSize: 11,
    color: colors.textMuted,
  },
  eqInline: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.leafGreen,
    marginTop: 6,
  },
  batchBox: {
    backgroundColor: colors.ivory,
    padding: spacing.sm,
    borderRadius: radius.sm,
    marginTop: 4,
  },
  batchHead: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.darkGreen,
    marginBottom: 2,
  },
  batchLine: {
    fontSize: 11.5,
    color: colors.textSecondary,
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
});
