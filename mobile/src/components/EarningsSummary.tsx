import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, clayShadow, typography, radius } from '../theme/claymorphism'

interface EarningsSummaryProps {
  totalEarnings: number
  deliveryCount: number
  averagePerDelivery: number
  period?: string
}

export const EarningsSummary = ({
  totalEarnings,
  deliveryCount,
  averagePerDelivery,
  period,
}: EarningsSummaryProps) => {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="wallet-outline" size={24} color={Colors.success} />
        {period && <Text style={styles.period}>{period}</Text>}
      </View>
      <Text style={styles.amount}>S/ {totalEarnings.toFixed(2)}</Text>
      <View style={styles.row}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{deliveryCount}</Text>
          <Text style={styles.statLabel}>Entregas</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.stat}>
          <Text style={styles.statValue}>S/ {averagePerDelivery.toFixed(2)}</Text>
          <Text style={styles.statLabel}>Promedio</Text>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    ...clayShadow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  period: {
    ...typography.caption,
    fontWeight: '600',
    marginLeft: 8,
  },
  amount: {
    ...typography.metric,
    marginBottom: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  divider: {
    width: 1,
    height: 32,
    backgroundColor: Colors.border,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  statLabel: {
    ...typography.small,
    marginTop: 2,
  },
})
