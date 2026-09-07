import { StyleSheet, Platform } from 'react-native';
import { Colors } from './colors';

/**
 * Claymorphism design tokens and shared styles.
 *
 * Soft 3D clay-like appearance:
 * - Rounded shapes (20-24px min)
 * - Inner shadows / highlights
 * - Pastel warm palette
 * - No hard edges, no visible borders
 */

// ─── Shadow Helpers ──────────────────────────────────────────

/** Outer shadow — lifts element off background */
export const clayShadow = {
  shadowColor: Colors.textPrimary,
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.08,
  shadowRadius: 12,
  elevation: 4,
};

/** Tinted shadow — for primary buttons / FABs */
export const clayPrimaryShadow = {
  shadowColor: Colors.primary,
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.20,
  shadowRadius: 16,
  elevation: 6,
};

/** Inner glow — simulated via border + opacity (RN limitation) */
export const clayInnerHighlight = {
  borderWidth: 1,
  borderColor: 'rgba(255, 255, 255, 0.6)',
};

// ─── Typography Scale ────────────────────────────────────────

export const typography = StyleSheet.create({
  display: {
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 32,
    fontWeight: '800',
    lineHeight: 40,
    letterSpacing: -0.5,
    color: Colors.textPrimary,
  },
  headline: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 32,
    color: Colors.textPrimary,
  },
  title: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 28,
    color: Colors.textPrimary,
  },
  body: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 16,
    fontWeight: '400',
    lineHeight: 24,
    color: Colors.textPrimary,
  },
  bodyBold: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 24,
    color: Colors.textPrimary,
  },
  caption: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 20,
    color: Colors.textSecondary,
  },
  small: {
    fontFamily: 'NunitoSans_500Medium',
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    color: Colors.textSecondary,
  },
  metric: {
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 36,
    color: Colors.textPrimary,
  },
});

// ─── Spacing Scale ───────────────────────────────────────────

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  gutter: 16,
  margin: 20,
};

// ─── Border Radius ───────────────────────────────────────────

export const radius = {
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  full: 9999,
};

// ─── Common Component Styles ─────────────────────────────────

export const clay = StyleSheet.create({
  // ── Page containers ──
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // ── Cards ──
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    ...clayShadow,
  },
  cardCompact: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm + 4,
    ...clayShadow,
  },

  // ── Inputs ──
  input: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: 'NunitoSans_400Regular',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },

  // ── Primary Button ──
  buttonPrimary: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    ...clayPrimaryShadow,
  },
  buttonPrimaryText: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // ── Secondary / Ghost Button ──
  buttonSecondary: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  buttonSecondaryText: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 16,
    fontWeight: '700',
    color: Colors.primary,
  },

  // ── Header ──
  header: {
    paddingTop: 20,
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    ...clayShadow,
  },

  // ── FAB ──
  fab: {
    position: 'absolute',
    right: spacing.margin,
    bottom: spacing.margin,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayPrimaryShadow,
  },

  // ── Chips / Badges ──
  chip: {
    backgroundColor: Colors.primary + '15',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  // ── Dividers ──
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: spacing.sm,
  },

  // ── Tab Bar override ──
  tabBar: {
    backgroundColor: Colors.surface,
    borderTopWidth: 0,
    ...Platform.select({
      ios: {
        shadowColor: Colors.textPrimary,
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
    }),
  },
});
