export const Colors = {
  // Brand
  primary: '#FF6B40', // Coral Mandaditos (CTA)
  primaryHover: '#E85A30',
  success: '#00BFA6', // Teal Confianza
  warning: '#FFB020', // Ámbar Apetito
  error: '#FF4757',
  info: '#3B82F6',

  // Backgrounds (Dark Mode First)
  background: '#0D1117',
  surface: '#1C2333',
  surfaceElevated: '#252B3B',
  border: '#2D3548',

  // Text
  textPrimary: '#FFFFFF',
  textSecondary: '#9BA3B5',
  textDisabled: '#4A5568',

  // Semantic
  online: '#00BFA6',
  offline: '#6B7280',
  mapRoute: '#FF6B40',
  mapStore: '#FFB020',
  mapDelivery: '#00BFA6',
};

// React Navigation Theme adapter
export const NavigationDarkTheme = {
  dark: true,
  colors: {
    primary: Colors.primary,
    background: Colors.background,
    card: Colors.surface,
    text: Colors.textPrimary,
    border: Colors.border,
    notification: Colors.primary,
  },
  fonts: {
    regular: { fontFamily: 'System', fontWeight: '400' as const },
    medium: { fontFamily: 'System', fontWeight: '500' as const },
    bold: { fontFamily: 'System', fontWeight: '700' as const },
    heavy: { fontFamily: 'System', fontWeight: '900' as const },
  },
};
