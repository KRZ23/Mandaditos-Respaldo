import React from 'react'
import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { formatCurrency } from '../../utils'

interface CompletedDelivery {
  id: string
  description: string
  date: string
  earnings: number
}

const MOCK_DELIVERIES: CompletedDelivery[] = []

export const EarningsScreen = () => {
  const totalEarnings = MOCK_DELIVERIES.reduce((sum, d) => sum + d.earnings, 0)
  const deliveryCount = MOCK_DELIVERIES.length

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Mis Ganancias</Text>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Ionicons name="wallet-outline" size={24} color={Colors.success} />
            <Text style={styles.summaryLabel}>Total ganado</Text>
            <Text style={styles.summaryValue}>{formatCurrency(totalEarnings)}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Ionicons name="bicycle-outline" size={24} color={Colors.primary} />
            <Text style={styles.summaryLabel}>Entregas</Text>
            <Text style={styles.summaryValue}>{deliveryCount}</Text>
          </View>
        </View>
      </View>

      <View style={styles.infoCard}>
        <Ionicons name="information-circle-outline" size={20} color={Colors.warning} />
        <Text style={styles.infoText}>
          Las ganancias se liberan después de que el cliente confirma la entrega.
          El pago se realiza a través de Stripe Connect.
        </Text>
      </View>

      {deliveryCount === 0 && (
        <View style={styles.emptyContainer}>
          <Ionicons name="receipt-outline" size={48} color={Colors.textDisabled} />
          <Text style={styles.emptyTitle}>Sin entregas completadas</Text>
          <Text style={styles.emptySubtitle}>
            Completas entregas para ver tus ganancias aquí
          </Text>
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingBottom: 40,
  },
  header: {
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  summaryRow: {
    flexDirection: 'row',
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 20,
    gap: 4,
  },
  summaryLabel: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  summaryDivider: {
    width: 1,
    backgroundColor: Colors.border,
    marginVertical: 16,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.warning + '15',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.warning + '30',
  },
  infoText: {
    fontSize: 13,
    color: Colors.textPrimary,
    flex: 1,
    lineHeight: 18,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingTop: 48,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  emptySubtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
})
