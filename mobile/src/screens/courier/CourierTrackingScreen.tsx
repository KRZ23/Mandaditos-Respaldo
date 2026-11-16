import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, useWindowDimensions } from 'react-native'
import { BottomWaves } from '../auth/login/BottomWaves'
import { Ionicons } from '@expo/vector-icons'
import { useRoute, useFocusEffect, useNavigation, type RouteProp } from '@react-navigation/native'
import { ScreenState } from '../../components/ScreenState'
import { BidRow } from '../../components/BidRow'
import { useOrderBids } from '../../hooks/useOrderBids'
import { useSilenciarOfertas } from '../../hooks/useSilenciarOfertas'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { orderService, merchantChatService } from '../../services'
import type { ConversacionLocal } from '../../services/merchantChatService'
import { ReembolsoCard } from '../../components/courier/ReembolsoCard'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { DeliveryStepIndicator, PasosHorizontales } from '../../components/DeliveryStepIndicator'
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
import { courierStages, posicionDe, PASOS_COCINA, PASOS_COCINA_RAPIDO, PASOS_ANTES_DEL_REPARTO } from '../../utils/courierStages'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { abrirDestino } from '../../navigation/courierNav'
import { SosBoton } from '../../components/Sos'
import { ChoqueDeManos } from '../../components/ChoqueDeManos'
import { pilaDesdeInicio } from '../../navigation/courierNav'
import { CancelarCourierButton } from '../../components/courier/CancelarCourierButton'

type CourierTrackingRouteProp = RouteProp<CourierStackParamList, 'CourierTracking'>

