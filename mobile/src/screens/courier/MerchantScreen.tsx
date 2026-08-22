import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, spacing } from '../../theme/claymorphism'

type Props = {
  route: {
    params: {
      id: string
    }
  }
}

export const MerchantScreen = ({ route }: Props) => {
  const { id } = route.params

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Comercio: {id}</Text>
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
