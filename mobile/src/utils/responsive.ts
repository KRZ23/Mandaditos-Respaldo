import { useWindowDimensions } from 'react-native'

/**
 * Hook reactivo que reemplaza Dimensions.get('window').
 * Re-calculará layout al rotar el dispositivo o cambiar tamaño de ventana.
 */
export function useScreenDimensions() {
  const { width, height } = useWindowDimensions()
  return { width, height }
}

/**
 * Porcentaje del ancho de pantalla.
 * Ej: pctWidth(90) → 90% del ancho.
 */
export function pctWidth(pct: number, screenW: number): number {
  return Math.round((screenW * pct) / 100)
}

/**
 * Ancho de卡片 responsive.
 * - ≤360px: 78% del ancho (pantallas pequeñas)
 * - ≤400px: 82%
 * - >400px: 85%
 */
export function responsiveCardWidth(screenW: number): number {
  if (screenW <= 360) return Math.round(screenW * 0.78)
  if (screenW <= 400) return Math.round(screenW * 0.82)
  return Math.round(screenW * 0.85)
}

/**
 * Padding horizontal responsive.
 * - ≤360px: 12px
 * - ≤400px: 16px
 * - >400px: 20px
 */
export function responsivePadding(screenW: number): number {
  if (screenW <= 360) return 12
  if (screenW <= 400) return 16
  return 20
}

/**
 * Top padding para headers, respeta status bar.
 * safeAreaTop de SafeAreaView + margen base.
 */
export function responsiveHeaderTop(safeAreaTop: number): number {
  return Math.max(safeAreaTop, 20)
}
