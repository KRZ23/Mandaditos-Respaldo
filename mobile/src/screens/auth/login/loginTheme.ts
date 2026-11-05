import { Colors } from '../../../theme/colors'

// Tokens del login (docs/login_handoff/SPEC.md §1). Todos salen de
// `theme/colors.ts`: el login y el resto de la app comparten una sola paleta,
// y un tono propio aquí es lo que hacía que el naranja o el rojo de la entrada
// no coincidieran con los de adentro.
export const LOGIN_COLORS = {
  orange: Colors.primary,
  orangePressedShadow: Colors.primaryDark + '99', // 60 %
  ink: Colors.textPrimary,
  muted: Colors.textSecondary,
  placeholder: Colors.textSecondary,
  link: Colors.primaryText,
  fieldBg: Colors.background,
  fieldBorder: Colors.borderWarm,
  errorText: Colors.errorText,
  errorBorder: Colors.error,
  errorFieldBg: Colors.errorSurface,
  errorIcon: Colors.errorText,
  alertBorder: Colors.errorBorder,
  alertBg: Colors.errorSurface,
  cream: Colors.background,
  white: Colors.white,
} as const

export const LOGIN_FONTS = {
  title: 'Baloo2_800ExtraBold',
  semibold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  extrabold: 'Nunito_800ExtraBold',
} as const
