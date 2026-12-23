import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GUIDED_TOUR_STEPS, ROLE_META } from '../../constants';
import { useAppStore } from '../../store/useAppStore';
import { colors, radius, spacing, typography } from '../../theme';
import { PrimaryButton } from '../common/UI';

export function GuidedTourModal() {
  const showWelcome = useAppStore((s) => s.showWelcomeTourPrompt);
  const showTour = useAppStore((s) => s.showTourModal);
  const currentUser = useAppStore((s) => s.currentUser);
  const startTour = useAppStore((s) => s.startTour);
  const dismissTourPrompt = useAppStore((s) => s.dismissTourPrompt);
  const completeTour = useAppStore((s) => s.completeTour);

  const [stepIndex, setStepIndex] = useState(0);

  const step = GUIDED_TOUR_STEPS[stepIndex] ?? GUIDED_TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === GUIDED_TOUR_STEPS.length - 1;
  const roleTip =
    currentUser && step.roleTip ? step.roleTip[currentUser.activeRole] : undefined;

  const handleFinish = async () => {
    setStepIndex(0);
    await completeTour();
  };

  const handleSkip = async () => {
    setStepIndex(0);
    await dismissTourPrompt(true);
  };

  return (
    <>
      {/* Welcome Prompt shown after first login */}
      <Modal
        visible={showWelcome}
        transparent
        animationType="fade"
        onRequestClose={handleSkip}
      >
        <Pressable style={styles.overlay} onPress={() => {}}>
          <View style={styles.card}>
            <View style={styles.heroIcon}>
              <Ionicons name="leaf" size={30} color={colors.leafGreen} />
            </View>
            <Text style={styles.welcomeTitle}>Welcome to SupplySync AI!</Text>
            <Text style={styles.welcomeSub}>
              {currentUser
                ? `Hi ${currentUser.fullName.split(' ')[0]}, you are signed in as ${ROLE_META[currentUser.activeRole].label}. Let's take a quick tour to help you understand your supply chain workspace.`
                : "Let's take a quick tour to help you understand your supply chain workspace."}
            </Text>
            <View style={styles.btnCol}>
              <PrimaryButton title="Start Tour" icon="play-outline" onPress={() => { setStepIndex(0); startTour(); }} />
              <PrimaryButton title="Skip Tour" variant="secondary" onPress={handleSkip} />
            </View>
          </View>
        </Pressable>
      </Modal>

      {/* Step-by-step walkthrough */}
      <Modal
        visible={showTour}
        transparent
        animationType="slide"
        onRequestClose={handleSkip}
      >
        <Pressable style={styles.overlay} onPress={() => {}}>
          <View style={styles.card}>
            <View style={styles.tourTop}>
              <View style={styles.stepPill}>
                <Text style={styles.stepPillText}>
                  Step {stepIndex + 1} of {GUIDED_TOUR_STEPS.length}
                </Text>
              </View>
              <TouchableOpacity onPress={handleSkip} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.skipText}>Skip</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.heroIcon}>
              <Ionicons name={step.icon as any} size={30} color={colors.leafGreen} />
            </View>

            <Text style={styles.stepTitle}>{step.title}</Text>
            <Text style={styles.stepDesc}>{step.description}</Text>

            {roleTip ? (
              <View style={styles.roleTipBox}>
                <Ionicons name="sparkles-outline" size={15} color={colors.leafGreen} />
                <Text style={styles.roleTipText}>
                  Tip for {currentUser ? ROLE_META[currentUser.activeRole].shortLabel : 'you'}: {roleTip}
                </Text>
              </View>
            ) : null}

            {/* Progress dots */}
            <View style={styles.dots}>
              {GUIDED_TOUR_STEPS.map((s, idx) => (
                <View
                  key={s.id}
                  style={[
                    styles.dot,
                    idx === stepIndex && styles.dotActive,
                    idx < stepIndex && styles.dotDone,
                  ]}
                />
              ))}
            </View>

            <View style={styles.navRow}>
              <PrimaryButton
                title="Back"
                variant="secondary"
                disabled={isFirst}
                onPress={() => setStepIndex((i) => Math.max(0, i - 1))}
                style={{ flex: 1 }}
              />
              {isLast ? (
                <PrimaryButton
                  title="Finish"
                  icon="checkmark-outline"
                  onPress={handleFinish}
                  style={{ flex: 1 }}
                />
              ) : (
                <PrimaryButton
                  title="Next"
                  icon="arrow-forward-outline"
                  onPress={() => setStepIndex((i) => Math.min(GUIDED_TOUR_STEPS.length - 1, i + 1))}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tourTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  stepPill: {
    backgroundColor: colors.lightSage,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.darkGreen,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  welcomeTitle: {
    ...typography.h1,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  welcomeSub: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.xl,
  },
  stepTitle: {
    ...typography.h2,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  stepDesc: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.md,
  },
  roleTipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.sage,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  roleTipText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.darkGreen,
    lineHeight: 18,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginVertical: spacing.md,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.borderStrong,
  },
  dotDone: {
    backgroundColor: colors.sage,
  },
  dotActive: {
    width: 22,
    backgroundColor: colors.leafGreen,
  },
  btnCol: {
    gap: spacing.sm,
  },
  navRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
});
