import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { OrderListSkeleton } from '../../components/skeleton'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import { getTrackingSocket } from '../../ws/trackingSocket'
import type { Order, OrderStatus } from '../../types'
import {courierStages} from '../../utils/courierStages'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { orderService } from '../../services'
import { errorMessage } from '../../utils/errorMessage'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>
type Tab = 'activos' | 'historial'

// `PREPARING` faltaba, y es donde vive un pedido de comercio desde que se paga
// hasta que la cocina marca LISTO: sin él, el pedido recién hecho aparecía en
// "historial" justo mientras el cliente espera su comida.
const ACTIVE_STATUSES: OrderStatus[] = [
  'PREPARING',
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
]

/** Pedido de comercio creado y todavía sin pagar: la cocina no lo ve (ciclo 81). */
function faltaPagar(order: Order): boolean {
  return (
    order.orderKind === 'MERCHANT' &&
    order.paymentStatus !== 'paid' &&
    (order.status === 'PREPARING' || order.status === 'PENDING_ASSIGNMENT')
  )
}

const STATUS_LABELS: Record<string, string> = {
  PREPARING: 'En preparación',
  PENDING_ASSIGNMENT: 'Buscando repartidor',
  ASSIGNED: 'Repartidor asignado',
  PICKED_UP: 'Recogido',
  IN_TRANSIT: 'En camino',
  DELIVERED: 'Entregado',
  COMPLETED_CONFIRMED: 'Completado',
  CANCELLED: 'Cancelado',
}

