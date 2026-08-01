import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, StyleSheet, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import { orderService } from '../../services'
import type { CompletedDelivery } from '../../services/orderService'

export const EarningsScreen = () => {
  const insets = useSafeAreaInsets()
  const [deliveries, setDeliveries] = useState<CompletedDelivery[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await orderService.getDriverEarnings()
      setDeliveries(data)
    } catch {
      // keep previous data on failure
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const onRefresh = async () => {
    setIsRefreshing(true)
    await load()
    setIsRefreshing(false)
  }

  const totalEarnings = deliveries.reduce((sum, d) => sum + d.earnings, 0)
  const deliveryCount = deliveries.length

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
    >
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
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
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  title: {
    ...typography.headline,
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...clayShadow,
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
    ...typography.small,
  },
  summaryValue: {
    ...typography.metric,
    fontSize: 24,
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
    backgroundColor: '#FFB02012',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: radius.md,
    ...clayShadow,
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
    ...typography.bodyBold,
  },
  emptySubtitle: {
    ...typography.caption,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
})
