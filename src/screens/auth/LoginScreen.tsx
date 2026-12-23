import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { APP_NAME, APP_TAGLINE } from '../../constants';
import { simulateNetworkDelay } from '../../services/mockServices';
import { useAppStore } from '../../store/useAppStore';
import { colors, radius, spacing, typography } from '../../theme';
import { validateEmailOrMobile } from '../../utils/validation';
import { Card, DemoBanner, InputField, PrimaryButton, Screen } from '../../components/common/UI';

const DEMO_ACCOUNTS = [
  { label: 'Buyer / Mfg / Supplier', email: 'aarav@kaveritextiles.in', pass: 'password123' },
  { label: 'Raw Cotton Supplier', email: 'priya@saurashtracotton.in', pass: 'password123' },
  { label: 'Transporter', email: 'vikram@deshlogistics.in', pass: 'password123' },
  { label: 'Warehouse Operator', email: 'meera@southhubwarehouse.in', pass: 'password123' },
];

export function LoginScreen({ navigation, route }: any) {
  const prefill = route?.params?.prefillIdentifier || '';
  const login = useAppStore((s) => s.login);

  const [identifier, setIdentifier] = useState(prefill);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string; form?: string }>({});

  const handleLogin = async () => {
    const idErr = validateEmailOrMobile(identifier);
    const pwErr = !password ? 'Password is required.' : undefined;
    if (idErr || pwErr) {
      setErrors({ identifier: idErr || undefined, password: pwErr });
      return;
    }

    setErrors({});
    setLoading(true);
    await simulateNetworkDelay(300);
    const res = await login(identifier, password, rememberMe);
    setLoading(false);

    if (!res.ok) {
      setErrors({ form: res.error });
    }
  };

  return (
    <Screen scroll edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        {/* Brand Hero */}
        <View style={styles.brandBlock}>
          <View style={styles.logoCircle}>
            <Ionicons name="leaf" size={32} color={colors.white} />
          </View>
          <Text style={styles.brandName}>{APP_NAME}</Text>
          <Text style={styles.tagline}>{APP_TAGLINE}</Text>
        </View>

        <Card style={styles.formCard}>
          <Text style={styles.formTitle}>Sign in to your account</Text>
          <Text style={styles.formSub}>
            Enter your registered email or mobile number and password.
          </Text>

          {errors.form ? (
            <View style={styles.formErrorBox}>
              <Ionicons name="alert-circle" size={16} color={colors.error} />
              <Text style={styles.formErrorText}>{errors.form}</Text>
            </View>
          ) : null}

          <InputField
            label="Email or Mobile Number"
            required
            placeholder="e.g. aarav@kaveritextiles.in"
            value={identifier}
            onChangeText={(t) => {
              setIdentifier(t);
              if (errors.identifier || errors.form) setErrors((e) => ({ ...e, identifier: undefined, form: undefined }));
            }}
            autoCapitalize="none"
            keyboardType="email-address"
            error={errors.identifier}
          />

          <InputField
            label="Password"
            required
            placeholder="Enter password"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              if (errors.password || errors.form) setErrors((e) => ({ ...e, password: undefined, form: undefined }));
            }}
            secureTextEntry={!showPassword}
            error={errors.password}
            rightIcon={
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            }
          />

          <View style={styles.rowBetween}>
            <TouchableOpacity
              onPress={() => setRememberMe((v) => !v)}
              style={styles.rememberRow}
              activeOpacity={0.7}
            >
              <Ionicons
                name={rememberMe ? 'checkbox' : 'square-outline'}
                size={20}
                color={rememberMe ? colors.leafGreen : colors.textMuted}
              />
              <Text style={styles.rememberText}>Remember me</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => navigation.navigate('ForgotPassword')}>
              <Text style={styles.linkText}>Forgot password?</Text>
            </TouchableOpacity>
          </View>

          <PrimaryButton
            title="Login"
            size="lg"
            icon="log-in-outline"
            loading={loading}
            onPress={handleLogin}
            style={{ marginTop: spacing.lg }}
          />

          <View style={styles.signupRow}>
            <Text style={styles.signupLabel}>New to SupplySync AI? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Register')}>
              <Text style={styles.linkText}>Create new account</Text>
            </TouchableOpacity>
          </View>
        </Card>

        <DemoBanner
          text="Frontend-only demo authentication. Accounts are stored locally for demonstration — never treated as production security."
          style={{ marginTop: spacing.lg }}
        />

        {/* Quick demo credential chips */}
        <View style={styles.demoBlock}>
          <Text style={styles.demoTitle}>Tap to prefill a demo stakeholder account</Text>
          <View style={styles.demoGrid}>
            {DEMO_ACCOUNTS.map((acc) => (
              <TouchableOpacity
                key={acc.email}
                activeOpacity={0.8}
                style={styles.demoChip}
                onPress={() => {
                  setIdentifier(acc.email);
                  setPassword(acc.pass);
                  setErrors({});
                }}
              >
                <Text style={styles.demoChipRole}>{acc.label}</Text>
                <Text style={styles.demoChipEmail}>{acc.email}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: spacing.xl,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.md,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.leafGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  brandName: {
    ...typography.hero,
    color: colors.darkGreen,
  },
  tagline: {
    ...typography.caption,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    maxWidth: 310,
  },
  formCard: {
    padding: spacing.xl,
  },
  formTitle: {
    ...typography.h2,
    marginBottom: 4,
  },
  formSub: {
    ...typography.caption,
    marginBottom: spacing.lg,
  },
  formErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.errorBg,
    borderWidth: 1,
    borderColor: colors.errorBorder,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  formErrorText: {
    flex: 1,
    fontSize: 13,
    color: colors.error,
    fontWeight: '500',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rememberText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.leafGreen,
  },
  signupRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  signupLabel: {
    ...typography.body,
    fontSize: 13.5,
    color: colors.textSecondary,
  },
  demoBlock: {
    marginTop: spacing.lg,
  },
  demoTitle: {
    ...typography.caption,
    fontWeight: '700',
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  demoGrid: {
    gap: spacing.sm,
  },
  demoChip: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  demoChipRole: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.darkGreen,
  },
  demoChipEmail: {
    fontSize: 11.5,
    color: colors.leafGreen,
  },
});