// Con COMPLETED_CONFIRMED: en el historial, el mapa muestra el viaje de A a B.
const MAP_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED_CONFIRMED']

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
  const { width: anchoPantalla } = useWindowDimensions()
  const route = useRoute<CourierTrackingRouteProp>()
  const { orderId } = route.params
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [calificando, setCalificando] = useState(false)
  // 2026-11-15: el local también se califica (antes la app no tenía cómo).
  const [calificandoLocal, setCalificandoLocal] = useState(false)
  // Plan 100: el chat con el local y el estado del reembolso.
  const [chatLocal, setChatLocal] = useState<ConversacionLocal | null>(null)
  useFocusEffect(useCallback(() => {
    let vivo = true
    merchantChatService.obtener(orderId).then((c) => { if (vivo) setChatLocal(c) }).catch(() => {})
    return () => { vivo = false }
  }, [orderId]))
  const [pendientes, setPendientes] = useState<{ repartidor: boolean; local: boolean; local_nombre: string | null }>({
    // Hasta que responda el servidor se asume que falta el repartidor: es lo que
    // la pantalla pedía antes, y la celebración puede llegar antes que la consulta.
    repartidor: true,
    local: false,
    local_nombre: null,
  })
  const [celebrando, setCelebrando] = useState(false)

  // 2026-11-12: el cliente ya no confirma. Cuando la entrega se cierra (la
  // terminó el repartidor o se cerró sola) mientras mira el seguimiento, le
  // llega el choque de manos y después calificar, como antes al confirmar.
  // Se compara el MISMO pedido: el seguimiento puede pasar a mostrar otro (uno
  // viejo ya completado cuando el que se seguía vuelve a buscar repartidor), y
  // sin el id eso se leía como "se acaba de completar" y celebraba el que no era.
  const estadoPrevio = useRef<{ id?: string; status?: string }>({ id: order?.id, status: order?.status })
  useEffect(() => {
    const antes = estadoPrevio.current
    estadoPrevio.current = { id: order?.id, status: order?.status }
    if (
      antes.id === order?.id &&
      antes.status &&
      antes.status !== 'COMPLETED_CONFIRMED' &&
      order?.status === 'COMPLETED_CONFIRMED'
    ) setCelebrando(true)
  }, [order?.id, order?.status])
  const salirTrasCalificar = useRef(false)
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

    const onOrderStatus = (data: { orderId: string }) => {
      if (data.orderId === orderId) {
        fetchOrder()
      }
    }

    const reconnect = () => { socket.emit('client:subscribe', {orderId}); void fetchOrder() }
    socket.on('order:status', onOrderStatus)
    socket.on('order:delivery-code-verified', onOrderStatus)
    socket.on('connect', reconnect)
    socket.emit('client:subscribe', { orderId })

    return () => {
      socket.off('order:status', onOrderStatus)
      socket.off('order:delivery-code-verified', onOrderStatus)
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

  const terminado = order?.status === 'DELIVERED' || order?.status === 'COMPLETED_CONFIRMED'
  const refrescarPendientes = useCallback(async () => {
    if (!order?.id) return
    try {
      const r = await orderService.reviewsStatus(order.id)
      setPendientes({ repartidor: !r.driverReviewed, local: r.merchantReviewed === false, local_nombre: r.merchantName })
    } catch {
      // Sin red: los botones quedan como estaban.
    }
  }, [order?.id])
  useEffect(() => {
    if (terminado) void refrescarPendientes()
  }, [terminado, refrescarPendientes, calificando, calificandoLocal])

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
  const noLeidosLocal = chatLocal?.messages.filter((m) => m.senderSide === 'MERCHANT' && !m.readByClientAt).length ?? 0
  const pago = medioDePago(order)
  const sinReembolso = cancelado && ['CLIENTE_DESISTIO', 'CLIENTE_DESISTIO_CON_ENCARGO'].includes(order.cancelReasonCode ?? '')
  // Qué pasó con la plata de la comida, dicho para el cliente.
  const estadoComida = cancelado
    ? order.paymentStatus === 'paid'
      ? sinReembolso ? 'Pagada · sin reembolso' : 'Pagada · se te devuelve'
      : order.paymentStatus === 'awaiting_confirmation'
        ? 'El local no confirmó tu pago'
        : 'No se cobró'
    : order.paymentStatus === 'paid'
      ? `Pagada${pago ? ` · ${pago}` : ''}`
      : order.paymentStatus === 'awaiting_confirmation'
        ? 'El local está revisando tu pago'
        : 'Falta pagar'

  const ahora = estadoAhora(order, stages.canConfirmDestination, cancelado)

  // Como en Mandados: al confirmar, el choque de manos; después calificar al
  // repartidor y, al cerrar, de vuelta al inicio de Courier. Antes se quedaba
  // en el seguimiento de un pedido ya cerrado, sin animación ni calificación.
  const confirmarRecibido = async () => {
    setConfirmando(true)
    await confirmDelivery(order.id)
    setConfirmando(false)
    // Solo si de verdad quedó cerrado: el store ya avisó si falló.
    const cerrado = useOrderStore.getState().orders.find((o) => o.id === order.id)
    if (cerrado?.status === 'COMPLETED_CONFIRMED') setCelebrando(true)
    else await fetchOrder()
  }

  const irAlInicio = () => pilaDesdeInicio(navigation)

  const despuesDeCelebrar = () => {
    setCelebrando(false)
    salirTrasCalificar.current = true
    if (order.driverId && pendientes.repartidor) setCalificando(true)
    else if (pendientes.local) setCalificandoLocal(true)
    else {
      salirTrasCalificar.current = false
      irAlInicio()
    }
  }

  // Después del repartidor, el local; al cerrar el último, al inicio.
  const cerrarCalificacion = () => {
    setCalificando(false)
    if (salirTrasCalificar.current && pendientes.local) {
      setCalificandoLocal(true)
      return
    }
    if (salirTrasCalificar.current) {
      salirTrasCalificar.current = false
      irAlInicio()
    }
  }

  const cerrarCalificacionLocal = () => {
    setCalificandoLocal(false)
    if (salirTrasCalificar.current) {
      salirTrasCalificar.current = false
      irAlInicio()
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        // Aire arriba: sin mapa, la primera tarjeta quedaba pegada a la barra.
        contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: completado ? 0 : bottomSpace.scroll }}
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
            {!entregado && !completado && (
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
              <View style={[styles.legendDot, { backgroundColor: completado ? Colors.mapDelivery : Colors.primary, marginLeft: 10 }]} />
              <Text style={styles.legendText}>{completado ? 'Entrega' : 'Repartidor'}</Text>
            </View>
            {/* Emergencias mientras el reparto está en curso, igual que en Mandados. */}
            {!entregado && !completado && order.driverId ? <SosBoton orderId={order.id} style={styles.sosMapa} /> : null}
          </View>
        )}

        {/* Cabecera: de qué local es, en qué va y qué significa eso ahora. */}
        <View style={[styles.card, clayShadow]}>
          <View style={styles.headerRow}>
            <View style={styles.localIcono}>
              <Ionicons name="storefront" size={20} color={Colors.primary} />
            </View>
            <View style={styles.headerInfo}>
              <Text style={styles.merchantName} numberOfLines={2}>{order.merchantName || 'Comercio'}</Text>
              <Text style={styles.orderId}>Pedido #{order.id.slice(0, 8).toUpperCase()}</Text>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: ahora.fondo }]}>
              <Text style={[styles.statusText, { color: ahora.texto }]} numberOfLines={1}>
                {stages.canConfirmDestination ? 'Listo' : ORDER_STATUS_LABELS[order.status] ?? order.status}
              </Text>
            </View>
          </View>
          <View style={[styles.ahora, { backgroundColor: ahora.fondo }]}>
            <View style={[styles.ahoraIcono, { backgroundColor: ahora.color }]}>
              <Ionicons name={ahora.icono} size={20} color={Colors.white} />
            </View>
            <View style={styles.headerInfo}>
              <Text style={styles.ahoraTitulo}>{ahora.titulo}</Text>
              <Text style={styles.ahoraDetalle}>{ahora.detalle}</Text>
            </View>
          </View>
        </View>

        {stages.canConfirmDestination && <View style={[styles.card,clayShadow]}>
          <Text style={styles.sectionTitle}>Tu pedido ya está listo</Text>
          <Text style={styles.bidsHint}>Confirma dónde lo entregamos, ofrece tu precio y elige entre las propuestas de los repartidores. El recojo ya está fijado en el negocio.</Text>
          <TouchableOpacity accessibilityRole="button" style={[styles.confirmButton,{marginHorizontal:0,marginBottom:0,marginTop:16}]} onPress={()=>abrirDestino(navigation,orderId)}>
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

            <TouchableOpacity accessibilityRole="button" style={[styles.confirmButton,{marginHorizontal:0,marginTop:12}]} onPress={()=>abrirDestino(navigation,orderId)}>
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

        {/* Plan 100: el reembolso y el chat con el local, a la vista. Cancelado,
            es lo primero que el cliente quiere saber: si le devuelven y cuándo. */}
        {chatLocal ? (
          <View style={styles.localBloque}>
            <ReembolsoCard orderId={orderId} reembolsos={chatLocal.refunds} />
            {chatLocal.open || chatLocal.messages.length > 0 ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Chat con ${chatLocal.merchantName}${noLeidosLocal ? `, ${noLeidosLocal} sin leer` : ''}`}
                style={[styles.chatLocalBoton, clayShadow]}
                onPress={() => navigation.navigate('ChatLocal', { orderId })}
              >
                <Ionicons name="chatbubbles-outline" size={20} color={Colors.primaryText} />
                <View style={styles.chatLocalTextos}>
                  <Text style={styles.chatLocalTitulo}>
                    {chatLocal.open ? `Hablar con ${chatLocal.merchantName}` : `Ver el chat con ${chatLocal.merchantName}`}
                  </Text>
                  <Text style={styles.chatLocalAyuda}>
                    {cancelado ? 'Coordina tu reembolso con el local' : 'Pregunta por tu pedido'}
                  </Text>
                </View>
                {noLeidosLocal > 0 ? (
                  <View style={styles.chatLocalBadge}><Text style={styles.chatLocalBadgeTexto}>{noLeidosLocal}</Text></View>
                ) : (
                  <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* Progreso: lo del negocio y lo del reparto en una sola tarjeta. */}
        {!cancelado && (
          <View style={[styles.card, clayShadow]}>
            <Text style={styles.sectionTitle}>Progreso</Text>
            <Text style={styles.grupo}>En el negocio</Text>
            {/* Los dos tramos en fila, igual que en la lista de pedidos. */}
            <PasosHorizontales plano pasos={order.quickOrder ? PASOS_COCINA_RAPIDO : PASOS_COCINA} activo={posicionDe(stages.kitchen)} />
            <View style={styles.divider} />
            <Text style={styles.grupo}>Reparto</Text>
            {stages.deliveryStatus ? (
              <DeliveryStepIndicator plano currentStatus={stages.deliveryStatus} terminado={completado} />
            ) : (
              <PasosHorizontales plano pasos={PASOS_ANTES_DEL_REPARTO} activo={posicionDe(stages.delivery.slice(0, 2))} />
            )}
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

        {(entregado || completado) && pendientes.local && (
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.rateButton, styles.rateLocal]}
            onPress={() => setCalificandoLocal(true)}
          >
            <Ionicons name="storefront-outline" size={20} color={Colors.white} />
            <Text style={styles.rateText}>Calificar al local</Text>
          </TouchableOpacity>
        )}

        <CancelarCourierButton order={order} onCancelled={() => { void fetchOrder() }} />
        <View style={{ height: spacing.xxl }} />
        {/* 2026-11-12: el pedido terminado cierra con las olas del menú. */}
        {completado ? <BottomWaves inline width={anchoPantalla} style={{ marginTop: spacing.xl }} /> : null}
      </ScrollView>

      <CalificarRepartidorModal
        visible={calificando}
        orderId={order.id}
        driverName={order.driverName}
        onClose={cerrarCalificacion}
      />
      <CalificarRepartidorModal
        visible={calificandoLocal}
        orderId={order.id}
        tipo="comercio"
        merchantName={pendientes.local_nombre}
        onClose={cerrarCalificacionLocal}
      />
      <ChoqueDeManos
        visible={celebrando}
        subtitulo="Tu pedido llegó. ¡Que lo disfrutes!"
        onFin={despuesDeCelebrar}
      />
    </View>
  )
}

type Icono = keyof typeof Ionicons.glyphMap

/** Lo que pasa ahora, en una frase y con su color. */
function estadoAhora(order: Order, listo: boolean, cancelado: boolean) {
  const naranja = { color: Colors.primary, fondo: Colors.chipBg, texto: Colors.primaryText }
  const verde = { color: Colors.success, fondo: Colors.successBg, texto: Colors.successText }
  const ambar = { color: Colors.warning, fondo: Colors.warningBg, texto: Colors.warningText }
  const rojo = { color: Colors.error, fondo: Colors.errorSurface, texto: Colors.errorText }
  const de = (t: typeof naranja, icono: Icono, titulo: string, detalle: string) => ({ ...t, icono, titulo, detalle })

  if (cancelado) return de(rojo, 'close-circle', 'Pedido cancelado',
    order.paymentStatus === 'paid' && ['CLIENTE_DESISTIO', 'CLIENTE_DESISTIO_CON_ENCARGO'].includes(order.cancelReasonCode ?? '')
      ? 'Cancelaste el pedido y aceptaste que el dinero pagado por la comida no será reembolsado.'
      : 'Si pagaste la comida, se te devuelve.')
  if (order.status === 'COMPLETED_CONFIRMED') return de(verde, 'happy', '¡Que lo disfrutes!', 'Pedido entregado y confirmado.')
  if (order.status === 'DELIVERED') return de(verde, 'checkmark-done', 'Entregado', 'Confirma que lo recibiste.')
  if (order.paymentStatus !== 'paid')
    return de(ambar, 'card', 'Falta confirmar el pago', 'El local empieza a cocinar cuando se confirme.')
  if (listo) return de(verde, 'bag-check', '¡Tu pedido está listo!', 'Confirma tu dirección y elige repartidor.')
  if (order.status === 'PENDING_ASSIGNMENT') return de(naranja, 'search', 'Buscando repartidor', 'Elige una de las ofertas que lleguen.')
  if (order.status === 'IN_TRANSIT' && order.driverAtDropoff)
    return de(verde, 'location', 'Tu repartidor llegó', 'Sal a recibirlo y dale tu código de entrega.')
  if (order.status === 'IN_TRANSIT') return de(naranja, 'bicycle', 'En camino a tu puerta', 'Tu repartidor ya lleva tu pedido.')
  // PICKED_UP en Courier: el local ya ingresó el código y se lo entregó.
  if (order.status === 'PICKED_UP') return de(naranja, 'bag-check', 'Tu repartidor ya tiene tu pedido', 'Está por salir hacia tu puerta.')
  if (order.status === 'ASSIGNED') return de(naranja, 'bicycle', 'Repartidor asignado', 'Va hacia el local a recoger tu pedido.')
  return de(naranja, 'restaurant', 'Se está preparando', 'Te avisamos apenas esté listo.')
}

const styles = StyleSheet.create({
  localIcono: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  ahora: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: spacing.md,
    padding: 12,
    borderRadius: radius.lg,
  },
  ahoraIcono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ahoraTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 17,
    color: Colors.textPrimary,
  },
  ahoraDetalle: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  grupo: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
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
  sosMapa: { position: 'absolute', right: 10, bottom: 10 },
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
    marginVertical: spacing.md,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.sm,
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
  rateLocal: { flex: 0, marginHorizontal: spacing.margin, marginBottom: spacing.md },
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
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  map: {
    height: 220,
  },
  localBloque: { marginHorizontal: spacing.margin, marginBottom: spacing.md, gap: spacing.md },
  chatLocalBoton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  chatLocalTextos: { flex: 1 },
  chatLocalTitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  chatLocalAyuda: { ...typography.small, color: Colors.textSecondary },
  chatLocalBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  chatLocalBadgeTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.white },
  card: {
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 17,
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
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 140,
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
