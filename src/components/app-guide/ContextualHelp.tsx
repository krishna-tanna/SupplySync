import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CONTEXTUAL_HELP } from '../../constants';
import { colors, radius, spacing, typography } from '../../theme';

export function HelpIcon({ topic }: { topic: keyof typeof CONTEXTUAL_HELP }) {
  const [open, setOpen] = useState(false);
  const info = CONTEXTUAL_HELP[topic];
  if (!info) return null;

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={styles.iconBtn}
        accessibilityLabel={`Help: ${info.title}`}
      >
        <Ionicons name="information-circle-outline" size={17} color={colors.leafGreen} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.headRow}>
              <View style={styles.badgeCircle}>
                <Ionicons name="bulb-outline" size={18} color={colors.leafGreen} />
              </View>
              <Text style={styles.title}>{info.title}</Text>
            </View>
            <Text style={styles.body}>{info.body}</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={() => setOpen(false)}>
              <Text style={styles.closeText}>Got it</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    paddingHorizontal: 2,
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  sheet: {
    width: '100%',
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  badgeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typography.h3,
    flex: 1,
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 22,
    marginBottom: spacing.lg,
  },
  closeBtn: {
    alignSelf: 'flex-end',
    backgroundColor: colors.leafGreen,
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  closeText: {
    color: colors.white,
    fontWeight: '600',
    fontSize: 14,
  },
});
