import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { orderService } from '../../services'
import type { Order, OrderStatus } from '../../types'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>
type Tab = 'activos' | 'historial'

const ACTIVE_STATUSES: OrderStatus[] = [
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
]

const STATUS_LABELS: Record<string, string> = {
  PENDING_ASSIGNMENT: 'Buscando repartidor',
  ASSIGNED: 'Repartidor asignado',
  PICKED_UP: 'Recogido',
  IN_TRANSIT: 'En camino',
  DELIVERED: 'Entregado',
  COMPLETED_CONFIRMED: 'Completado',
  CANCELLED: 'Cancelado',
}

function buildSteps(order: Order): Array<{ label: string; state: 'done' | 'current' | 'pending' }> {
  const steps: Array<{ label: string; state: 'done' | 'current' | 'pending' }> = []
  const statusIdx = ACTIVE_STATUSES.indexOf(order.status)

  steps.push({ label: 'Pedido confirmado', state: statusIdx >= 0 ? 'done' : 'pending' })

  if (order.status === 'ASSIGNED') {
    steps.push({ label: 'Repartidor va al comercio', state: 'current' })
  } else if (ACTIVE_STATUSES.indexOf(order.status) > 1) {
    steps.push({ label: 'Repartidor va al comercio', state: 'done' })
  } else {
    steps.push({ label: 'Esperando repartidor', state: statusIdx >= 0 ? 'current' : 'pending' })
  }

  if (order.status === 'IN_TRANSIT') {
    steps.push({ label: 'En camino a tu dirección', state: 'current' })
  } else if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') {
    steps.push({ label: 'Entregado', state: 'done' })
  } else {
    steps.push({ label: 'En camino a tu dirección', state: 'pending' })
  }

  return steps
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return 'Hoy'
  if (diffDays === 1) return 'Ayer'
  if (diffDays < 7) return `Hace ${diffDays} días`

  return d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })
}

