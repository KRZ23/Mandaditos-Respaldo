import React from 'react'
import { StyleSheet, Text, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { avisar } from '../../store/dialogoStore'
import { Colors } from '../../theme/colors'

// ============================================================
// Comisión por pasarela, explicada (2026-11-15)
// ============================================================
// Los precios de la carta ya traen la parte porcentual de la comisión; el
// desglose suma la parte fija por pedido. El ⓘ dice qué es y quién la cobra:
// los reguladores de la región sancionaron a otras apps por "tarifas" que no
// explicaban su composición ni aparecían hasta el pago.

export function explicarComision() {
  void avisar(
    'Comisión por pasarela',
    'Es lo que cobra Mercado Pago por pagar con tarjeta o Yape. No es de Mandaditos: con ella al local le llega el precio completo de su carta.\n\nLos precios que ves en la carta ya la incluyen en parte; aquí se suma lo que va por pedido. Si el local cobra por QR, no se cobra.',
  )
}

/** "Comisión por pasarela ⓘ": la etiqueta del desglose, tocable. */
export const ComisionLabel = ({ style }: { style?: object }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel="Comisión por pasarela. Ver qué es"
    onPress={explicarComision}
    style={styles.row}
    hitSlop={8}
  >
    <Text style={style}>Comisión por pasarela</Text>
    <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
  </TouchableOpacity>
)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
})
