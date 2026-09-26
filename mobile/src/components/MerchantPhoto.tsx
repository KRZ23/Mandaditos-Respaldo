import React from 'react'
import { Image, View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'

/**
 * Foto del comercio, o el ícono de siempre si no tiene.
 *
 * `logoFileName` llega como URL completa: así lo usaba ya `CategoryScreen`, y
 * así lo cargan los comercios de prueba. La portada del Courier y la ficha del
 * comercio dibujaban el ícono aunque hubiera foto; ahora comparten esta pieza.
 */
export const MerchantPhoto = ({
  uri,
  style,
  iconName = 'storefront-outline',
  iconSize = 32,
}: {
  uri: string | null | undefined
  style: StyleProp<ViewStyle>
  iconName?: React.ComponentProps<typeof Ionicons>['name']
  iconSize?: number
}) => (
  <View style={[style, styles.recorte]}>
    {uri ? (
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
    ) : (
      <Ionicons name={iconName} size={iconSize} color={Colors.textDisabled} />
    )}
  </View>
)

const styles = StyleSheet.create({
  recorte: { overflow: 'hidden' },
})