/** En la lista se resume la fase actual; el detalle separa cocina y reparto. */
function buildSteps(order:Order){
  const stages=courierStages(order)
  return order.status==='PREPARING'?stages.kitchen:stages.delivery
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
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const [tab, setTab] = useState<Tab>('activos')
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const refreshOrdersStore = useCourierStore((s) => s.refreshOrders)
  const [refreshing, setRefreshing] = useState(false)
  const [cancelandoId, setCancelandoId] = useState<string | null>(null)

  /**
   * Única vía de carga. `conIndicador` distingue el gesto de arrastre —que
   * pinta su propio spinner— de la lectura al enfocar.
   *
   * `loading` se apaga siempre en el `finally`: es el estado con el que nace
   * la pantalla, y si una rama no lo apagaba el spinner quedaba girando para
   * siempre y la lista no aparecía nunca.
   */
  const cargar = useCallback(
    async (conIndicador = false) => {
      if (conIndicador) setRefreshing(true)
      setError(null)
      try {
        setOrders(await refreshOrdersStore())
      } catch (err: any) {
        setError(err?.message || 'No se pudieron cargar los pedidos')
      } finally {
        setRefreshing(false)
        setLoading(false)
      }
    },
    [refreshOrdersStore],
  )

  const refrescar = useCallback(() => cargar(true), [cargar])

  const cancelarPedido = useCallback((order: Order) => {
    if (order.paymentStatus === 'paid') {
      Alert.alert(
        'Cancelación con el comercio',
        'Este pedido ya está pagado. Por ahora, el comercio debe cancelar la preparación y gestionar la devolución. La app no permite anularlo directamente.',
        [{ text: 'Entendido' }],
      )
      return
    }
    if (order.paymentStatus === 'awaiting_confirmation') {
      Alert.alert(
        'Pago en revisión',
        'El comercio está revisando tu comprobante. Espera su respuesta para cancelar o confirmar el pago.',
        [{ text: 'Entendido' }],
      )
      return
    }
    Alert.alert(
      '¿Cancelar este pedido?',
      'Se cancelará el pedido y no se te cobrará la comida.',
      [
        { text: 'Volver', style: 'cancel' },
        {
          text: 'Cancelar pedido',
          style: 'destructive',
          onPress: () => {
            setCancelandoId(order.id)
            orderService.updateStatus(order.id, { status: 'CANCELLED' })
              .then(() => cargar())
              .catch((err) => Alert.alert('No se pudo cancelar', errorMessage(err, 'Inténtalo nuevamente.')))
              .finally(() => setCancelandoId(null))
          },
        },
      ],
    )
  }, [cargar])

  // Al volver a la pantalla se relee de verdad. El estado lo cambia el
  // comercio desde afuera: la caché de 5 minutos del store dejaba el pedido
  // en "En preparación" aunque ya estuviera listo, y con él escondido el
  // botón para elegir repartidor —justo lo único que había que hacer—.
  // El socket solo cubre el caso de tener la pantalla abierta.
  useFocusEffect(
    useCallback(() => {
      cargar()
    }, [cargar]),
  )

  useEffect(() => {
    const socket = getTrackingSocket()
    const handler = () => { void cargar() }
    socket.on('order:status', handler)
    return () => { socket.off('order:status', handler) }
  }, [cargar])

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
      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        <View style={styles.tabsContainer}>
          {(['activos', 'historial'] as Tab[]).map((t) => (
            <TouchableOpacity accessibilityRole="button"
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

        {loading || error ? (
          <ScreenState
            variant="inline"
            loading={loading}
            error={error}
            onRetry={() => cargar()}
            skeleton={<OrderListSkeleton label="Cargando pedidos" style={styles.section} />}
          />
        ) : tab === 'activos' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pedidos en Curso</Text>
            {activeOrders.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="bag-check-outline" size={48} color={Colors.textDisabled} />
                <Text style={styles.emptyText}>No tienes pedidos activos</Text>
                <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('CourierHome')}>
                  <Text style={styles.emptyAction}>Explorar comercios</Text>
                </TouchableOpacity>
              </View>
            ) : (
              activeOrders.map((order) => (
                // Toda la tarjeta lleva al pedido: antes solo un botón, y en
                // preparación, recogido o entregado no había ninguno.
                <TouchableOpacity
                  key={order.id}
                  accessibilityRole="button"
                  activeOpacity={0.85}
                  style={[styles.activeOrderCard, clayShadow]}
                  onPress={() =>
                    faltaPagar(order)
                      ? navigation.navigate('CourierPayment', { orderId: order.id })
                      : navigation.navigate(courierStages(order).canConfirmDestination ? 'CourierDelivery' : 'CourierTracking', { orderId: order.id })
                  }
                >
                  <View style={styles.orderHeader}>
                    <View style={styles.orderInfo}>
                      <Text numberOfLines={1} style={styles.orderMerchant}>{order.merchantName || 'Comercio'}</Text>
                      <Text numberOfLines={2} style={styles.orderDetails}>
                        Pedido #{order.id.slice(0, 8)} • {order.itemDescription || 'Pedido'}
                      </Text>
                    </View>
                    <View style={styles.statusBadge}>
                      <Ionicons
                        name={faltaPagar(order) ? 'card-outline' : 'bicycle-outline'}
                        size={12}
                        color={Colors.primary}
                      />
                      <Text numberOfLines={2} style={styles.statusText}>
                        {faltaPagar(order)
                          ? order.paymentStatus === 'awaiting_confirmation'
                            ? 'Local revisando tu pago'
                            : 'Falta pagar'
                          : courierStages(order).canConfirmDestination ? 'Listo · confirma entrega' : STATUS_LABELS[order.status] || order.status}
                      </Text>
                    </View>
                  </View>

                  {faltaPagar(order) ? (
                    <TouchableOpacity accessibilityRole="button"
                      style={[styles.trackButton, clayShadow]}
                      onPress={() => navigation.navigate('CourierPayment', { orderId: order.id })}
                    >
                      <Ionicons name="card-outline" size={16} color={Colors.white} />
                      <Text style={styles.trackButtonText}>
                        {order.paymentStatus === 'awaiting_confirmation' ? 'Ver estado del pago' : 'Pagar pedido'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                  <>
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

                  {/* En PENDING_ASSIGNMENT hay algo que hacer —elegir entre las
                      ofertas—, así que el botón lo dice. Antes no aparecía
                      ninguno justo en ese estado: el pedido quedaba listo y la
                      tarjeta solo informaba "Buscando repartidor". */}
                  {(
                    <TouchableOpacity accessibilityRole="button"
                      style={[styles.trackButton, clayShadow]}
                      onPress={() => navigation.navigate(courierStages(order).canConfirmDestination || order.status==='PENDING_ASSIGNMENT' ? 'CourierDelivery' : 'CourierTracking', { orderId: order.id })}
                    >
                      <Ionicons
                        name={
                          order.status === 'PENDING_ASSIGNMENT'
                            ? 'bicycle-outline'
                            : ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status)
                              ? 'location-outline'
                              : 'receipt-outline'
                        }
                        size={16}
                        color={Colors.white}
                      />
                      <Text style={styles.trackButtonText}>
                        {courierStages(order).canConfirmDestination ? 'Confirmar destino y ofrecer precio' : order.status === 'PENDING_ASSIGNMENT'
                          ? 'Elegir repartidor'
                          : ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status)
                            ? 'Ver seguimiento'
                            : 'Ver detalle'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  </>
                  )}
                  {order.status !== 'DELIVERED' && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Cancelar pedido de ${order.merchantName || 'comercio'}`}
                      disabled={cancelandoId === order.id}
                      style={styles.cancelButton}
                      onPress={(event) => {
                        event.stopPropagation()
                        cancelarPedido(order)
                      }}
                    >
                      <Ionicons name="close-circle-outline" size={17} color={Colors.error} />
                      <Text style={styles.cancelButtonText}>
                        {cancelandoId === order.id ? 'Cancelando…' : 'Cancelar pedido'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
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
                  <TouchableOpacity
                    key={order.id}
                    accessibilityRole="button"
                    activeOpacity={0.85}
                    style={[styles.historyCard, clayShadow]}
                    onPress={() => navigation.navigate(courierStages(order).canConfirmDestination || order.status==='PENDING_ASSIGNMENT' ? 'CourierDelivery' : 'CourierTracking', { orderId: order.id })}
                  >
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
                          Reparto S/ {order.deliveryFee.toFixed(2)} • {order.itemDescription || 'Pedido'}
                        </Text>
                      </View>
                    </View>
                    {order.status === 'COMPLETED_CONFIRMED' && order.merchantId && (
                      <TouchableOpacity accessibilityRole="button"
                        style={[styles.reorderButton, clayShadow]}
                        onPress={() => navigation.navigate('Merchant', { id: order.merchantId! })}
                      >
                        <Ionicons name="refresh-outline" size={14} color={Colors.primary} />
                        <Text style={styles.reorderButtonText}>Comprar nuevamente</Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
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
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.primaryText,
  },
  activeOrderCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  orderInfo: {
    flex: 1,
    minWidth: 0,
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
    backgroundColor: Colors.chipBg,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: '48%',
  },
  statusText: {
    ...typography.small,
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.white,
  },
  cancelButton: {
    minHeight: 44,
    marginTop: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: Colors.error + '55',
    backgroundColor: Colors.error + '08',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  cancelButtonText: {
    ...typography.bodyBold,
    color: Colors.error,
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
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
})
