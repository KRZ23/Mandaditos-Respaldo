import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { useBottomSpace } from '../../../hooks/useBottomSpace'
import { WAVES_BASE_COLOR, WAVES_PHONE_XML } from './mapXml'

// ============================================================
// Las olas del pie (2026-11-09)
// ============================================================
// Login, crear cuenta, recuperar contraseña y el menú lateral cierran con las
// mismas olas. En Android la app dibuja de borde a borde: con los tres botones
// la barra del sistema mide 48 dp y tapaba casi toda la ola (de ~57 dp solo
// asomaban ~9). Ahí la ola se levanta por encima de la barra y lo de abajo se
// rellena con el mismo azul, así se ve entera y los botones quedan sobre agua.
// En iOS la ola sigue pegada al borde: el indicador de inicio es una línea
// fina y no tapa nada.

/** Alto de la ola para un ancho dado (el SVG es de 402 × 64). */
export const alturaOlas = (ancho: number) => (64 * ancho) / 402

/** Lo que ocupan las olas desde el borde de abajo, contando el relleno de Android. */
export function useAlturaOlas(ancho: number): number {
  const { inset } = useBottomSpace()
  return alturaOlas(ancho) + (Platform.OS === 'android' ? inset : 0)
}

export const BottomWaves = ({ width, opacity = 1 }: { width: number; opacity?: number }) => {
  const { inset } = useBottomSpace()
  const alto = alturaOlas(width)
  const relleno = Platform.OS === 'android' ? inset : 0
  if (width <= 0) return null
  return (
    <View
      style={[styles.capa, { height: alto + relleno, opacity }]}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <SvgXml xml={WAVES_PHONE_XML} width={width} height={alto} preserveAspectRatio="none" />
      {relleno > 0 && <View style={{ height: relleno, backgroundColor: WAVES_BASE_COLOR }} />}
    </View>
  )
}

const styles = StyleSheet.create({
  capa: { position: 'absolute', left: 0, right: 0, bottom: 0 },
})
