export const Colors = {
  // Brand
  primary: '#FF6B40',        // Coral CTA
  primaryDark: '#E85A30',    // Darker coral (pressed)
  success: '#00BFA6',        // Teal
  warning: '#FFB020',        // Amber
  error: '#FF4757',
  info: '#3B82F6',

  // Backgrounds (Light/Warm — Claymorphism)
  background: '#FFF5F0',     // Warm cream
  surface: '#FFFFFF',        // White cards
  surfaceElevated: '#FFFFFF',
  border: '#F0E6F6',         // Soft lavender border

  // Text
  textPrimary: '#2D1B4E',    // Deep purple
  textSecondary: '#6B5B7B',  // Muted purple
  textDisabled: '#A89BB5',   // Light purple

  // Semantic
  online: '#00BFA6',
  offline: '#6B7280',
  mapRoute: '#FF6B40',
  mapStore: '#FFB020',
  mapDelivery: '#00BFA6',
};

// React Navigation Theme — Light/Warm for Claymorphism
export const NavigationTheme = {
  dark: false,
  colors: {
    primary: Colors.primary,
    background: Colors.background,
    card: Colors.surface,
    text: Colors.textPrimary,
    border: Colors.border,
    notification: Colors.primary,
  },
  fonts: {
    regular: { fontFamily: 'NunitoSans_400Regular', fontWeight: '400' as const },
    medium: { fontFamily: 'NunitoSans_500Medium', fontWeight: '500' as const },
    bold: { fontFamily: 'NunitoSans_700Bold', fontWeight: '700' as const },
    heavy: { fontFamily: 'NunitoSans_800ExtraBold', fontWeight: '900' as const },
  },
};

// Keep backward compatibility
export const NavigationDarkTheme = NavigationTheme;
