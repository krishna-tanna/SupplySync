export const colors = {
  // Brand & Neutrals (SupplySync AI palette)
  ivory: '#F7F5EC',
  ivoryDeep: '#EFECE0',
  white: '#FFFFFF',
  card: '#FFFFFF',
  leafGreen: '#477A50',
  leafGreenDark: '#36603E',
  leafGreenSoft: '#5D9166',
  darkGreen: '#263A2B',
  sage: '#A9B99B',
  lightSage: '#E7EDE1',
  lightSageAlt: '#DCE5D4',
  border: '#E6E5DC',
  borderStrong: '#D3D1C4',

  // Text
  textPrimary: '#263A2B',
  textSecondary: '#4F6152',
  textMuted: '#728074',
  textInverse: '#FFFFFF',

  // Semantic
  success: '#3F7D4C',
  successBg: '#E6F2E8',
  successBorder: '#B9D8BF',

  warning: '#B57B1C',
  warningBg: '#FBF2DE',
  warningBorder: '#EBD39D',

  error: '#B3433B',
  errorBg: '#FBEAE8',
  errorBorder: '#E7B9B5',

  info: '#3B6E7D',
  infoBg: '#E6F0F3',
  infoBorder: '#B6D1D9',

  // Overlays & Misc
  overlay: 'rgba(38, 58, 43, 0.55)',
  overlayLight: 'rgba(38, 58, 43, 0.12)',
  disabledBg: '#ECEBE3',
  disabledText: '#9AA39B',
  transparent: 'transparent',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const typography = {
  hero: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  h1: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  h2: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  h3: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600' as const,
    color: colors.textPrimary,
  },
  bodyLarge: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '400' as const,
    color: colors.textPrimary,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400' as const,
    color: colors.textPrimary,
  },
  bodyMedium: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500' as const,
    color: colors.textPrimary,
  },
  bodySemiBold: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600' as const,
    color: colors.textPrimary,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500' as const,
    color: colors.textSecondary,
  },
  micro: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600' as const,
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
} as const;

export const shadows = {
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  card: {
    shadowColor: '#263A2B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#263A2B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
  },
} as const;

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadows,
} as const;

export type Theme = typeof theme;
