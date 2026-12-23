import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MEASUREMENT_UNITS, PRODUCT_CATEGORIES, ROLE_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { MeasurementUnit, ProductCategory } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { formatINR, formatQty, todayIsoDate } from '../../utils/format';
import { ListingFormValues, validateListingForm } from '../../utils/validation';
import { HelpIcon } from '../../components/app-guide/ContextualHelp';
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
  Screen,
} from '../../components/common/UI';

export function ListingDetailScreen({ navigation, route }: any) {
  const listingId = route?.params?.listingId;
  const listing = useAppStore((s) => s.listings.find((l) => l.id === listingId));
  const currentUser = useAppStore((s) => s.currentUser);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const createOrder = useAppStore((s) => s.createOrder);
  const sendEnquiry = useAppStore((s) => s.sendEnquiry);

  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enquiryMsg, setEnquiryMsg] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);

  if (!listing) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Listing Details" onBack={() => navigation.goBack()} />
        <EmptyState icon="alert-circle-outline" title="Listing not found" message="This product may have been removed." />
      </Screen>
    );
  }

  const isOwner = listing.businessId === currentUser?.businessId;

  const handlePlaceOrder = async () => {
    if (!currentBiz) {
      Alert.alert(
        'Business Profile Syncing',
        'Your business profile is still loading from Firebase. Please wait a moment and try again.'
      );
      return;
    }
    setPlacingOrder(true);
    const res = await createOrder({
      journeyType: 'purchase',
      buyerBusinessId: currentBiz.id,
      buyerBusinessName: currentBiz.name,
      supplierBusinessId: listing.businessId,
      supplierBusinessName: listing.businessName,
      productName: listing.name,
      sku: listing.sku,
      listingId: listing.id,
      quantity: listing.moq,
      unit: listing.unit,
      unitPrice: listing.pricePerUnit,
      dispatchTimeDays: listing.dispatchTimeDays,
      deliveryLocation: `${currentBiz.address}, ${currentBiz.city}`,
      requiredDeliveryDate: todayIsoDate(),
      paymentTerms: 'Net 15 Days after Verified Receipt',
      remarks: `Initiated from Marketplace listing (${listing.sku}).`,
    });
    setPlacingOrder(false);

    if (!res.ok || !res.order) {
      Alert.alert('Could Not Place Order', res.error || 'Failed to save your order to Firebase.');
      return;
    }
    navigation.navigate('OrderDetail', { orderId: res.order.id });
  };

  const handleSendEnquiry = () => {
    if (!enquiryMsg.trim()) return;
    sendEnquiry(listing.businessId, listing.businessName, enquiryMsg.trim(), listing.id, listing.name);
    setEnquiryMsg('');
    setEnquiryOpen(false);
    Alert.alert('Enquiry Sent', `Your enquiry was sent to ${listing.businessName} (simulated).`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Product Details"
          subtitle={listing.sku}
          onBack={() => navigation.goBack()}
          right={
            isOwner ? (
              <PrimaryButton
                title="Edit"
                size="sm"
                variant="outline"
                onPress={() => navigation.navigate('AddEditListing', { listingId: listing.id })}
              />
            ) : null
          }
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
          <Card>
            <View style={styles.badgeRow}>
              <Badge label={listing.category} tone="brand" />
              <Badge
                label={isOwner ? 'You Own This Listing' : listing.availableQuantity > 0 ? 'Available' : 'Unavailable'}
                tone={isOwner ? 'info' : listing.availableQuantity > 0 ? 'success' : 'error'}
              />
            </View>
            <Text style={styles.bigTitle}>{listing.name}</Text>
            <Text style={styles.priceHero}>
              {formatINR(listing.pricePerUnit)} <Text style={styles.priceUnit}>/ {listing.unit}</Text>
            </Text>
            <Text style={styles.descText}>{listing.description}</Text>

            <View style={styles.stockStrip}>
              <View style={styles.stockBox}>
                <Text style={styles.stockLabel}>PHYSICAL</Text>
                <Text style={styles.stockNum}>{formatQty(listing.physicalStock, listing.unit)}</Text>
              </View>
              <View style={styles.stockBox}>
                <Text style={styles.stockLabel}>RESERVED</Text>
                <Text style={styles.stockNum}>{formatQty(listing.reservedStock, listing.unit)}</Text>
              </View>
              <View style={styles.stockBox}>
                <Text style={styles.stockLabel}>AVAILABLE</Text>
                <Text style={[styles.stockNum, { color: colors.leafGreen }]}>
                  {formatQty(listing.availableQuantity, listing.unit)}
                </Text>
              </View>
            </View>
          </Card>

          <Card>
            <Text style={styles.secHeading}>Commercial Terms</Text>
            <KeyValueRow label="Minimum Order Qty (MOQ)" value={formatQty(listing.moq, listing.unit)} />
            <KeyValueRow label="Dispatch Time" value={`${listing.dispatchTimeDays} days`} />
            <KeyValueRow label="Location" value={`${listing.locationCity}, ${listing.locationState}`} />
            {listing.specifications ? <KeyValueRow label="Specifications" value={listing.specifications} /> : null}
            {listing.packaging ? <KeyValueRow label="Packaging" value={listing.packaging} /> : null}
            {listing.storageConditions ? <KeyValueRow label="Storage" value={listing.storageConditions} /> : null}
            {listing.certifications ? <KeyValueRow label="Certifications" value={listing.certifications} /> : null}
          </Card>

          {listing.additionalInfo ? (
            <Card>
              <Text style={styles.secHeading}>Additional Information</Text>
              <Text style={styles.descText}>{listing.additionalInfo}</Text>
            </Card>
          ) : null}

          <Card
            onPress={() => navigation.navigate('BusinessProfile', { businessId: listing.businessId })}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.secHeading}>Listed By</Text>
                <Text style={styles.bizName}>{listing.businessName}</Text>
                <Text style={styles.bizMeta}>
                  {listing.locationCity}, {listing.locationState} · Tap to view profile
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            </View>
          </Card>

          <DemoBanner text="Confirmed orders keep the price snapshot agreed at confirmation even if this listing price is later updated." />

          {isOwner ? (
            <PrimaryButton
              title="Edit Listing, Price or Stock"
              icon="create-outline"
              size="lg"
              onPress={() => navigation.navigate('AddEditListing', { listingId: listing.id })}
            />
          ) : (
            <View style={styles.actionStack}>
              <PrimaryButton
                title="Place Purchase Request"
                icon="cart-outline"
                size="lg"
                loading={placingOrder}
                disabled={listing.availableQuantity <= 0 || placingOrder}
                onPress={handlePlaceOrder}
              />
              <View style={styles.actionRow}>
                <PrimaryButton
                  title="Send Enquiry"
                  icon="chatbubble-ellipses-outline"
                  variant="outline"
                  onPress={() => setEnquiryOpen(true)}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title="View Profile"
                  icon="business-outline"
                  variant="secondary"
                  onPress={() => navigation.navigate('BusinessProfile', { businessId: listing.businessId })}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          )}
        </Screen>
      </Screen>

      <Modal visible={enquiryOpen} transparent animationType="fade" onRequestClose={() => setEnquiryOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setEnquiryOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.bigTitle}>Send Enquiry</Text>
            <Text style={styles.bizMeta}>To: {listing.businessName} · Re: {listing.name}</Text>
            <InputField
              label="Message"
              multiline
              required
              placeholder="Ask about batch quality, bulk pricing, or delivery timelines..."
              value={enquiryMsg}
              onChangeText={setEnquiryMsg}
              containerStyle={{ marginTop: spacing.md }}
            />
            <View style={styles.actionRow}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setEnquiryOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Send" onPress={handleSendEnquiry} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function AddEditListingScreen({ navigation, route }: any) {
  const listingId = route?.params?.listingId;
  const existing = useAppStore((s) => s.listings.find((l) => l.id === listingId));
  const currentUser = useAppStore((s) => s.currentUser);
  const currentBiz = useAppStore((s) => s.getCurrentBusiness());
  const addListing = useAppStore((s) => s.addListing);
  const updateListing = useAppStore((s) => s.updateListing);

  const isEditing = Boolean(existing);
  const permissionDenied = existing && existing.businessId !== currentUser?.businessId;

  const [name, setName] = useState(existing?.name || '');
  const [category, setCategory] = useState<ProductCategory>(existing?.category || PRODUCT_CATEGORIES[0]);
  const [availableQuantity, setAvailableQuantity] = useState(
    existing ? String(existing.availableQuantity) : ''
  );
  const [unit, setUnit] = useState<MeasurementUnit>(existing?.unit || 'kg');
  const [moq, setMoq] = useState(existing ? String(existing.moq) : '');
  const [dispatchTimeDays, setDispatchTimeDays] = useState(
    existing ? String(existing.dispatchTimeDays) : ''
  );
  const [pricePerUnit, setPricePerUnit] = useState(existing ? String(existing.pricePerUnit) : '');
  const [description, setDescription] = useState(existing?.description || '');
  const [additionalInfo, setAdditionalInfo] = useState(existing?.additionalInfo || '');
  const [errors, setErrors] = useState<Partial<Record<keyof ListingFormValues, string>>>({});
  const [saving, setSaving] = useState(false);

  if (permissionDenied) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Access Denied" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="lock-closed-outline"
          title="Owner Permission Required"
          message="You can only edit your own business listings, prices, and available quantities."
        />
      </Screen>
    );
  }

  const handleSave = async () => {
    const formErrors = validateListingForm({
      name,
      availableQuantity,
      unit,
      moq,
      dispatchTimeDays,
      pricePerUnit,
      description,
      additionalInfo,
    });
    if (Object.keys(formErrors).length > 0) {
      setErrors(formErrors);
      return;
    }

    setErrors({});
    setSaving(true);

    if (isEditing && existing) {
      const res = updateListing(existing.id, {
        name: name.trim(),
        category,
        availableQuantity: Number(availableQuantity),
        unit,
        moq: Number(moq),
        dispatchTimeDays: parseInt(dispatchTimeDays, 10),
        pricePerUnit: Number(pricePerUnit),
        description: description.trim() || `${name.trim()} available for supply.`,
        additionalInfo: additionalInfo.trim() || undefined,
      });
      setSaving(false);
      if (!res.ok) {
        Alert.alert('Validation Error', res.error || 'Could not update listing.');
        return;
      }
      Alert.alert(
        'Listing Updated',
        'Marketplace updated. Note: any previously confirmed orders keep their original price snapshot!'
      );
      navigation.goBack();
    } else {
      const res = await addListing({
        name: name.trim(),
        category,
        availableQuantity: Number(availableQuantity),
        unit,
        moq: Number(moq),
        dispatchTimeDays: parseInt(dispatchTimeDays, 10),
        pricePerUnit: Number(pricePerUnit),
        locationCity: currentBiz?.city || 'Surat',
        locationState: currentBiz?.state || 'Gujarat',
        description: description.trim() || `${name.trim()} supplied by ${currentBiz?.name || 'Verified Stakeholder'}.`,
        additionalInfo: additionalInfo.trim() || undefined,
      });
      setSaving(false);
      if (!res.ok) {
        Alert.alert('Could Not Publish Listing', res.error || 'Could not create listing.');
        return;
      }
      Alert.alert('Listing Published', `${name.trim()} is now live in the Marketplace.`);
      navigation.goBack();
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title={isEditing ? 'Edit Product Listing' : 'Add Product Listing'}
          subtitle="All compulsory fields are strictly validated"
          onBack={() => navigation.goBack()}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
            {isEditing ? (
              <DemoBanner
                text="Changing this listing's price will apply only to new orders. Existing confirmed orders remain locked at their original price snapshot."
                tone="info"
              />
            ) : null}

            <Card>
              <InputField
                label="Product / Material Name"
                required
                placeholder="e.g. Organic Shankar-6 Raw Cotton"
                value={name}
                onChangeText={(t) => { setName(t); setErrors((e) => ({ ...e, name: undefined })); }}
                error={errors.name}
              />

              <Text style={styles.fieldLabel}>Product Category *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.md }}>
                <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                  {PRODUCT_CATEGORIES.map((cat) => (
                    <Chip key={cat} label={cat} selected={category === cat} onPress={() => setCategory(cat)} />
                  ))}
                </View>
              </ScrollView>

              <InputField
                label="Available Quantity"
                required
                keyboardType="numeric"
                placeholder="Must be > 0"
                value={availableQuantity}
                onChangeText={(t) => {
                  setAvailableQuantity(t);
                  setErrors((e) => ({ ...e, availableQuantity: undefined, moq: undefined }));
                }}
                error={errors.availableQuantity}
              />

              <Text style={styles.fieldLabel}>Measurement Unit *</Text>
              <View style={styles.unitWrap}>
                {MEASUREMENT_UNITS.slice(0, 7).map((u) => (
                  <Chip key={u.value} label={u.value} selected={unit === u.value} onPress={() => setUnit(u.value)} />
                ))}
              </View>

              <InputField
                label={`Minimum Order Quantity (MOQ in ${unit})`}
                required
                keyboardType="numeric"
                placeholder={`Must be > 0 and ≤ available qty`}
                value={moq}
                onChangeText={(t) => { setMoq(t); setErrors((e) => ({ ...e, moq: undefined })); }}
                error={errors.moq}
                helpSlot={<HelpIcon topic="moq" />}
              />

              <View style={styles.row2}>
                <InputField
                  label="Dispatch Time (Days)"
                  required
                  keyboardType="number-pad"
                  placeholder="Whole days"
                  value={dispatchTimeDays}
                  onChangeText={(t) => { setDispatchTimeDays(t); setErrors((e) => ({ ...e, dispatchTimeDays: undefined })); }}
                  error={errors.dispatchTimeDays}
                  helpSlot={<HelpIcon topic="dispatchTime" />}
                  containerStyle={{ flex: 1 }}
                />
                <InputField
                  label={`Price (₹ / ${unit})`}
                  required
                  keyboardType="numeric"
                  placeholder="e.g. 20"
                  value={pricePerUnit}
                  onChangeText={(t) => { setPricePerUnit(t); setErrors((e) => ({ ...e, pricePerUnit: undefined })); }}
                  error={errors.pricePerUnit}
                  helpSlot={<HelpIcon topic="priceSnapshot" />}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <InputField
                label="Short Product Description"
                multiline
                placeholder="Key specs, grade, staple length or use case"
                value={description}
                onChangeText={setDescription}
              />

              <InputField
                label="Additional Information (Optional)"
                multiline
                placeholder="Packaging, storage conditions, certifications, quality notes..."
                value={additionalInfo}
                onChangeText={setAdditionalInfo}
              />

              <PrimaryButton
                title={isEditing ? 'Save Changes' : 'Publish Listing'}
                icon="checkmark-circle-outline"
                size="lg"
                loading={saving}
                onPress={handleSave}
                style={{ marginTop: spacing.sm }}
              />
            </Card>
          </Screen>
        </KeyboardAvoidingView>
      </Screen>
    </View>
  );
}