export const CourierOrdersScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [tab, setTab] = useState<Tab>('activos')
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const all = await orderService.list()
      // Solo pedidos de comercio (courier)
      setOrders(all.filter((o) => o.orderKind === 'MERCHANT'))
    } catch (err: any) {
      setError(err?.message || 'No se pudieron cargar los pedidos')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOrders()
  }, [fetchOrders])

  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.includes(o.status)),
    [orders],
  )
  const historyOrders = useMemo(
    () => orders.filter((o) => !ACTIVE_STATUSES.includes(o.status)),
    [orders],
  )

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.tabsContainer}>
          {(['activos', 'historial'] as Tab[]).map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tab, tab === t && styles.tabActive]}
              onPress={() => setTab(t)}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t === 'activos' ? 'Activos' : 'Historial'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text style={styles.loadingText}>Cargando pedidos...</Text>
          </View>
        ) : error ? (
          <View style={styles.errorContainer}>
            <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={[styles.retryButton, clayShadow]} onPress={fetchOrders}>
              <Text style={styles.retryText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        ) : tab === 'activos' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pedidos en Curso</Text>
            {activeOrders.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="bag-check-outline" size={48} color={Colors.textDisabled} />
                <Text style={styles.emptyText}>No tienes pedidos activos</Text>
                <TouchableOpacity onPress={() => navigation.navigate('CourierHome')}>
                  <Text style={styles.emptyAction}>Explorar comercios</Text>
                </TouchableOpacity>
              </View>
            ) : (
              activeOrders.map((order) => (
                <View key={order.id} style={[styles.activeOrderCard, clayShadow]}>
                  <View style={styles.orderHeader}>
                    <View style={styles.orderInfo}>
                      <Text style={styles.orderMerchant}>{order.merchantName || 'Comercio'}</Text>
                      <Text style={styles.orderDetails}>
                        Pedido #{order.id.slice(0, 8)} • {order.itemDescription || 'Pedido'}
                      </Text>
                    </View>
                    <View style={styles.statusBadge}>
                      <Ionicons name="bicycle-outline" size={12} color={Colors.primary} />
                      <Text style={styles.statusText}>{STATUS_LABELS[order.status] || order.status}</Text>
                    </View>
                  </View>

                  <View style={styles.timeline}>
                    {buildSteps(order).map((step, index) => (
                      <View key={step.label} style={styles.stepContainer}>
                        <View style={[
                          styles.stepDot,
                          step.state === 'done' && styles.stepDotDone,
                          step.state === 'current' && styles.stepDotCurrent,
                          step.state === 'pending' && styles.stepDotPending,
                        ]} />
                        {index < buildSteps(order).length - 1 && (
                          <View style={[
                            styles.stepLine,
                            step.state === 'done' && styles.stepLineDone,
                          ]} />
                        )}
                        <Text style={[
                          styles.stepLabel,
                          step.state === 'current' && styles.stepLabelCurrent,
                          step.state === 'pending' && styles.stepLabelPending,
                        ]}>
                          {step.label}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {(order.status === 'ASSIGNED' || order.status === 'IN_TRANSIT') && (
                    <TouchableOpacity
                      style={[styles.trackButton, clayShadow]}
                      onPress={() => navigation.navigate('CourierHome')}
                    >
                      <Ionicons name="location-outline" size={16} color="#FFFFFF" />
                      <Text style={styles.trackButtonText}>Ver seguimiento</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))
            )}
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pedidos Pasados</Text>
            {historyOrders.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="receipt-outline" size={48} color={Colors.textDisabled} />
                <Text style={styles.emptyText}>No tienes pedidos anteriores</Text>
              </View>
            ) : (
              <View style={styles.historyList}>
                {historyOrders.map((order) => (
                  <View key={order.id} style={[styles.historyCard, clayShadow]}>
                    <View style={styles.historyContent}>
                      <View style={styles.historyImage}>
                        <Ionicons name="fast-food-outline" size={24} color={Colors.textDisabled} />
                      </View>
                      <View style={styles.historyInfo}>
                        <Text style={styles.historyMerchant}>{order.merchantName || 'Comercio'}</Text>
                        <Text style={styles.historyDate}>
                          {formatDate(order.createdAt)} • {STATUS_LABELS[order.status] || order.status}
                        </Text>
                        <Text style={styles.historyTotal}>
                          S/ {order.deliveryFee.toFixed(2)} • {order.itemDescription || 'Pedido'}
                        </Text>
                      </View>
                    </View>
                    {order.status === 'COMPLETED_CONFIRMED' && order.merchantId && (
                      <TouchableOpacity
                        style={[styles.reorderButton, clayShadow]}
                        onPress={() => navigation.navigate('Merchant', { id: order.merchantId! })}
                      >
                        <Ionicons name="refresh-outline" size={14} color={Colors.primary} />
                        <Text style={styles.reorderButtonText}>Comprar nuevamente</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
  },
  tabsContainer: {
    flexDirection: 'row',
    margin: spacing.margin,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  section: {
    paddingHorizontal: spacing.margin,
    paddingBottom: spacing.xxl,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  loadingText: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  errorContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: spacing.xxl,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  retryText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  emptyAction: {
    ...typography.bodyBold,
    color: Colors.primary,
  },
  activeOrderCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.lg,
  },
  orderInfo: {
    flex: 1,
  },
  orderMerchant: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  orderDetails: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1ED',
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  timeline: {
    marginLeft: spacing.sm,
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  stepContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.textDisabled,
    marginRight: spacing.md,
  },
  stepDotDone: {
    backgroundColor: Colors.success,
  },
  stepDotCurrent: {
    backgroundColor: Colors.primary,
  },
  stepDotPending: {
    backgroundColor: Colors.border,
  },
  stepLine: {
    position: 'absolute',
    left: 7,
    top: 20,
    width: 2,
    height: 24,
    backgroundColor: Colors.border,
  },
  stepLineDone: {
    backgroundColor: Colors.success,
  },
  stepLabel: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  stepLabelCurrent: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  stepLabelPending: {
    opacity: 0.5,
  },
  trackButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  trackButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  historyList: {
    gap: spacing.md,
  },
  historyCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  historyContent: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  historyImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  historyInfo: {
    flex: 1,
  },
  historyMerchant: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  historyDate: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  historyTotal: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '600',
  },
  reorderButton: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  reorderButtonText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
  },
})
