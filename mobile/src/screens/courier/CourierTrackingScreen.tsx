import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native'
import { ScreenState } from '../../components/ScreenState'
import { BidRow } from '../../components/BidRow'
import { useOrderBids } from '../../hooks/useOrderBids'
import { useSilenciarOfertas } from '../../hooks/useSilenciarOfertas'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { orderService } from '../../services'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ContactCard } from '../../components/ContactCard'
import { DeliveryCodeCard } from '../../components/DeliveryCodeCard'
import type { Order, OrderStatus, Coordinates } from '../../types'
import type { CourierStackParamList } from '../../types/navigation'

type CourierTrackingRouteProp = RouteProp<CourierStackParamList, 'CourierTracking'>

const TIMELINE: Array<{ label: string; statuses: OrderStatus[] }> = [
  { label: 'Pedido confirmado', statuses: [] },
  { label: 'En preparación', statuses: ['PREPARING'] },
  { label: 'Buscando repartidor', statuses: ['PENDING_ASSIGNMENT'] },
  { label: 'Repartidor va al comercio', statuses: ['ASSIGNED'] },
  { label: 'En camino a tu dirección', statuses: ['PICKED_UP', 'IN_TRANSIT'] },
  { label: 'Entregado', statuses: ['DELIVERED', 'COMPLETED_CONFIRMED'] },
]

/**
 * Los pasos que corresponden a este pedido.
 *
 * Un pedido rápido (ciclo 63) nace publicado: nunca pasa por "En preparación",
 * y dejar ese paso en la lista prometía una espera que no existe. Se reconoce
 * porque el pedido ya salió a la flota mientras el comercio sigue embolsando,
 * o porque nunca estuvo en preparación.
 */
function pasosDe(order: Order): typeof TIMELINE {
  const nuncaPreparo =
    order.merchantStatus === 'PREPARING' && order.status !== 'PREPARING'
  return nuncaPreparo ? TIMELINE.filter((p) => !p.statuses.includes('PREPARING')) : TIMELINE
}

function buildSteps(order: Order): Array<{ label: string; state: 'done' | 'current' | 'pending' }> {
  const TIMELINE = pasosDe(order)
  const actual = TIMELINE.findIndex((paso) => paso.statuses.includes(order.status))
  const posicion = actual === -1 ? 0 : actual
  return TIMELINE.map((paso, index) => ({
    label: paso.label,
    state: index < posicion ? 'done' : index === posicion ? 'current' : 'pending',
  }))
}

const MAP_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']
const CONTACT_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

