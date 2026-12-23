import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ROLE_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { StakeholderRole } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { formatINR, formatQty } from '../../utils/format';
import {
  Badge,
  Card,
  Chip,
  EmptyState,
  InputField,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

type ExploreSegment = 'products' | StakeholderRole;
type SortKey = 'price_asc' | 'price_desc' | 'qty_desc' | 'dispatch_asc';

const SEGMENTS: { key: ExploreSegment; label: string }[] = [
  { key: 'products', label: 'All Products' },
  { key: 'supplier', label: 'Suppliers' },
  { key: 'manufacturer', label: 'Manufacturers' },
  { key: 'buyer', label: 'Buyers' },
  { key: 'transporter', label: 'Transporters' },
  { key: 'warehouse_operator', label: 'Warehouses' },
  { key: 'wholesaler', label: 'Wholesalers' },
  { key: 'retailer', label: 'Retailers' },
];

export function MarketplaceScreen({ navigation }: any) {
  const listings = useAppStore((s) => s.listings);
  const businesses = useAppStore((s) => s.businesses);
  const transporters = useAppStore((s) => s.transporters);
  const warehouses = useAppStore((s) => s.warehouses);
  const currentUser = useAppStore((s) => s.currentUser);

  const [segment, setSegment] = useState<ExploreSegment>('products');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('price_asc');
  const [filterOpen, setFilterOpen] = useState(false);

  // Filters
  const [locationFilter, setLocationFilter] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minQty, setMinQty] = useState('');
  const [maxMoq, setMaxMoq] = useState('');
  const [maxDispatch, setMaxDispatch] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(true);

  const q = search.trim().toLowerCase();

  const filteredListings = useMemo(() => {
    const loc = locationFilter.trim().toLowerCase();
    const mp = Number(maxPrice);
    const mq = Number(minQty);
    const mm = Number(maxMoq);
    const md = Number(maxDispatch);

    const list = listings.filter((item) => {
      if (onlyAvailable && item.availableQuantity <= 0) return false;
      if (q) {
        const hay = `${item.name} ${item.businessName} ${item.category} ${item.locationCity} ${item.locationState} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (loc && !`${item.locationCity} ${item.locationState}`.toLowerCase().includes(loc)) return false;
      if (maxPrice && !Number.isNaN(mp) && item.pricePerUnit > mp) return false;
      if (minQty && !Number.isNaN(mq) && item.availableQuantity < mq) return false;
      if (maxMoq && !Number.isNaN(mm) && item.moq > mm) return false;
      if (maxDispatch && !Number.isNaN(md) && item.dispatchTimeDays > md) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.pricePerUnit - b.pricePerUnit;
      if (sortBy === 'price_desc') return b.pricePerUnit - a.pricePerUnit;
      if (sortBy === 'qty_desc') return b.availableQuantity - a.availableQuantity;
      return a.dispatchTimeDays - b.dispatchTimeDays;
    });
  }, [listings, q, locationFilter, maxPrice, minQty, maxMoq, maxDispatch, onlyAvailable, sortBy]);

  const filteredBusinesses = useMemo(() => {
    if (segment === 'products') return [];
    return businesses.filter((b) => {
      if (!b.roles.includes(segment)) return false;
      if (q) {
        const hay = `${b.name} ${b.city} ${b.state} ${b.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (locationFilter.trim()) {
        const loc = locationFilter.trim().toLowerCase();
        if (!`${b.city} ${b.state}`.toLowerCase().includes(loc)) return false;
      }
      return true;
    });
  }, [businesses, segment, q, locationFilter]);

  const activeFilterCount = [locationFilter, maxPrice, minQty, maxMoq, maxDispatch].filter(Boolean).length;

  const clearFilters = () => {
    setLocationFilter('');
    setMaxPrice('');
    setMinQty('');
    setMaxMoq('');
    setMaxDispatch('');
    setOnlyAvailable(true);
  };

  return (
    <Screen edges={['top']}>
      {/* Top Bar */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.title}>Marketplace</Text>
          <Text style={styles.subtitle}>Discover verified stakeholders, products & services</Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => navigation.navigate('AddEditListing')}
        >
          <Ionicons name="add" size={20} color={colors.white} />
          <Text style={styles.addBtnText}>List</Text>
        </TouchableOpacity>
      </View>

      {/* Search + Filter */}
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder='Search e.g. "cotton", yarn, city...'
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity
          style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
          onPress={() => setFilterOpen(true)}
        >
          <Ionicons
            name="options-outline"
            size={20}
            color={activeFilterCount > 0 ? colors.white : colors.darkGreen}
          />
          {activeFilterCount > 0 ? (
            <Text style={styles.filterBadge}>{activeFilterCount}</Text>
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Category Scroll */}
      <View style={styles.segWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segScroll}>
          {SEGMENTS.map((seg) => (
            <Chip
              key={seg.key}
              label={seg.label}
              selected={segment === seg.key}
              onPress={() => setSegment(seg.key)}
            />
          ))}
        </ScrollView>
      </View>

      {/* Sort Row for Products */}
      {segment === 'products' && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sortScroll}
          style={{ flexGrow: 0, marginBottom: spacing.sm }}
        >
          {(
            [
              { key: 'price_asc', label: 'Price: Low → High' },
              { key: 'price_desc', label: 'Price: High → Low' },
              { key: 'qty_desc', label: 'Highest Availability' },
              { key: 'dispatch_asc', label: 'Fastest Dispatch' },
            ] as { key: SortKey; label: string }[]
          ).map((s) => (
            <TouchableOpacity
              key={s.key}
              onPress={() => setSortBy(s.key)}
              style={[styles.sortPill, sortBy === s.key && styles.sortPillActive]}
            >
              <Text style={[styles.sortText, sortBy === s.key && styles.sortTextActive]}>
                {s.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Content */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {segment === 'products' ? (
          filteredListings.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title="No matching listings"
              message="Try clearing filters or searching another material such as cotton, yarn, or dye."
              actionTitle="Reset Filters"
              onAction={() => {
                setSearch('');
                clearFilters();
              }}
            />
          ) : (
            filteredListings.map((item) => {
              const isOwner = item.businessId === currentUser?.businessId;
              return (
                <Card
                  key={item.id}
                  style={styles.listingCard}
                  onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
                >
                  <View style={styles.cardTop}>
                    <Badge label={item.category} tone="brand" />
                    <Badge
                      label={isOwner ? 'Your Listing' : item.availableQuantity > 0 ? 'In Stock' : 'Out of Stock'}
                      tone={isOwner ? 'info' : item.availableQuantity > 0 ? 'success' : 'error'}
                    />
                  </View>

                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.bizLine}>
                    <Ionicons name="business-outline" size={12} color={colors.textMuted} /> {item.businessName}
                  </Text>
                  <Text style={styles.itemDesc} numberOfLines={2}>
                    {item.description}
                  </Text>

                  <View style={styles.metaGrid}>
                    <View style={styles.metaBox}>
                      <Text style={styles.metaLabel}>PRICE</Text>
                      <Text style={styles.metaVal}>
                        {formatINR(item.pricePerUnit)}/{item.unit}
                      </Text>
                    </View>
                    <View style={styles.metaBox}>
                      <Text style={styles.metaLabel}>AVAILABLE</Text>
                      <Text style={styles.metaVal}>{formatQty(item.availableQuantity, item.unit)}</Text>
                    </View>
                    <View style={styles.metaBox}>
                      <Text style={styles.metaLabel}>MOQ</Text>
                      <Text style={styles.metaVal}>{formatQty(item.moq, item.unit)}</Text>
                    </View>
                    <View style={styles.metaBox}>
                      <Text style={styles.metaLabel}>DISPATCH</Text>
                      <Text style={styles.metaVal}>{item.dispatchTimeDays} days</Text>
                    </View>
                  </View>

                  <View style={styles.cardBottom}>
                    <Text style={styles.locText}>
                      <Ionicons name="location-outline" size={13} color={colors.textMuted} /> {item.locationCity}, {item.locationState}
                    </Text>
                    <View style={styles.cardActions}>
                      {isOwner ? (
                        <PrimaryButton
                          title="Edit"
                          size="sm"
                          variant="outline"
                          onPress={() => navigation.navigate('AddEditListing', { listingId: item.id })}
                        />
                      ) : (
                        <>
                          <PrimaryButton
                            title="Profile"
                            size="sm"
                            variant="secondary"
                            onPress={() => navigation.navigate('BusinessProfile', { businessId: item.businessId })}
                          />
                          <PrimaryButton
                            title="Order"
                            size="sm"
                            onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
                          />
                        </>
                      )}
                    </View>
                  </View>
                </Card>
              );
            })
          )
        ) : segment === 'transporter' ? (
          transporters.map((trn) => (
            <Card
              key={trn.id}
              style={styles.listingCard}
              onPress={() => navigation.navigate('TransporterDetail', { transporterId: trn.id })}
            >
              <View style={styles.cardTop}>
                <Badge label="Transporter" tone="info" icon="bus-outline" />
                <Text style={styles.locText}>{trn.headquartersCity}, {trn.state}</Text>
              </View>
              <Text style={styles.itemName}>{trn.businessName}</Text>
              <Text style={styles.itemDesc} numberOfLines={2}>{trn.description}</Text>
              <Text style={styles.subInfo}>
                Service Areas: {trn.serviceAreas.slice(0, 4).join(', ')}
              </Text>
              <Text style={styles.subInfo}>
                Vehicles: {trn.vehicles.length} listed · From ₹{Math.min(...trn.vehicles.map((v) => v.pricePerKm))}/km
              </Text>
              <View style={[styles.cardActions, { marginTop: spacing.md }]}>
                <PrimaryButton
                  title="View Fleet & Pricing"
                  size="sm"
                  style={{ flex: 1 }}
                  onPress={() => navigation.navigate('TransporterDetail', { transporterId: trn.id })}
                />
              </View>
            </Card>
          ))
        ) : segment === 'warehouse_operator' ? (
          warehouses.map((wh) => {
            const pct = Math.round((wh.usedCapacityTonnes / Math.max(1, wh.totalCapacityTonnes)) * 100);
            return (
              <Card
                key={wh.id}
                style={styles.listingCard}
                onPress={() => navigation.navigate('WarehouseDetail', { warehouseId: wh.id })}
              >
                <View style={styles.cardTop}>
                  <Badge label={wh.storageType} tone="brand" icon="business-outline" />
                  <Text style={styles.locText}>{wh.city}, {wh.state}</Text>
                </View>
                <Text style={styles.itemName}>{wh.name}</Text>
                <Text style={styles.bizLine}>{wh.operatorName}</Text>
                <Text style={styles.subInfo}>
                  Available Capacity: {wh.availableCapacityTonnes} / {wh.totalCapacityTonnes} tonnes ({pct}% used)
                </Text>
                <PrimaryButton
                  title="View Warehouse Details"
                  size="sm"
                  variant="secondary"
                  style={{ marginTop: spacing.md }}
                  onPress={() => navigation.navigate('WarehouseDetail', { warehouseId: wh.id })}
                />
              </Card>
            );
          })
        ) : filteredBusinesses.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No businesses found"
            message="No stakeholders match your current search or location filter."
          />
        ) : (
          filteredBusinesses.map((biz) => {
            const bizListings = listings.filter((l) => l.businessId === biz.id);
            return (
              <Card
                key={biz.id}
                style={styles.listingCard}
                onPress={() => navigation.navigate('BusinessProfile', { businessId: biz.id })}
              >
                <View style={styles.cardTop}>
                  <Badge label={ROLE_META[segment].shortLabel} tone="brand" />
                  <Text style={styles.locText}>{biz.city}, {biz.state}</Text>
                </View>
                <Text style={styles.itemName}>{biz.name}</Text>
                <Text style={styles.itemDesc} numberOfLines={2}>{biz.description}</Text>
                <Text style={styles.subInfo}>
                  Contact: {biz.contactPerson} · {biz.phone}
                </Text>
                {bizListings.length > 0 ? (
                  <Text style={styles.subInfo}>
                    {bizListings.length} active product listing{bizListings.length > 1 ? 's' : ''}
                  </Text>
                ) : null}
                <View style={[styles.cardActions, { marginTop: spacing.md }]}>
                  <PrimaryButton
                    title="View Profile"
                    size="sm"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => navigation.navigate('BusinessProfile', { businessId: biz.id })}
                  />
                  <PrimaryButton
                    title="Send Enquiry"
                    size="sm"
                    style={{ flex: 1 }}
                    onPress={() => navigation.navigate('BusinessProfile', { businessId: biz.id, openEnquiry: true })}
                  />
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Filter Modal */}
      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setFilterOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Filter Marketplace</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              <InputField
                label="Location (City or State)"
                placeholder="e.g. Surat, Gujarat, Pune"
                value={locationFilter}
                onChangeText={setLocationFilter}
              />
              <View style={styles.row2}>
                <InputField
                  label="Max Price (₹/unit)"
                  keyboardType="numeric"
                  placeholder="Any"
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                  containerStyle={{ flex: 1 }}
                />
                <InputField
                  label="Min Available Qty"
                  keyboardType="numeric"
                  placeholder="Any"
                  value={minQty}
                  onChangeText={setMinQty}
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <View style={styles.row2}>
                <InputField
                  label="Max MOQ"
                  keyboardType="numeric"
                  placeholder="Any"
                  value={maxMoq}
                  onChangeText={setMaxMoq}
                  containerStyle={{ flex: 1 }}
                />
                <InputField
                  label="Max Dispatch (Days)"
                  keyboardType="number-pad"
                  placeholder="Any"
                  value={maxDispatch}
                  onChangeText={setMaxDispatch}
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <TouchableOpacity
                onPress={() => setOnlyAvailable((v) => !v)}
                style={styles.availToggle}
              >
                <Ionicons
                  name={onlyAvailable ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={onlyAvailable ? colors.leafGreen : colors.textMuted}
                />
                <Text style={styles.availText}>Show in-stock listings only</Text>
              </TouchableOpacity>
            </ScrollView>
            <View style={styles.modalActions}>
              <PrimaryButton
                title="Clear All"
                variant="secondary"
                onPress={clearFilters}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                title="Apply Filters"
                onPress={() => setFilterOpen(false)}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  title: {
    ...typography.h1,
  },
  subtitle: {
    ...typography.caption,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.leafGreen,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  addBtnText: {
    color: colors.white,
    fontWeight: '600',
    fontSize: 13.5,
  },
  searchRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  filterBtnActive: {
    backgroundColor: colors.leafGreen,
    borderColor: colors.leafGreen,
  },
  filterBadge: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 2,
  },
  segWrap: {
    marginBottom: spacing.sm,
  },
  segScroll: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  sortScroll: {
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  sortPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.ivoryDeep,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sortPillActive: {
    backgroundColor: colors.darkGreen,
    borderColor: colors.darkGreen,
  },
  sortText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sortTextActive: {
    color: colors.white,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  listingCard: {
    padding: spacing.lg,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  itemName: {
    ...typography.h3,
    fontSize: 16,
  },
  bizLine: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.leafGreen,
    marginTop: 2,
  },
  itemDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 6,
  },
  subInfo: {
    ...typography.caption,
    marginTop: 4,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  metaBox: {
    width: '48%',
    paddingVertical: 3,
    paddingHorizontal: 6,
  },
  metaLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  metaVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.darkGreen,
    marginTop: 1,
  },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  locText: {
    fontSize: 12,
    color: colors.textMuted,
    flexShrink: 1,
  },
  cardActions: {
    flexDirection: 'row',
    gap: spacing.sm,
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
    marginBottom: spacing.md,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  availToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.sm,
  },
  availText: {
    ...typography.bodyMedium,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
});
