import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, spacing } from '../../theme/claymorphism'

export const CheckoutScreen = () => {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Pago</Text>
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