export function MyListingsScreen({ navigation }: any) {
  const user = useAppStore((s) => s.currentUser);
  const listings = useAppStore((s) => s.listings);
  const myListings = listings.filter((l) => l.businessId === user?.businessId);

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="My Product Listings"
          subtitle={`${myListings.length} active listing${myListings.length === 1 ? '' : 's'}`}
          onBack={() => navigation.goBack()}
          right={
            <PrimaryButton
              title="+ Add"
              size="sm"
              onPress={() => navigation.navigate('AddEditListing')}
            />
          }
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
          {myListings.length === 0 ? (
            <EmptyState
              icon="pricetags-outline"
              title="No listings yet"
              message="Publish your first product or material with MOQ, pricing, and dispatch timelines."
              actionTitle="Add Product Listing"
              onAction={() => navigation.navigate('AddEditListing')}
            />
          ) : (
            myListings.map((item) => (
              <Card key={item.id}>
                <View style={styles.rowBetween}>
                  <Badge label={item.category} tone="brand" />
                  <Text style={styles.priceInline}>
                    {formatINR(item.pricePerUnit)}/{item.unit}
                  </Text>
                </View>
                <Text style={styles.bigTitleSmall}>{item.name}</Text>
                <Text style={styles.bizMeta}>
                  Physical {formatQty(item.physicalStock, item.unit)} · Reserved {formatQty(item.reservedStock, item.unit)} · Available {formatQty(item.availableQuantity, item.unit)}
                </Text>
                <Text style={styles.bizMeta}>
                  MOQ: {formatQty(item.moq, item.unit)} · Dispatch: {item.dispatchTimeDays} days
                </Text>
                <View style={[styles.actionRow, { marginTop: spacing.md }]}>
                  <PrimaryButton
                    title="Edit Price & Terms"
                    size="sm"
                    variant="outline"
                    icon="create-outline"
                    onPress={() => navigation.navigate('AddEditListing', { listingId: item.id })}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="View"
                    size="sm"
                    variant="secondary"
                    onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
                  />
                </View>
              </Card>
            ))
          )}
        </Screen>
      </Screen>
    </View>
  );
}

