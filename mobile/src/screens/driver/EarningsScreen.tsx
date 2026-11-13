import { useFocusEffect } from '@react-navigation/native'
import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, StyleSheet, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import { orderService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import type { CompletedDelivery } from '../../services/orderService'
import { useBottomSpace } from '../../hooks/useBottomSpace'

export const EarningsScreen = () => {
  const bottomSpace = useBottomSpace()
  const [deliveries, setDeliveries] = useState<CompletedDelivery[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await orderService.getDriverEarnings()
      setDeliveries(data)
    } catch (err) {
      // Sin esto, un fallo de red se veía igual que "todavía no ganaste nada":
      // lista vacía y ninguna pista de que la consulta ni siquiera llegó.
      notifyError(err, 'No pudimos cargar tus ganancias')
      // keep previous data on failure
    }
  }, [])

  // Al entrar se relee: el estado lo mueven otros desde afuera y llegar con
  // datos de la visita anterior es engañoso.
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load]),
  )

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
      contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
    >
      <AppHeader title="Mis Ganancias" />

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
          Cobras la tarifa directamente al cliente cuando entregas el encargo.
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
    // Fondo sólido: `warningBg` es translúcido y con sombra se veía gris.
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.warningBorder,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: radius.md,
    ...clayShadow,
  },
  infoText: {
    fontFamily: 'NunitoSans_400Regular',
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
