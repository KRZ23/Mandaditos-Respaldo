import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRoute, useFocusEffect, useNavigation, type RouteProp } from '@react-navigation/native'
import { ScreenState } from '../../components/ScreenState'
import { BidRow } from '../../components/BidRow'
import { useOrderBids } from '../../hooks/useOrderBids'
import { useSilenciarOfertas } from '../../hooks/useSilenciarOfertas'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { orderService } from '../../services'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { useRutaDelMandado } from '../../hooks/useRutaDelMandado'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ContactCard } from '../../components/ContactCard'
import { ORDER_STATUS_LABELS } from '../../components/OrderStatusBadge'
import { DeliveryCodeCard } from '../../components/DeliveryCodeCard'
import { CalificarRepartidorModal } from '../../components/CalificarRepartidorModal'
import { useClientTracking } from '../../hooks/useClientTracking'
import { useOrderStore } from '../../store/orderStore'
import { formatCurrency } from '../../utils'
import type { Order, OrderStatus } from '../../types'
import type { CourierStackParamList } from '../../types/navigation'
import {courierStages} from '../../utils/courierStages'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type CourierTrackingRouteProp = RouteProp<CourierStackParamList, 'CourierTracking'>

const MAP_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']

/** Cómo se pagó la comida, dicho para el cliente. */
function medioDePago(order: Order): string | null {
  if (order.foodPaymentProvider === 'QR_MANUAL') return 'Yape/Plin al QR del local'
  if (order.foodPaymentMethod === 'YAPE') return 'Yape (Mercado Pago)'
  if (order.foodPaymentMethod === 'TARJETA') return 'Tarjeta (Mercado Pago)'
  return null
}
const CONTACT_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

