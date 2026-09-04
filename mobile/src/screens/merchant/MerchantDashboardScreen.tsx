import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { useAuthStore } from '../../store/authStore'
import { apiService } from '../../services'

interface MerchantInfo {
  id: string
  name: string
  available: { abierto: boolean; motivo: string }
}

interface KitchenOrder {
  id: string
  status: string
  createdAt: string
  items: Array<{ name: string; quantity: number; note?: string }>
  deliveryAddress: string
  prepMinutes: number | null
}

export const MerchantDashboardScreen = () => {
  const user = useAuthStore((s) => s.user)
  const [merchant, setMerchant] = useState<MerchantInfo | null>(null)
  const [orders, setOrders] = useState<KitchenOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setError(null)
    try {
      const res = await apiService.get<{ merchants: Array<{ id: string; name: string }> }>(
        '/my-merchants',
      )
      if (res.merchants.length === 0) {
        setError('No tienes comercios asignados.')
        setLoading(false)
        return
      }
      const m = res.merchants[0]
      const [merchantData, ordersData] = await Promise.all([
        apiService.get<MerchantInfo>(`/merchant/${m.id}`),
        apiService.get<{ orders: KitchenOrder[] }>(`/merchant/${m.id}/orders`),
      ])
      setMerchant(merchantData)
      setOrders(ordersData.orders)
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar los datos')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const onRefresh = useCallback(() => {
    setRefreshing(true)
    fetchData()
  }, [fetchData])

  const toggleOpen = useCallback(async () => {
    if (!merchant) return
    try {
      await apiService.put(`/merchant/${merchant.id}/open`, {
        open: !merchant.available.abierto,
      })
      setMerchant((prev) =>
        prev
          ? {
              ...prev,
              available: {
                abierto: !prev.available.abierto,
                motivo: !prev.available.abierto ? 'Abierto' : 'Cerrado',
              },
            }
          : prev,
      )
    } catch (err: any) {
      setError(err?.message || 'No se pudo cambiar el estado')
    }
  }, [merchant])

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  if (error && !merchant) {
    return (
      <View style={styles.centered}>
        <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={[styles.retryButton, clayShadow]} onPress={fetchData}>
          <Text style={styles.retryText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  const pendingOrders = orders.filter((o) => o.status === 'CONFIRMED' || o.status === 'PREPARING')
  const readyOrders = orders.filter((o) => o.status === 'READY')

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
    >
      {merchant && (
        <View style={[styles.headerCard, clayShadow]}>
          <View style={styles.headerInfo}>
            <Text style={styles.merchantName}>{merchant.name}</Text>
            <Text style={styles.merchantStatus}>
              {merchant.available.abierto ? 'Abierto' : 'Cerrado'}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.toggleButton, { backgroundColor: merchant.available.abierto ? Colors.error : Colors.success }]}
            onPress={toggleOpen}
          >
            <Text style={styles.toggleText}>
              {merchant.available.abierto ? 'Cerrar' : 'Abrir'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>
          Pendientes ({pendingOrders.length})
        </Text>
        {pendingOrders.length === 0 ? (
          <Text style={styles.emptyText}>No hay pedidos pendientes.</Text>
        ) : (
          pendingOrders.map((order) => (
            <View key={order.id} style={[styles.orderCard, clayShadow]}>
              <View style={styles.orderHeader}>
                <Text style={styles.orderId}>#{order.id.slice(0, 8)}</Text>
                <Text style={styles.orderTime}>{order.createdAt}</Text>
              </View>
              {order.items.map((item, idx) => (
                <Text key={idx} style={styles.orderItem}>
                  {item.quantity}x {item.name}{item.note ? ` (${item.note})` : ''}
                </Text>
              ))}
              <Text style={styles.orderAddress}>{order.deliveryAddress}</Text>
            </View>
          ))
        )}
      </View>

      {readyOrders.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Listos ({readyOrders.length})</Text>
          {readyOrders.map((order) => (
            <View key={order.id} style={[styles.orderCard, styles.readyCard, clayShadow]}>
              <View style={styles.orderHeader}>
                <Text style={styles.orderId}>#{order.id.slice(0, 8)}</Text>
                <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.bottomSpacer} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.xl,
  },
  retryText: {
    ...typography.bodyBold,
    color: Colors.surface,
  },
  headerCard: {
    backgroundColor: Colors.surface,
    margin: spacing.margin,
    borderRadius: radius.xl,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.title,
    marginBottom: 4,
  },
  merchantStatus: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  toggleButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
  },
  toggleText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  section: {
    paddingHorizontal: spacing.margin,
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  orderCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  readyCard: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.success,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  orderId: {
    ...typography.bodyBold,
  },
  orderTime: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  orderItem: {
    ...typography.body,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  orderAddress: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: spacing.sm,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  bottomSpacer: {
    height: spacing.xxl,
  },
})
