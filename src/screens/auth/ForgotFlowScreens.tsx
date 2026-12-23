import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { simulateSendOtp } from '../../services/mockServices';
import { useAppStore } from '../../store/useAppStore';
import { colors, spacing, typography } from '../../theme';
import { validateEmailOrMobile } from '../../utils/validation';
import { AppHeader, Card, DemoBanner, InputField, PrimaryButton, Screen } from '../../components/common/UI';

export function RegisterSuccessScreen({ navigation, route }: any) {
  const email = route?.params?.email || '';
  const fullName = route?.params?.fullName || 'Stakeholder';

  return (
    <Screen edges={['top', 'bottom']} contentContainerStyle={styles.centered}>
      <Card style={styles.successCard}>
        <View style={styles.successCircle}>
          <Ionicons name="checkmark-done" size={40} color={colors.white} />
        </View>
        <Text style={styles.title}>Registration Successful!</Text>
        <Text style={styles.body}>
          Welcome, {fullName}. Your SupplySync AI business account has been created locally.
        </Text>
        <DemoBanner
          text="For security discipline, registration never signs you in automatically. Please enter your credentials manually on the Login screen."
          style={{ marginVertical: spacing.lg }}
        />
        <PrimaryButton
          title="Proceed to Login"
          size="lg"
          icon="log-in-outline"
          onPress={() => navigation.replace('Login', { prefillIdentifier: email })}
          style={{ width: '100%' }}
        />
      </Card>
    </Screen>
  );
}

export function ForgotPasswordScreen({ navigation }: any) {
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);

  const handleSendOtp = async () => {
    const err = validateEmailOrMobile(identifier);
    if (err) {
      setError(err);
      return;
    }
    setError(undefined);
    setLoading(true);
    const res = await simulateSendOtp(identifier);
    setLoading(false);
    navigation.navigate('OtpVerification', {
      identifier: res.sentTo,
      demoCode: res.demoCode,
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title="Forgot Password" subtitle="Account Recovery (Demo)" onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.xl }}>
          <Card>
            <Text style={styles.cardTitle}>Verify your registered account</Text>
            <Text style={styles.cardSub}>
              Enter your registered email address or mobile number to receive a simulated 6-digit OTP code.
            </Text>
            <InputField
              label="Email or Mobile Number"
              required
              placeholder="e.g. aarav@kaveritextiles.in"
              value={identifier}
              onChangeText={(t) => { setIdentifier(t); setError(undefined); }}
              autoCapitalize="none"
              error={error}
            />
            <PrimaryButton
              title="Send Verification OTP"
              icon="mail-outline"
              loading={loading}
              onPress={handleSendOtp}
              style={{ marginTop: spacing.sm }}
            />
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

export function OtpVerificationScreen({ navigation, route }: any) {
  const identifier = route?.params?.identifier || '';
  const demoCode = route?.params?.demoCode || '246810';
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | undefined>();

  const handleVerify = () => {
    if (otp.trim() !== demoCode) {
      setError(`Invalid OTP. Use demo verification code ${demoCode}.`);
      return;
    }
    setError(undefined);
    navigation.navigate('ResetPassword', { identifier });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title="OTP Verification" subtitle="Simulated verification step" onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.xl }}>
          <Card>
            <Text style={styles.cardTitle}>Enter 6-Digit OTP</Text>
            <Text style={styles.cardSub}>
              A simulated OTP was generated for {identifier}.
            </Text>
            <DemoBanner
              text={`Demonstration OTP code: ${demoCode} (no real SMS or email is sent in this frontend phase).`}
              style={{ marginBottom: spacing.md }}
            />
            <InputField
              label="Verification Code (OTP)"
              required
              placeholder="246810"
              value={otp}
              onChangeText={(t) => { setOtp(t); setError(undefined); }}
              keyboardType="number-pad"
              maxLength={6}
              error={error}
            />
            <PrimaryButton
              title="Verify Code"
              icon="shield-checkmark-outline"
              onPress={handleVerify}
              style={{ marginTop: spacing.sm }}
            />
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

export function ResetPasswordScreen({ navigation, route }: any) {
  const identifier = route?.params?.identifier || '';
  const resetPassword = useAppStore((s) => s.resetPassword);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | undefined>();

  const handleReset = async () => {
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    const res = await resetPassword(identifier, newPassword);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    navigation.navigate('Login', { prefillIdentifier: identifier });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader title="Reset Password" subtitle={identifier} onBack={() => navigation.goBack()} />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ paddingTop: spacing.xl }}>
          <Card>
            <Text style={styles.cardTitle}>Set a new password</Text>
            <Text style={styles.cardSub}>
              Choose a password with at least 6 characters, then sign in manually.
            </Text>
            <InputField
              label="New Password"
              required
              secureTextEntry
              placeholder="Enter new password"
              value={newPassword}
              onChangeText={(t) => { setNewPassword(t); setError(undefined); }}
            />
            <InputField
              label="Confirm New Password"
              required
              secureTextEntry
              placeholder="Re-enter new password"
              value={confirm}
              onChangeText={(t) => { setConfirm(t); setError(undefined); }}
              error={error}
            />
            <PrimaryButton
              title="Update Password"
              icon="checkmark-circle-outline"
              onPress={handleReset}
              style={{ marginTop: spacing.sm }}
            />
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    justifyContent: 'center',
    padding: spacing.xl,
  },
  successCard: {
    alignItems: 'center',
    padding: spacing.xxl,
  },
  successCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: colors.leafGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.h1,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
  cardTitle: {
    ...typography.h3,
    marginBottom: 4,
  },
  cardSub: {
    ...typography.caption,
    marginBottom: spacing.lg,
    lineHeight: 19,
  },
});
