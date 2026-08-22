import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, spacing } from '../../theme/claymorphism'

type Props = {
  route: {
    params: {
      merchantId: string
      productId: string
    }
  }
}

export const ProductScreen = ({ route }: Props) => {
  const { merchantId, productId } = route.params

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Producto: {productId}</Text>
      <Text style={styles.subtitle}>Comercio: {merchantId}</Text>
      <Text style={styles.subtitle}>Pantalla en desarrollo</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  title: {
    ...typography.headline,
    marginBottom: spacing.sm,
  },
  subtitle: {
    ...typography.body,
    color: Colors.textSecondary,
  },
})