export const CourierTrackingScreen = () => {
  const bottomSpace = useBottomSpace()
  const route = useRoute<CourierTrackingRouteProp>()
  const { orderId } = route.params
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [calificando, setCalificando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const navigation = useNavigation<any>()
  const confirmDelivery = useOrderStore((st) => st.confirmDelivery)
  // Mismo seguimiento que un mandado: la última posición conocida del
  // repartidor al abrir (antes el mapa quedaba vacío hasta que se moviera),
  // las nuevas por socket y si la conexión está viva.
  const { driverLocation, connectionStatus, lastUpdateAgo, route: driverTrail } = useClientTracking(order)
  const { mapProps: rutaProps } = useRutaDelMandado(order, driverLocation)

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

  // Socket: los cambios de estado recargan el pedido. La posición del
  // repartidor la lleva `useClientTracking`.
  useEffect(() => {
    const socket = getTrackingSocket()
    if (!socket.connected) socket.connect()

    const onOrderStatus = (data: { orderId: string; status: string }) => {
      if (data.orderId === orderId) {
        fetchOrder()
      }
    }

    const reconnect = () => { socket.emit('client:subscribe', {orderId}); void fetchOrder() }
    socket.on('order:status', onOrderStatus)
    socket.on('connect', reconnect)
    socket.emit('client:subscribe', { orderId })

    return () => {
      socket.off('order:status', onOrderStatus)
      socket.off('connect', reconnect)
    }
  }, [orderId, fetchOrder])

  // El pedido sale a la bolsa recién cuando el comercio lo marca listo: hasta
  // ahí no hay a quién elegir. `useOrderBids` escucha por el mismo socket al
  // que esta pantalla ya se suscribió con `client:subscribe`.
  const buscandoRepartidor = order?.status === 'PENDING_ASSIGNMENT' && !order.courierDeliveryPending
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

  const stages = courierStages(order)
  const showMap = MAP_STATUSES.includes(order.status)
  const showContact = CONTACT_STATUSES.includes(order.status)
  const entregado = order.status === 'DELIVERED'
  const completado = order.status === 'COMPLETED_CONFIRMED'
  const cancelado = order.status === 'CANCELLED'
  const pago = medioDePago(order)
  // Qué pasó con la plata de la comida, dicho para el cliente.
  const estadoComida = cancelado
    ? order.paymentStatus === 'paid'
      ? 'Pagada · se te devuelve'
      : order.paymentStatus === 'awaiting_confirmation'
        ? 'El local no confirmó tu pago'
        : 'No se cobró'
    : order.paymentStatus === 'paid'
      ? `Pagada${pago ? ` · ${pago}` : ''}`
      : order.paymentStatus === 'awaiting_confirmation'
        ? 'El local está revisando tu pago'
        : 'Falta pagar'

  const confirmarRecibido = async () => {
    setConfirmando(true)
    await confirmDelivery(order.id)
    await fetchOrder()
    setConfirmando(false)
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
      >
        {/* Map */}
        {showMap && (
          <View style={[styles.mapCard, clayShadow]}>
            <DeliveryMap
              {...rutaProps}
              trail={driverTrail}
              trailStyle={{ color: Colors.textDisabled, width: 2, dashed: true }}
              currentLocation={driverLocation}
              style={styles.map}
            />
            {!entregado && (
              <View style={styles.liveBadge}>
                <Ionicons
                  name="radio-outline"
                  size={14}
                  color={connectionStatus === 'connected' ? Colors.success : Colors.textDisabled}
                />
                <Text
                  style={[
                    styles.liveText,
                    { color: connectionStatus === 'connected' ? Colors.success : Colors.textDisabled },
                  ]}
                >
                  {connectionStatus === 'connected' ? 'En vivo' : 'Desconectado'}
                </Text>
                {lastUpdateAgo !== null && connectionStatus === 'connected' && (
                  <Text style={styles.liveAgo}>{lastUpdateAgo}s</Text>
                )}
              </View>
            )}
            <View style={styles.legend}>
              <View style={[styles.legendDot, { backgroundColor: rutaProps.storeCoords ? Colors.mapStore : Colors.mapDelivery }]} />
              <Text style={styles.legendText}>{rutaProps.storeCoords ? 'Recojo' : 'Entrega'}</Text>
              <View style={[styles.legendDot, { backgroundColor: Colors.primary, marginLeft: 10 }]} />
              <Text style={styles.legendText}>Repartidor</Text>
            </View>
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
              <Text style={styles.statusText}>{stages.canConfirmDestination ? 'Listo · confirma el destino' : ORDER_STATUS_LABELS[order.status] ?? order.status}</Text>
            </View>
          </View>
        </View>

        {stages.canConfirmDestination && <View style={[styles.card,clayShadow]}>
          <Text style={styles.sectionTitle}>Tu pedido ya está listo</Text>
          <Text style={styles.bidsHint}>Confirma dónde lo entregamos, ofrece tu precio y elige entre las propuestas de los repartidores. El recojo ya está fijado en el negocio.</Text>
          <TouchableOpacity accessibilityRole="button" style={[styles.confirmButton,{marginHorizontal:0,marginBottom:0,marginTop:16}]} onPress={()=>navigation.navigate('CourierDelivery',{orderId})}>
            <Text style={styles.confirmText}>Confirmar entrega y negociar reparto</Text>
          </TouchableOpacity>
        </View>}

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

            <TouchableOpacity accessibilityRole="button" style={[styles.confirmButton,{marginHorizontal:0,marginTop:12}]} onPress={()=>navigation.navigate('CourierDelivery',{orderId})}>
              <Text style={styles.confirmText}>Ver mapa y negociar tarifa</Text>
            </TouchableOpacity>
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

        {/* Cancelado: la línea de tiempo prometería pasos que no van a pasar. */}
        {cancelado && (
          <View style={[styles.card, clayShadow, styles.cancelledCard]}>
            <Ionicons name="close-circle" size={22} color={Colors.error} />
            <Text style={styles.cancelledText}>Este pedido se canceló</Text>
          </View>
        )}

        {/* Timeline */}
        {!cancelado && (
        <View>
        {[{title:'Preparación en el negocio',steps:stages.kitchen},{title:'Entrega con repartidor',steps:stages.delivery.slice(0,2)}].map(({title,steps})=><View key={title} style={[styles.card, clayShadow]}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {title==='Entrega con repartidor' && stages.deliveryStatus ? (
            <DeliveryStepIndicator currentStatus={stages.deliveryStatus}/>
          ) : <View style={styles.timeline}>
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
          </View>}
        </View>)}
        </View>
        )}

        {/* El repartidor, junto al estado: es a quien se sigue. ContactCard ya
            es una tarjeta; envuelta en otra quedaba doble y no cabían los botones. */}
        {showContact && <ContactCard orderId={orderId} status={order.status} />}

        {/* Código de entrega */}
        <DeliveryCodeCard
          order={order}
          style={{ marginHorizontal: spacing.margin, marginBottom: spacing.md, marginTop: showContact ? spacing.md : 0 }}
        />

        {/* Detalle del pedido: qué se pidió, qué se pagó y qué falta pagar. */}
        <View style={[styles.card, clayShadow, showContact && { marginTop: spacing.md }]}>
          <Text style={styles.sectionTitle}>Detalle del pedido</Text>

          {order.merchantItems && order.merchantItems.length > 0 ? (
            <View style={styles.items}>
              {order.merchantItems.map((item, i) => (
                <View key={`${item.name}-${i}`} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName}>
                      {item.quantity}× {item.name}
                    </Text>
                    {item.options && item.options.length > 0 ? (
                      <Text style={styles.itemExtra}>
                        {item.options.map((o) => o.opcion).filter(Boolean).join(' · ')}
                      </Text>
                    ) : null}
                    {item.note ? <Text style={styles.itemExtra}>“{item.note}”</Text> : null}
                  </View>
                  {item.lineTotal != null && (
                    <Text style={styles.itemPrice}>{formatCurrency(item.lineTotal)}</Text>
                  )}
                </View>
              ))}
            </View>
          ) : order.itemDescription ? (
            <View style={styles.detailRow}>
              <Ionicons name="bag-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.detailText}>{order.itemDescription}</Text>
            </View>
          ) : null}

          <View style={styles.divider} />

          {order.foodAmount != null && (
            <View style={styles.amountRow}>
              <View style={styles.amountInfo}>
                <Text style={styles.amountLabel}>Comida</Text>
                <Text style={styles.amountHint}>{estadoComida}</Text>
              </View>
              <Text style={styles.amountValue}>{formatCurrency(order.foodAmount)}</Text>
            </View>
          )}
          <View style={styles.amountRow}>
            <View style={styles.amountInfo}>
              <Text style={styles.amountLabel}>Tarifa del repartidor</Text>
              <Text style={styles.amountHint}>{cancelado ? 'No se cobra' : order.courierDeliveryPending ? 'La negociarás al confirmar el destino' : 'Se paga al recibir'}</Text>
            </View>
            <Text style={styles.amountValue}>{order.courierDeliveryPending ? 'Por elegir' : formatCurrency(order.deliveryFee)}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.detailText}>{order.courierDeliveryPending ? 'Confirmarás la dirección en el mapa cuando el pedido esté listo.' : order.deliveryAddress}</Text>
          </View>
          {order.merchantNote ? (
            <View style={styles.detailRow}>
              <Ionicons name="chatbox-ellipses-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.detailText}>Nota al local: {order.merchantNote}</Text>
            </View>
          ) : null}
        </View>

        {/* Entregado: el cliente confirma, como en un mandado. */}
        {entregado && (
          <TouchableOpacity accessibilityRole="button"
            style={[styles.confirmButton, clayShadow]}
            onPress={confirmarRecibido}
            disabled={confirmando}
          >
            <Ionicons name="checkmark-circle-outline" size={22} color={Colors.white} />
            <Text style={styles.confirmText}>{confirmando ? 'Confirmando...' : 'Confirmar recibido'}</Text>
          </TouchableOpacity>
        )}

        {(entregado || completado) && order.driverId && (
          <View style={styles.afterActions}>
            <TouchableOpacity accessibilityRole="button" style={styles.rateButton} onPress={() => setCalificando(true)}>
              <Ionicons name="star-outline" size={20} color={Colors.white} />
              <Text style={styles.rateText}>Calificar repartidor</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.profileButton}
              onPress={() => navigation.navigate('DriverProfile', { driverId: order.driverId })}
            >
              <Ionicons name="person-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.profileText}>Ver perfil</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={{ height: spacing.xxl }} />
      </ScrollView>

      <CalificarRepartidorModal
        visible={calificando}
        orderId={order.id}
        driverName={order.driverName}
        onClose={() => setCalificando(false)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  cancelledCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cancelledText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
  liveBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surfaceGlass,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  liveText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  liveAgo: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  legend: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surfaceGlass,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    ...typography.small,
    color: Colors.textPrimary,
  },
  items: {
    gap: 10,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  itemInfo: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  itemExtra: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  itemPrice: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: spacing.sm,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.xs,
  },
  amountInfo: {
    flex: 1,
  },
  amountLabel: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  amountHint: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  amountValue: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  confirmButton: {
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.success,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
  },
  confirmText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  afterActions: {
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    flexDirection: 'row',
    gap: 10,
  },
  rateButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
  },
  rateText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  profileButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: spacing.md,
  },
  profileText: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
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
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.errorText,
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
