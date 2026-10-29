import { Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { spacing } from '../theme/claymorphism'

/** Lado del FAB de cambio de módulo (`ModuleSwitchFAB`). */
export const FAB_SIZE = 56

/**
 * Espacio que hay que dejar al pie de cada pantalla (ciclo 88).
 *
 * Expo 56 dibuja de borde a borde en Android sin opción de apagarlo, y la app
 * no tiene barra de pestañas inferior que absorba el inset: cada pantalla es
 * responsable de no meterse debajo de la barra del sistema. Con gestos esa
 * barra mide ~16-24 dp y casi no se nota; con los tres botones mide 48 dp y
 * se come el último elemento de las listas y los botones fijos de abajo.
 *
 * Los cuatro valores existen para que ninguna pantalla vuelva a escribir
 * `paddingBottom: 40` a mano: ese número sirve en el teléfono de quien lo
 * escribió y en ningún otro.
 */
export function useBottomSpace() {
  const { bottom } = useSafeAreaInsets()
  return {
    /** El inset crudo de la barra del sistema. */
    inset: bottom,
    /** `paddingBottom` del contenido de un ScrollView/FlatList. */
    scroll: bottom + spacing.xl,
    /** Lo mismo cuando el FAB de módulo flota encima del final de la lista. */
    scrollWithFab: bottom + FAB_SIZE + spacing.md * 2,
    /** `paddingBottom` de un pie fijo: botón de acción, resumen, campo de texto. */
    footer: bottom + spacing.md,
  }
}

/**
 * Margen superior del contenido de un `Modal` con `presentationStyle="pageSheet"`.
 *
 * En iOS esa hoja ya nace debajo de la barra de estado: sumarle `insets.top`
 * dejaba un hueco de ~47 px sobre el encabezado. En Android `pageSheet` no
 * existe y el modal ocupa la pantalla entera, de borde a borde, así que ahí
 * el inset sí hace falta.
 */
export function usePageSheetTop() {
  const { top } = useSafeAreaInsets()
  return Platform.OS === 'ios' ? 0 : top
}
