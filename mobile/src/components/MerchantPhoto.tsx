import React from 'react'
import { Image, View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { merchantImageUrl } from '../utils/merchantImage'
import { Colors } from '../theme/colors'

/** Foto del catálogo: admite URL o nombre servido por el backend y ofrece un respaldo. */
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
}) => {
  const source = merchantImageUrl(uri)
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => setFailed(false), [source])
  return (
  <View style={[style, styles.recorte]}>
    {source && !failed ? (
      <Image onError={() => setFailed(true)} source={{ uri: source }} style={StyleSheet.absoluteFill} resizeMode="cover" />
    ) : (
      <Ionicons name={iconName} size={iconSize} color={Colors.textDisabled} />
    )}
  </View>
  )
}

const styles = StyleSheet.create({
  recorte: { overflow: 'hidden' },
})