export const CourierTrackingScreen = () => {
  const route = useRoute<CourierTrackingRouteProp>()
  const { orderId } = route.params
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [driverLocation, setDriverLocation] = useState<Coordinates | null>(null)

  const fetchOrder = useCallback(async () => {
    try {
      const data = await orderService.getById(orderId)
      setOrder(data)
      setError(null)
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el pedido')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  const [refreshing, setRefreshing] = useState(false)

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    await fetchOrder()
    setRefreshing(false)
  }, [fetchOrder])

  // El estado lo mueven el comercio y el repartidor desde afuera. Entrar a la
  // pantalla tiene que traer lo último, no lo que se cargó la vez pasada.
  useFocusEffect(
    useCallback(() => {
      fetchOrder()
    }, [fetchOrder]),
  )

  // Socket: listen for status changes and driver location
  useEffect(() => {
    const socket = getTrackingSocket()
    if (!socket.connected) socket.connect()

    const onOrderStatus = (data: { orderId: string; status: string }) => {
      if (data.orderId === orderId) {
        fetchOrder()
      }
    }

    const onDriverLocation = (data: {
      driverId: string
      latitude: number
      longitude: number
      orderId: string | null
    }) => {
      if (data.orderId === orderId) {
        setDriverLocation({ latitude: data.latitude, longitude: data.longitude })
      }
    }

    socket.on('order:status', onOrderStatus)
    socket.on('driver:location', onDriverLocation)
    socket.emit('client:subscribe', { orderId })

    return () => {
      socket.off('order:status', onOrderStatus)
      socket.off('driver:location', onDriverLocation)
    }
  }, [orderId, fetchOrder])

  // El pedido sale a la bolsa recién cuando el comercio lo marca listo: hasta
  // ahí no hay a quién elegir. `useOrderBids` escucha por el mismo socket al
  // que esta pantalla ya se suscribió con `client:subscribe`.
  const buscandoRepartidor = order?.status === 'PENDING_ASSIGNMENT'
  const { bids, choose } = useOrderBids(orderId, buscandoRepartidor)
  // La hoja global sobra acá: esta pantalla ya las muestra en grande.
  useSilenciarOfertas(orderId, buscandoRepartidor)
  const [eligiendo, setEligiendo] = useState(false)
  const [errorElegir, setErrorElegir] = useState<string | null>(null)

  const elegirOferta = useCallback(
    async (bidId: string) => {
      setEligiendo(true)
      setErrorElegir(null)
      const res = await choose(bidId)
      if (!res.ok) setErrorElegir(res.message)
      else fetchOrder()
      setEligiendo(false)
    },
    [choose, fetchOrder],
  )

  if (loading || error || !order) {
    return (
      <ScreenState
        loading={loading}
        error={error ?? (order ? null : 'Pedido no encontrado')}
        onRetry={fetchOrder}
      />
    )
  }

  const steps = buildSteps(order)
  const showMap = MAP_STATUSES.includes(order.status)
  const showContact = CONTACT_STATUSES.includes(order.status)

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        {/* Map */}
        {showMap && (
          <View style={[styles.mapCard, clayShadow]}>
            <DeliveryMap
              storeCoords={
                order.pickupLat && order.pickupLng
                  ? { latitude: order.pickupLat, longitude: order.pickupLng }
                  : null
              }
              deliveryCoords={
                order.deliveryLat && order.deliveryLng
                  ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
                  : null
              }
              currentLocation={driverLocation}
              style={styles.map}
            />
          </View>
        )}

        {/* Order header */}
        <View style={[styles.card, clayShadow]}>
          <View style={styles.headerRow}>
            <View style={styles.headerInfo}>
              <Text style={styles.merchantName}>{order.merchantName || 'Comercio'}</Text>
              <Text style={styles.orderId}>Pedido #{order.id.slice(0, 8)}</Text>
            </View>
            <View style={styles.statusBadge}>
              <Ionicons name="bicycle-outline" size={12} color={Colors.primary} />
              <Text style={styles.statusText}>{order.status.replace(/_/g, ' ')}</Text>
            </View>
          </View>
        </View>

        {/* Elegir repartidor: la acción principal en cuanto el pedido está
            listo. Va acá arriba y no escondida en una hoja porque es lo único
            que hay que hacer en este paso. */}
        {buscandoRepartidor && (
          <View style={[styles.card, clayShadow]}>
            <Text style={styles.sectionTitle}>
              {bids.length > 0
                ? `${bids.length} ${bids.length === 1 ? 'oferta' : 'ofertas'}`
                : 'Buscando repartidor'}
            </Text>

            {bids.length > 0 ? (
              <>
                <Text style={styles.bidsHint}>
                  Elige quién recoge tu pedido. El precio que aceptes es el del reparto,
                  y se paga en la puerta.
                </Text>

                {errorElegir ? (
                  <TouchableOpacity
                    style={styles.bidsError}
                    onPress={() => setErrorElegir(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Descartar aviso"
                  >
                    <Ionicons name="alert-circle" size={16} color={Colors.error} />
                    <Text style={styles.bidsErrorText}>{errorElegir}</Text>
                  </TouchableOpacity>
                ) : null}

                <View style={styles.bidsList}>
                  {bids.map((bid) => (
                    <BidRow key={bid.id} bid={bid} onChoose={elegirOferta} busy={eligiendo} />
                  ))}
                </View>
              </>
            ) : (
              <View style={styles.bidsWaiting}>
                <ActivityIndicator size="small" color={Colors.primary} />
                <Text style={styles.bidsHint}>
                  Tu comida está lista. Avisamos a los repartidores cerca del comercio;
                  sus ofertas aparecen acá.
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Timeline */}
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.sectionTitle}>Estado del pedido</Text>
          <View style={styles.timeline}>
            {steps.map((step, index) => (
              <View key={step.label} style={styles.stepContainer}>
                <View
                  style={[
                    styles.stepDot,
                    step.state === 'done' && styles.stepDotDone,
                    step.state === 'current' && styles.stepDotCurrent,
                    step.state === 'pending' && styles.stepDotPending,
                  ]}
                />
                {index < steps.length - 1 && (
                  <View
                    style={[
                      styles.stepLine,
                      step.state === 'done' && styles.stepLineDone,
                    ]}
                  />
                )}
                <Text
                  style={[
                    styles.stepLabel,
                    step.state === 'current' && styles.stepLabelCurrent,
                    step.state === 'pending' && styles.stepLabelPending,
                  ]}
                >
                  {step.label}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Código de entrega */}
        <DeliveryCodeCard
          order={order}
          style={{ marginHorizontal: spacing.margin, marginBottom: spacing.md, marginTop: 0 }}
        />

        {/* Delivery info */}
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.sectionTitle}>Detalles</Text>
          <View style={styles.detailRow}>
            <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.detailText}>{order.deliveryAddress}</Text>
          </View>
          <View style={styles.detailRow}>
            <Ionicons name="cash-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.detailText}>S/ {order.deliveryFee.toFixed(2)}</Text>
          </View>
          {order.itemDescription ? (
            <View style={styles.detailRow}>
              <Ionicons name="bag-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.detailText}>{order.itemDescription}</Text>
            </View>
          ) : null}
        </View>

        {/* Contact */}
        {showContact && (
          <View style={[styles.card, clayShadow]}>
            <ContactCard orderId={orderId} status={order.status} />
          </View>
        )}

        <View style={{ height: spacing.xxl }} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  mapCard: {
    margin: spacing.margin,
    marginBottom: spacing.md,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  map: {
    height: 220,
  },
  card: {
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  orderId: {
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
  },
  statusText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bidsHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 10,
    flex: 1,
  },
  bidsList: {
    gap: 8,
  },
  bidsWaiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bidsError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.errorBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  bidsErrorText: {
    ...typography.small,
    color: Colors.error,
    flex: 1,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  timeline: {
    marginLeft: spacing.sm,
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
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  detailText: {
    ...typography.body,
    color: Colors.textSecondary,
    flex: 1,
  },
})
