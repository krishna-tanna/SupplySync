import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { APP_NAME, CONTEXTUAL_HELP, ROLE_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { colors, radius, spacing, typography } from '../../theme';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  ConfirmModal,
  DemoBanner,
  InputField,
  ListRow,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

export function ProfileScreen({ navigation }: any) {
  const user = useAppStore((s) => s.currentUser);
  const business = useAppStore((s) => s.getCurrentBusiness());
  const switchActiveRole = useAppStore((s) => s.switchActiveRole);
  const logout = useAppStore((s) => s.logout);
  const replayTour = useAppStore((s) => s.replayTour);

  const [logoutConfirm, setLogoutConfirm] = useState(false);

  return (
    <Screen scroll edges={['top']}>
      <Text style={styles.bigHeader}>My Business</Text>

      <Card style={styles.heroCard}>
        <View style={styles.heroRow}>
          <View style={styles.avatar}>
            <Ionicons name="business" size={28} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.bizName}>{business?.name || 'Business Account'}</Text>
            <Text style={styles.userSub}>{user?.fullName} · {user?.email}</Text>
            <Text style={styles.userSub}>
              {business?.city}, {business?.state}
            </Text>
          </View>
        </View>

        <Text style={styles.roleHeading}>Switch Active Role</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roleChips}>
          {(user?.roles || []).map((r) => (
            <Chip
              key={r}
              label={ROLE_META[r].shortLabel}
              selected={user?.activeRole === r}
              onPress={() => switchActiveRole(r)}
            />
          ))}
        </ScrollView>

        <View style={styles.btnRow}>
          <PrimaryButton
            title="Edit Business"
            size="sm"
            icon="create-outline"
            variant="outline"
            onPress={() => navigation.navigate('EditBusinessProfile')}
            style={{ flex: 1 }}
          />
          <PrimaryButton
            title="Public View"
            size="sm"
            variant="secondary"
            onPress={() =>
              business && navigation.navigate('BusinessProfile', { businessId: business.id })
            }
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      <Card style={{ paddingVertical: spacing.xs, marginTop: spacing.md }}>
        <ListRow
          icon="pricetags-outline"
          title="My Product Listings"
          subtitle="Manage prices, MOQ, quantities & dispatch time"
          onPress={() => navigation.navigate('MyListings')}
        />
        <ListRow
          icon="file-tray-stacked-outline"
          title="Inventory Management"
          subtitle="Physical, Reserved & Available stock ledger"
          onPress={() => navigation.navigate('Inventory')}
        />
        <ListRow
          icon="receipt-outline"
          title="Order Management"
          subtitle="Incoming, outgoing, quotations & amendments"
          onPress={() => navigation.navigate('Orders')}
        />
        <ListRow
          icon="business-outline"
          title="Warehouses"
          subtitle="Capacity utilisation & stock transfers"
          onPress={() => navigation.navigate('Warehouses')}
        />
        <ListRow
          icon="bus-outline"
          title="Transporters & Vehicles"
          subtitle="Partner directory & delivery requests"
          onPress={() => navigation.navigate('Transporters')}
        />
        <ListRow
          icon="analytics-outline"
          title="AI Control Tower"
          subtitle="Forecasting, disruptions & Cost vs SLA"
          onPress={() => navigation.navigate('AIControlTower')}
        />
        <ListRow
          icon="notifications-outline"
          title="Notifications"
          subtitle="In-app alerts & activity updates"
          onPress={() => navigation.navigate('Notifications')}
        />
      </Card>

      <Card style={{ paddingVertical: spacing.xs, marginTop: spacing.md }}>
        <ListRow
          icon="settings-outline"
          title="Settings & Preferences"
          subtitle="Notification channels, help & account"
          onPress={() => navigation.navigate('Settings')}
        />
        <ListRow
          icon="help-buoy-outline"
          title="Replay Guided App Tour"
          subtitle="Walk through key SupplySync AI modules again"
          onPress={replayTour}
        />
        <ListRow
          icon="log-out-outline"
          title="Logout"
          subtitle="Return to the Login screen"
          danger
          onPress={() => setLogoutConfirm(true)}
        />
      </Card>

      <ConfirmModal
        visible={logoutConfirm}
        title="Logout of SupplySync AI?"
        message="You will be signed out and returned to the Login screen."
        confirmLabel="Logout"
        destructive
        onCancel={() => setLogoutConfirm(false)}
        onConfirm={async () => {
          setLogoutConfirm(false);
          await logout();
        }}
      />
    </Screen>
  );
}

