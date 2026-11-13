import React from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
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

/**
 * `inline` (2026-11-12): en vez de quedar fija al pie de la pantalla, va en el
 * flujo, como último elemento de un scroll. Así cierra el contenido al llegar
 * al final y no tapa nada mientras se desplaza. El scroll no debe sumar su
 * propio margen de abajo: el relleno de Android ya lo pone la ola.
 */
export const BottomWaves = ({
  width,
  opacity = 1,
  inline = false,
  style,
}: {
  width: number
  opacity?: number
  inline?: boolean
  style?: StyleProp<ViewStyle>
}) => {
  const { inset } = useBottomSpace()
  const alto = alturaOlas(width)
  const relleno = Platform.OS === 'android' ? inset : 0
  if (width <= 0) return null
  return (
    <View
      style={[inline ? { width, overflow: 'hidden' } : styles.capa, { height: alto + relleno, opacity }, style]}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {/* 1 px de más a cada lado: el borde del SVG sale con antialiasing y, entre
          dos pantallas del pager, dejaba una línea clara en la unión. */}
      <SvgXml xml={WAVES_PHONE_XML} width={width + 2} height={alto} preserveAspectRatio="none" style={styles.sinBorde} />
      {relleno > 0 && <View style={{ height: relleno, backgroundColor: WAVES_BASE_COLOR }} />}
    </View>
  )
}

const styles = StyleSheet.create({
  capa: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  sinBorde: { marginLeft: -1 },
})
