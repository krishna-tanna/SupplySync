import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ALL_ROLES, INDIAN_STATES, PRODUCT_CATEGORIES, ROLE_META, VEHICLE_TYPES } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { StakeholderRole, VehicleType } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import {
  registrationBusinessSchema,
  registrationPersonalSchema,
} from '../../utils/validation';
import {
  AppHeader,
  Card,
  Chip,
  DemoBanner,
  InputField,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

export function RegisterScreen({ navigation }: any) {
  const registerAccount = useAppStore((s) => s.registerAccount);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);

  // Personal
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Business
  const [businessName, setBusinessName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [address, setAddress] = useState('');
  const [country, setCountry] = useState('India');
  const [stateName, setStateName] = useState('Gujarat');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [description, setDescription] = useState('');

  // Roles & Role-specific
  const [roles, setRoles] = useState<StakeholderRole[]>(['buyer']);
  const [suppliedCategories, setSuppliedCategories] = useState<string[]>([PRODUCT_CATEGORIES[0]]);
  const [vehicleTypes, setVehicleTypes] = useState<VehicleType[]>(['Medium Truck']);
  const [fleetSize, setFleetSize] = useState('5');
  const [serviceAreas, setServiceAreas] = useState('Gujarat, Maharashtra');
  const [baseRatePerKm, setBaseRatePerKm] = useState('30');
  const [warehouseName, setWarehouseName] = useState('');
  const [storageCapacity, setStorageCapacity] = useState('500');
  const [storageTypes, setStorageTypes] = useState('Ambient, Dry Bulk');

  const [errors, setErrors] = useState<Record<string, string>>({});

  const toggleRole = (role: StakeholderRole) => {
    setRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
    setErrors((e) => ({ ...e, roles: '' }));
  };

  const toggleCategory = (cat: string) => {
    setSuppliedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const toggleVehicle = (veh: VehicleType) => {
    setVehicleTypes((prev) =>
      prev.includes(veh) ? prev.filter((v) => v !== veh) : [...prev, veh]
    );
  };

  const nextFromStep1 = () => {
    const parsed = registrationPersonalSchema.safeParse({
      fullName,
      email,
      mobile,
      password,
      confirmPassword,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        const k = String(i.path[0]);
        if (!next[k]) next[k] = i.message;
      });
      setErrors(next);
      return;
    }
    setErrors({});
    setStep(2);
  };

  const nextFromStep2 = () => {
    const parsed = registrationBusinessSchema.safeParse({
      businessName,
      address,
      country,
      state: stateName,
      city,
      postalCode,
      description,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        const k = String(i.path[0]);
        if (!next[k]) next[k] = i.message;
      });
      setErrors(next);
      return;
    }
    setErrors({});
    setStep(3);
  };

  const handleSubmit = async () => {
    if (roles.length === 0) {
      setErrors({ roles: 'Please select at least one stakeholder role.' });
      return;
    }
    if (roles.includes('transporter') && vehicleTypes.length === 0) {
      setErrors({ vehicleTypes: 'Select at least one vehicle type for your transporter profile.' });
      return;
    }

    setErrors({});
    setSubmitting(true);
    const res = await registerAccount({
      fullName,
      email,
      mobile,
      password,
      businessName,
      registrationNumber: regNumber,
      address,
      country,
      state: stateName,
      city,
      postalCode,
      description,
      roles,
      roleDetails: {
        suppliedCategories: roles.some((r) => ['supplier', 'manufacturer', 'wholesaler'].includes(r))
          ? suppliedCategories
          : undefined,
        vehicleTypes: roles.includes('transporter') ? vehicleTypes : undefined,
        fleetSize: roles.includes('transporter') ? Number(fleetSize) || 1 : undefined,
        serviceAreas: roles.includes('transporter')
          ? serviceAreas.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
        baseRatePerKm: roles.includes('transporter') ? Number(baseRatePerKm) || 28 : undefined,
        warehouseName: roles.includes('warehouse_operator')
          ? warehouseName.trim() || `${businessName} Warehouse`
          : undefined,
        storageCapacityTonnes: roles.includes('warehouse_operator')
          ? Number(storageCapacity) || 300
          : undefined,
        storageTypes: roles.includes('warehouse_operator')
          ? storageTypes.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
      },
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrors({ form: res.error || 'Registration failed.' });
      return;
    }

    // STRICT RULE: Registration NEVER auto-logs in! Navigate to Registration Success -> Login
    navigation.replace('RegisterSuccess', { email, fullName });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Create Business Account"
          subtitle={`Step ${step} of 3 · ${step === 1 ? 'Personal Details' : step === 2 ? 'Business Information' : 'Stakeholder Roles'}`}
          onBack={() => (step === 1 ? navigation.goBack() : setStep((step - 1) as 1 | 2))}
        />
        {/* Stepper bar */}
        <View style={styles.stepBar}>
          {[1, 2, 3].map((idx) => (
            <View
              key={idx}
              style={[
                styles.stepSeg,
                idx <= step && { backgroundColor: colors.leafGreen },
              ]}
            />
          ))}
        </View>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.md }}>
            {errors.form ? (
              <DemoBanner text={errors.form} tone="warning" style={{ marginBottom: spacing.md }} />
            ) : null}

            {step === 1 && (
              <Card>
                <Text style={styles.cardHeading}>Personal Information</Text>
                <InputField
                  label="Full Name"
                  required
                  placeholder="Enter your full name"
                  value={fullName}
                  onChangeText={setFullName}
                  error={errors.fullName}
                />
                <InputField
                  label="Email Address"
                  required
                  placeholder="name@company.in"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  error={errors.email}
                />
                <InputField
                  label="Mobile Number"
                  required
                  placeholder="10-digit Indian mobile number"
                  value={mobile}
                  onChangeText={setMobile}
                  keyboardType="phone-pad"
                  maxLength={10}
                  error={errors.mobile}
                />
                <InputField
                  label="Password"
                  required
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPass}
                  error={errors.password}
                  rightIcon={
                    <TouchableOpacity onPress={() => setShowPass((v) => !v)}>
                      <Ionicons
                        name={showPass ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={colors.textSecondary}
                      />
                    </TouchableOpacity>
                  }
                />
                <InputField
                  label="Confirm Password"
                  required
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showPass}
                  error={errors.confirmPassword}
                />
                <PrimaryButton
                  title="Continue to Business Details"
                  icon="arrow-forward-outline"
                  onPress={nextFromStep1}
                  style={{ marginTop: spacing.sm }}
                />
              </Card>
            )}

            {step === 2 && (
              <Card>
                <Text style={styles.cardHeading}>Business Information</Text>
                <InputField
                  label="Business Name"
                  required
                  placeholder="e.g. Narmada Cotton Mills"
                  value={businessName}
                  onChangeText={setBusinessName}
                  error={errors.businessName}
                />
                <InputField
                  label="Business Registration / GSTIN"
                  placeholder="Optional for demo"
                  value={regNumber}
                  onChangeText={setRegNumber}
                />
                <InputField
                  label="Business Address"
                  required
                  placeholder="Street, estate, landmark"
                  value={address}
                  onChangeText={setAddress}
                  error={errors.address}
                />
                <View style={styles.row2}>
                  <InputField
                    label="City"
                    required
                    placeholder="e.g. Surat"
                    value={city}
                    onChangeText={setCity}
                    error={errors.city}
                    containerStyle={{ flex: 1 }}
                  />
                  <InputField
                    label="Postal Code"
                    required
                    placeholder="394230"
                    value={postalCode}
                    onChangeText={setPostalCode}
                    keyboardType="number-pad"
                    maxLength={6}
                    error={errors.postalCode}
                    containerStyle={{ flex: 1 }}
                  />
                </View>
                <Text style={styles.subLabel}>State *</Text>
                <View style={styles.chipWrap}>
                  {INDIAN_STATES.slice(0, 8).map((st) => (
                    <Chip
                      key={st}
                      label={st}
                      selected={stateName === st}
                      onPress={() => setStateName(st)}
                    />
                  ))}
                </View>
                <InputField
                  label="Country"
                  required
                  value={country}
                  onChangeText={setCountry}
                  error={errors.country}
                />
                <InputField
                  label="Business Description"
                  required
                  multiline
                  placeholder="Describe your products, capacity, or logistics services"
                  value={description}
                  onChangeText={setDescription}
                  error={errors.description}
                />
                <PrimaryButton
                  title="Continue to Role Selection"
                  icon="arrow-forward-outline"
                  onPress={nextFromStep2}
                  style={{ marginTop: spacing.sm }}
                />
              </Card>
            )}

            {step === 3 && (
              <View style={{ gap: spacing.md }}>
                <Card>
                  <Text style={styles.cardHeading}>Select Stakeholder Roles</Text>
                  <Text style={styles.cardSub}>
                    One account can hold multiple roles. You can switch active roles anytime inside the app.
                  </Text>
                  <View style={styles.roleList}>
                    {ALL_ROLES.map((role) => {
                      const active = roles.includes(role);
                      const meta = ROLE_META[role];
                      return (
                        <TouchableOpacity
                          key={role}
                          activeOpacity={0.8}
                          onPress={() => toggleRole(role)}
                          style={[styles.roleRow, active && styles.roleRowActive]}
                        >
                          <View style={[styles.roleIconWrap, active && { backgroundColor: colors.leafGreen }]}>
                            <Ionicons
                              name={meta.icon as any}
                              size={18}
                              color={active ? colors.white : colors.leafGreen}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.roleTitle}>{meta.label}</Text>
                            <Text style={styles.roleDesc}>{meta.description}</Text>
                          </View>
                          <Ionicons
                            name={active ? 'checkbox' : 'square-outline'}
                            size={22}
                            color={active ? colors.leafGreen : colors.textMuted}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {errors.roles ? <Text style={styles.inlineErr}>{errors.roles}</Text> : null}
                </Card>

                {/* Dynamic Supplier / Manufacturer / Wholesaler Details */}
                {roles.some((r) => ['supplier', 'manufacturer', 'wholesaler'].includes(r)) && (
                  <Card>
                    <Text style={styles.cardHeading}>Product Categories Supplied</Text>
                    <View style={styles.chipWrap}>
                      {PRODUCT_CATEGORIES.map((cat) => (
                        <Chip
                          key={cat}
                          label={cat}
                          selected={suppliedCategories.includes(cat)}
                          onPress={() => toggleCategory(cat)}
                        />
                      ))}
                    </View>
                  </Card>
                )}

                {/* Dynamic Transporter Details */}
                {roles.includes('transporter') && (
                  <Card>
                    <Text style={styles.cardHeading}>Transporter Fleet Details</Text>
                    <Text style={styles.subLabel}>Vehicle Types Available *</Text>
                    <View style={styles.chipWrap}>
                      {VEHICLE_TYPES.map((vt) => (
                        <Chip
                          key={vt}
                          label={vt}
                          selected={vehicleTypes.includes(vt)}
                          onPress={() => toggleVehicle(vt)}
                        />
                      ))}
                    </View>
                    {errors.vehicleTypes ? <Text style={styles.inlineErr}>{errors.vehicleTypes}</Text> : null}
                    <View style={styles.row2}>
                      <InputField
                        label="Fleet Size"
                        keyboardType="number-pad"
                        value={fleetSize}
                        onChangeText={setFleetSize}
                        containerStyle={{ flex: 1 }}
                      />
                      <InputField
                        label="Rate / km (₹)"
                        keyboardType="number-pad"
                        value={baseRatePerKm}
                        onChangeText={setBaseRatePerKm}
                        containerStyle={{ flex: 1 }}
                      />
                    </View>
                    <InputField
                      label="Service Areas"
                      placeholder="e.g. Gujarat, Maharashtra, Karnataka"
                      value={serviceAreas}
                      onChangeText={setServiceAreas}
                    />
                  </Card>
                )}

                {/* Dynamic Warehouse Details */}
                {roles.includes('warehouse_operator') && (
                  <Card>
                    <Text style={styles.cardHeading}>Warehouse Storage Details</Text>
                    <InputField
                      label="Warehouse Name"
                      placeholder={`${businessName || 'My'} Central Warehouse`}
                      value={warehouseName}
                      onChangeText={setWarehouseName}
                    />
                    <InputField
                      label="Total Storage Capacity (Tonnes)"
                      keyboardType="number-pad"
                      value={storageCapacity}
                      onChangeText={setStorageCapacity}
                    />
                    <InputField
                      label="Storage Types"
                      placeholder="Ambient, Cold Storage, Dry Bulk"
                      value={storageTypes}
                      onChangeText={setStorageTypes}
                    />
                  </Card>
                )}

                <DemoBanner
                  text="After registration completes, you will be asked to sign in manually on the Login screen. Registration never logs you in automatically."
                />

                <PrimaryButton
                  title="Complete Registration"
                  size="lg"
                  icon="checkmark-circle-outline"
                  loading={submitting}
                  onPress={handleSubmit}
                />
              </View>
            )}
          </Screen>
        </KeyboardAvoidingView>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  stepBar: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    backgroundColor: colors.ivory,
  },
  stepSeg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
  },
  cardHeading: {
    ...typography.h3,
    marginBottom: spacing.sm,
  },
  cardSub: {
    ...typography.caption,
    marginBottom: spacing.md,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  subLabel: {
    ...typography.bodySemiBold,
    fontSize: 13,
    marginBottom: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  roleList: {
    gap: spacing.sm,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.ivory,
  },
  roleRowActive: {
    borderColor: colors.leafGreen,
    backgroundColor: colors.lightSage,
  },
  roleIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTitle: {
    ...typography.bodySemiBold,
    fontSize: 14,
  },
  roleDesc: {
    ...typography.caption,
    fontSize: 11.5,
    marginTop: 1,
  },
  inlineErr: {
    fontSize: 12,
    color: colors.error,
    marginTop: spacing.sm,
  },
});