export function BusinessProfileScreen({ navigation, route }: any) {
  const businessId = route?.params?.businessId;
  const openEnquiryDefault = Boolean(route?.params?.openEnquiry);
  const business = useAppStore((s) => s.businesses.find((b) => b.id === businessId));
  const listings = useAppStore((s) => s.listings.filter((l) => l.businessId === businessId));
  const currentUser = useAppStore((s) => s.currentUser);
  const sendEnquiry = useAppStore((s) => s.sendEnquiry);

  const [enquiryOpen, setEnquiryOpen] = useState(openEnquiryDefault);
  const [enquiryMsg, setEnquiryMsg] = useState('');

  if (!business) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="Business Profile" onBack={() => navigation.goBack()} />
        <EmptyState icon="business-outline" title="Profile not found" message="Stakeholder account unavailable." />
      </Screen>
    );
  }

  const isOwner = business.id === currentUser?.businessId;

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Stakeholder Profile"
          subtitle={isOwner ? 'Your Business Account' : 'Public Business View'}
          onBack={() => navigation.goBack()}
          right={
            isOwner ? (
              <PrimaryButton
                title="Edit"
                size="sm"
                variant="outline"
                onPress={() => navigation.navigate('EditBusinessProfile')}
              />
            ) : null
          }
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md, gap: spacing.md }}>
          <Card>
            <View style={styles.bizHeroRow}>
              <View style={styles.bizAvatar}>
                <Ionicons name="business" size={26} color={colors.leafGreen} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bigTitleSmall}>{business.name}</Text>
                <Text style={styles.bizMeta}>{business.city}, {business.state}, {business.country}</Text>
              </View>
            </View>
            <View style={[styles.unitWrap, { marginTop: spacing.sm }]}>
              {business.roles.map((r) => (
                <Badge key={r} label={ROLE_META[r].shortLabel} tone="brand" />
              ))}
            </View>
            <Text style={[styles.descText, { marginTop: spacing.md }]}>{business.description}</Text>

            {!isOwner ? (
              <View style={[styles.actionRow, { marginTop: spacing.lg }]}>
                <PrimaryButton
                  title="Send Enquiry"
                  icon="chatbubble-outline"
                  onPress={() => setEnquiryOpen(true)}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title="Start Order"
                  icon="cart-outline"
                  variant="secondary"
                  onPress={() => navigation.navigate('JourneyTab')}
                  style={{ flex: 1 }}
                />
              </View>
            ) : (
              <DemoBanner
                text="Permission check: edit controls are visible strictly because you own this account."
                style={{ marginTop: spacing.md }}
              />
            )}
          </Card>

          <Card>
            <Text style={styles.secHeading}>Contact & Location</Text>
            <KeyValueRow label="Contact Person" value={business.contactPerson} />
            <KeyValueRow label="Phone" value={business.phone} />
            <KeyValueRow label="Email" value={business.email} />
            <KeyValueRow label="Address" value={`${business.address}, ${business.city} - ${business.postalCode}`} />
            <KeyValueRow label="Hours" value={business.operatingHours} />
            {business.registrationNumber ? (
              <KeyValueRow label="GSTIN / Reg." value={business.registrationNumber} />
            ) : null}
          </Card>

          {listings.length > 0 && (
            <Card>
              <Text style={styles.secHeading}>Available Products ({listings.length})</Text>
              {listings.map((item) => (
                <View key={item.id} style={styles.miniListing}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniTitle}>{item.name}</Text>
                    <Text style={styles.bizMeta}>
                      Avail: {formatQty(item.availableQuantity, item.unit)} · MOQ: {formatQty(item.moq, item.unit)} · {item.dispatchTimeDays}d
                    </Text>
                  </View>
                  <PrimaryButton
                    title={formatINR(item.pricePerUnit)}
                    size="sm"
                    variant="secondary"
                    onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
                  />
                </View>
              ))}
            </Card>
          )}
        </Screen>
      </Screen>

      <Modal visible={enquiryOpen} transparent animationType="fade" onRequestClose={() => setEnquiryOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setEnquiryOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.bigTitleSmall}>Send Enquiry</Text>
            <Text style={styles.bizMeta}>To: {business.name}</Text>
            <InputField
              label="Message"
              multiline
              required
              placeholder="Write your enquiry details..."
              value={enquiryMsg}
              onChangeText={setEnquiryMsg}
              containerStyle={{ marginTop: spacing.md }}
            />
            <View style={styles.actionRow}>
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setEnquiryOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton
                title="Send"
                onPress={() => {
                  if (!enquiryMsg.trim()) return;
                  sendEnquiry(business.id, business.name, enquiryMsg.trim());
                  setEnquiryMsg('');
                  setEnquiryOpen(false);
                  Alert.alert('Sent', `Simulated enquiry delivered to ${business.name}.`);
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

const styles = StyleSheet.create({
  badgeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  bigTitle: {
    ...typography.h1,
    fontSize: 22,
  },
  bigTitleSmall: {
    ...typography.h3,
    fontSize: 16.5,
  },
  priceHero: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.leafGreen,
    marginTop: 6,
  },
  priceUnit: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textMuted,
  },
  priceInline: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.leafGreen,
  },
  descText: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 21,
    marginTop: spacing.sm,
  },
  stockStrip: {
    flexDirection: 'row',
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  stockBox: {
    flex: 1,
    alignItems: 'center',
  },
  stockLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
  },
  stockNum: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.darkGreen,
    marginTop: 2,
  },
  secHeading: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bizName: {
    ...typography.bodySemiBold,
    fontSize: 15,
  },
  bizMeta: {
    ...typography.caption,
    marginTop: 2,
  },
  actionStack: {
    gap: spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  fieldLabel: {
    ...typography.bodySemiBold,
    fontSize: 13,
    marginBottom: 8,
  },
  unitWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  bizHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bizAvatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniListing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  miniTitle: {
    ...typography.bodySemiBold,
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.xl,
  },
});