export function EditBusinessProfileScreen({ navigation }: any) {
  const business = useAppStore((s) => s.getCurrentBusiness());
  const updateOwnBusiness = useAppStore((s) => s.updateOwnBusiness);

  const [name, setName] = useState(business?.name || '');
  const [phone, setPhone] = useState(business?.phone || '');
  const [email, setEmail] = useState(business?.email || '');
  const [address, setAddress] = useState(business?.address || '');
  const [city, setCity] = useState(business?.city || '');
  const [hours, setHours] = useState(business?.operatingHours || '');
  const [description, setDescription] = useState(business?.description || '');

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Validation Error', 'Business name cannot be empty.');
      return;
    }
    const res = updateOwnBusiness({
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
      city: city.trim(),
      operatingHours: hours.trim(),
      description: description.trim(),
    });
    if (!res.ok) {
      Alert.alert('Error', res.error);
      return;
    }
    Alert.alert('Profile Updated', 'Your business profile changes have been saved locally.');
    navigation.goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title="Edit Business Profile" onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md }}>
          <Card>
            <InputField label="Business Name" required value={name} onChangeText={setName} />
            <InputField label="Contact Phone" value={phone} onChangeText={setPhone} />
            <InputField label="Business Email" value={email} onChangeText={setEmail} autoCapitalize="none" />
            <InputField label="Address" value={address} onChangeText={setAddress} />
            <InputField label="City" value={city} onChangeText={setCity} />
            <InputField label="Operating Hours" value={hours} onChangeText={setHours} />
            <InputField label="Business Description" multiline value={description} onChangeText={setDescription} />
            <PrimaryButton title="Save Business Details" icon="checkmark-outline" onPress={handleSave} />
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

export function SettingsScreen({ navigation }: any) {
  const prefs = useAppStore((s) => s.notificationPrefs);
  const updatePrefs = useAppStore((s) => s.updateNotificationPrefs);
  const replayTour = useAppStore((s) => s.replayTour);
  const logout = useAppStore((s) => s.logout);
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title="Settings & Help" subtitle={APP_NAME} onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md }}>
          <Card>
            <Text style={styles.secHeading}>In-App Notification Preferences</Text>
            <ToggleRow
              label="Order Updates & Quotations"
              value={prefs.inAppOrders}
              onChange={(v) => updatePrefs({ inAppOrders: v })}
            />
            <ToggleRow
              label="Shipment Milestones"
              value={prefs.inAppShipments}
              onChange={(v) => updatePrefs({ inAppShipments: v })}
            />
            <ToggleRow
              label="Quantity Mismatches & Discrepancies"
              value={prefs.inAppDiscrepancies}
              onChange={(v) => updatePrefs({ inAppDiscrepancies: v })}
            />
            <ToggleRow
              label="AI Control Tower Risk Alerts"
              value={prefs.inAppAiAlerts}
              onChange={(v) => updatePrefs({ inAppAiAlerts: v })}
            />
          </Card>

          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.secHeading}>Future Channels (Placeholder)</Text>
              <Badge label="Backend Ready" tone="info" />
            </View>
            <ToggleRow
              label="Email Alerts Integration"
              value={prefs.emailAlertsReady}
              onChange={(v) => updatePrefs({ emailAlertsReady: v })}
            />
            <ToggleRow
              label="WhatsApp Alerts Integration"
              value={prefs.whatsappAlertsReady}
              onChange={(v) => updatePrefs({ whatsappAlertsReady: v })}
            />
            <DemoBanner
              text="No real email or WhatsApp services are connected in this frontend-only phase."
              style={{ marginTop: spacing.sm }}
            />
          </Card>

          <Card>
            <Text style={styles.secHeading}>Guided Help & Glossary</Text>
            <PrimaryButton
              title="Replay First-Time Guided Tour"
              icon="play-circle-outline"
              variant="outline"
              onPress={replayTour}
              style={{ marginBottom: spacing.md }}
            />
            {Object.values(CONTEXTUAL_HELP).slice(0, 4).map((h) => (
              <View key={h.title} style={styles.glossItem}>
                <Text style={styles.glossTitle}>{h.title}</Text>
                <Text style={styles.glossBody}>{h.body}</Text>
              </View>
            ))}
          </Card>

          <Card>
            <Text style={styles.secHeading}>Account & Security</Text>
            <Text style={styles.userSub}>
              SupplySync AI Frontend Demo v1.0 · Hackathon PS-05 (No backend or live database attached).
            </Text>
            <PrimaryButton
              title="Logout"
              icon="log-out-outline"
              variant="danger"
              onPress={() => setLogoutConfirm(true)}
              style={{ marginTop: spacing.md }}
            />
          </Card>
        </Screen>
      </Screen>

      <ConfirmModal
        visible={logoutConfirm}
        title="Confirm Logout"
        message="Return to the Login screen?"
        confirmLabel="Logout"
        destructive
        onCancel={() => setLogoutConfirm(false)}
        onConfirm={async () => {
          setLogoutConfirm(false);
          await logout();
        }}
      />
    </View>
  );
}

function ToggleRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.borderStrong, true: colors.sage }}
        thumbColor={value ? colors.leafGreen : '#F4F3F0'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bigHeader: {
    ...typography.h1,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  heroCard: {
    padding: spacing.lg,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.leafGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizName: {
    ...typography.h3,
    fontSize: 16.5,
  },
  userSub: {
    ...typography.caption,
    marginTop: 2,
  },
  roleHeading: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textMuted,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  roleChips: {
    gap: spacing.xs,
    paddingBottom: spacing.sm,
  },
  btnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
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
    marginBottom: spacing.xs,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  toggleLabel: {
    ...typography.body,
    flex: 1,
    marginRight: spacing.sm,
  },
  glossItem: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  glossTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
  },
  glossBody: {
    ...typography.caption,
    marginTop: 2,
    lineHeight: 18,
  },
});
