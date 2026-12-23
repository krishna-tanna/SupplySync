import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows, spacing, typography } from '../../theme';

export function Screen({
  children,
  scroll = false,
  edges = ['top'],
  contentContainerStyle,
  style,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  contentContainerStyle?: ViewStyle;
  style?: ViewStyle;
}) {
  return (
    <SafeAreaView edges={edges} style={[styles.screen, style]}>
      {scroll ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.scrollContent, contentContainerStyle]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.flex, contentContainerStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function AppHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        {onBack && (
          <TouchableOpacity
            onPress={onBack}
            style={styles.backBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.darkGreen} />
          </TouchableOpacity>
        )}
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
}) {
  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onPress}
        style={[styles.card, shadows.card, style]}
      >
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={[styles.card, shadows.card, style]}>{children}</View>;
}

export function PrimaryButton({
  title,
  onPress,
  icon,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const isDisabled = disabled || loading;
  const bgStyle =
    variant === 'primary'
      ? { backgroundColor: colors.leafGreen }
      : variant === 'secondary'
      ? { backgroundColor: colors.lightSage }
      : variant === 'danger'
      ? { backgroundColor: colors.error }
      : variant === 'outline'
      ? { backgroundColor: colors.white, borderWidth: 1.2, borderColor: colors.leafGreen }
      : { backgroundColor: colors.transparent };

  const textColor =
    variant === 'primary' || variant === 'danger'
      ? colors.white
      : variant === 'secondary'
      ? colors.darkGreen
      : colors.leafGreen;

  const height = size === 'sm' ? 38 : size === 'lg' ? 52 : 46;
  const fontSize = size === 'sm' ? 13 : size === 'lg' ? 16 : 14;

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      disabled={isDisabled}
      style={[
        styles.btn,
        { height },
        bgStyle,
        isDisabled && styles.btnDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <View style={styles.btnInner}>
          {icon ? (
            <Ionicons
              name={icon}
              size={size === 'sm' ? 16 : 18}
              color={isDisabled ? colors.disabledText : textColor}
              style={styles.btnIcon}
            />
          ) : null}
          <Text
            style={[
              styles.btnText,
              { fontSize, color: isDisabled ? colors.disabledText : textColor },
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export function Badge({
  label,
  tone = 'neutral',
  icon,
  style,
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'brand';
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}) {
  const palette = {
    neutral: { bg: colors.ivoryDeep, text: colors.textSecondary, border: colors.border },
    brand: { bg: colors.lightSage, text: colors.darkGreen, border: colors.sage },
    success: { bg: colors.successBg, text: colors.success, border: colors.successBorder },
    warning: { bg: colors.warningBg, text: colors.warning, border: colors.warningBorder },
    error: { bg: colors.errorBg, text: colors.error, border: colors.errorBorder },
    info: { bg: colors.infoBg, text: colors.info, border: colors.infoBorder },
  }[tone];

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={12} color={palette.text} style={{ marginRight: 4 }} /> : null}
      <Text style={[styles.badgeText, { color: palette.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function InputField({
  label,
  error,
  hint,
  required,
  rightIcon,
  helpSlot,
  containerStyle,
  style,
  ...rest
}: TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  rightIcon?: React.ReactNode;
  helpSlot?: React.ReactNode;
  containerStyle?: ViewStyle;
}) {
  return (
    <View style={[styles.inputGroup, containerStyle]}>
      <View style={styles.labelRow}>
        <Text style={styles.inputLabel}>
          {label}
          {required ? <Text style={styles.requiredMark}> *</Text> : null}
        </Text>
        {helpSlot}
      </View>
      <View
        style={[
          styles.inputWrap,
          rest.multiline && styles.inputMultilineWrap,
          error ? styles.inputErrorBorder : undefined,
          rest.editable === false ? styles.inputDisabled : undefined,
        ]}
      >
        <TextInput
          placeholderTextColor={colors.textMuted}
          style={[styles.input, rest.multiline && styles.inputMultiline, style]}
          {...rest}
        />
        {rightIcon ? <View style={styles.inputRight}>{rightIcon}</View> : null}
      </View>
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={14} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  style,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      style={[
        styles.chip,
        selected ? styles.chipSelected : styles.chipDefault,
        style,
      ]}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={14}
          color={selected ? colors.white : colors.darkGreen}
          style={{ marginRight: 5 }}
        />
      ) : null}
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : undefined]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
  style,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.sectionHeader, style]}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  tone = 'brand',
  onPress,
  style,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: 'brand' | 'success' | 'warning' | 'error' | 'info';
  onPress?: () => void;
  style?: ViewStyle;
}) {
  const iconBg = {
    brand: colors.lightSage,
    success: colors.successBg,
    warning: colors.warningBg,
    error: colors.errorBg,
    info: colors.infoBg,
  }[tone];
  const iconColor = {
    brand: colors.leafGreen,
    success: colors.success,
    warning: colors.warning,
    error: colors.error,
    info: colors.info,
  }[tone];

  return (
    <Card onPress={onPress} style={[styles.statCard, style] as unknown as ViewStyle}>
      <View style={[styles.statIconWrap, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      {sublabel ? (
        <Text style={styles.statSub} numberOfLines={1}>
          {sublabel}
        </Text>
      ) : null}
    </Card>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  actionTitle,
  onAction,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.emptyWrap}>
      <View style={styles.emptyIconCircle}>
        <Ionicons name={icon} size={28} color={colors.leafGreen} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {actionTitle && onAction ? (
        <PrimaryButton
          title={actionTitle}
          onPress={onAction}
          variant="outline"
          size="sm"
          style={{ marginTop: spacing.md, paddingHorizontal: spacing.xl }}
        />
      ) : null}
    </View>
  );
}

export function DemoBanner({
  text,
  tone = 'info',
  style,
}: {
  text: string;
  tone?: 'info' | 'warning';
  style?: ViewStyle;
}) {
  const isWarn = tone === 'warning';
  return (
    <View
      style={[
        styles.demoBanner,
        {
          backgroundColor: isWarn ? colors.warningBg : colors.lightSage,
          borderColor: isWarn ? colors.warningBorder : colors.sage,
        },
        style,
      ]}
    >
      <Ionicons
        name={isWarn ? 'alert-circle-outline' : 'information-circle-outline'}
        size={16}
        color={isWarn ? colors.warning : colors.leafGreen}
        style={{ marginRight: 8, marginTop: 1 }}
      />
      <Text
        style={[
          styles.demoBannerText,
          { color: isWarn ? colors.darkGreen : colors.darkGreen },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

export function ProgressBar({
  percent,
  color = colors.leafGreen,
  height = 8,
}: {
  percent: number;
  color?: string;
  height?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <View style={[styles.progressTrack, { height, borderRadius: height }]}>
      <View
        style={[
          styles.progressFill,
          { width: `${clamped}%`, backgroundColor: color, borderRadius: height },
        ]}
      />
    </View>
  );
}

export function KeyValueRow({
  label,
  value,
  valueStyle,
}: {
  label: string;
  value: string;
  valueStyle?: ViewStyle;
}) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={[styles.kvValue, valueStyle as any]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.modalOverlay} onPress={onCancel}>
        <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={styles.modalMsg}>{message}</Text>
          <View style={styles.modalActions}>
            <PrimaryButton
              title={cancelLabel}
              onPress={onCancel}
              variant="secondary"
              style={{ flex: 1 }}
            />
            <PrimaryButton
              title={confirmLabel}
              onPress={onConfirm}
              variant={destructive ? 'danger' : 'primary'}
              style={{ flex: 1 }}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.78 : 1}
      onPress={onPress}
      disabled={!onPress}
      style={styles.listRow}
    >
      <View
        style={[
          styles.listRowIcon,
          { backgroundColor: danger ? colors.errorBg : colors.lightSage },
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={danger ? colors.error : colors.leafGreen}
        />
      </View>
      <View style={styles.listRowBody}>
        <Text style={[styles.listRowTitle, danger && { color: colors.error }]}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.listRowSub}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null)}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.ivory,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.ivory,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: spacing.sm,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  headerSubtitle: {
    ...typography.caption,
    marginTop: 1,
  },
  headerRight: {
    marginLeft: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btn: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  btnDisabled: {
    backgroundColor: colors.disabledBg,
    borderColor: colors.border,
  },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnIcon: {
    marginRight: 7,
  },
  btnText: {
    fontWeight: '600',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  inputGroup: {
    marginBottom: spacing.md,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  inputLabel: {
    ...typography.bodySemiBold,
    fontSize: 13,
    color: colors.darkGreen,
  },
  requiredMark: {
    color: colors.error,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1.1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 46,
  },
  inputMultilineWrap: {
    alignItems: 'flex-start',
    paddingVertical: spacing.sm,
    minHeight: 92,
  },
  inputErrorBorder: {
    borderColor: colors.error,
    backgroundColor: '#FFF9F8',
  },
  inputDisabled: {
    backgroundColor: colors.ivoryDeep,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    paddingVertical: 10,
  },
  inputMultiline: {
    minHeight: 74,
    textAlignVertical: 'top',
    paddingTop: 2,
  },
  inputRight: {
    marginLeft: spacing.sm,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 5,
  },
  errorText: {
    fontSize: 12,
    color: colors.error,
    flex: 1,
  },
  hintText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipDefault: {
    backgroundColor: colors.white,
    borderColor: colors.borderStrong,
  },
  chipSelected: {
    backgroundColor: colors.leafGreen,
    borderColor: colors.leafGreen,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.darkGreen,
  },
  chipTextSelected: {
    color: colors.white,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.h3,
    fontSize: 16,
  },
  sectionAction: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.leafGreen,
  },
  statCard: {
    flex: 1,
    padding: spacing.md,
    minWidth: 140,
  },
  statIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  statLabel: {
    ...typography.caption,
    marginTop: 2,
  },
  statSub: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.lightSage,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    ...typography.h3,
    textAlign: 'center',
    marginBottom: 4,
  },
  emptyMessage: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  demoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  progressTrack: {
    width: '100%',
    backgroundColor: colors.lightSage,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: spacing.md,
  },
  kvLabel: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textMuted,
    flexShrink: 0,
  },
  kvValue: {
    ...typography.bodySemiBold,
    fontSize: 13,
    color: colors.darkGreen,
    textAlign: 'right',
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalBox: {
    width: '100%',
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    ...typography.h2,
    marginBottom: spacing.sm,
  },
  modalMsg: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.xl,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  listRowIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRowBody: {
    flex: 1,
  },
  listRowTitle: {
    ...typography.bodySemiBold,
    fontSize: 14.5,
  },
  listRowSub: {
    ...typography.caption,
    marginTop: 2,
  },
});
