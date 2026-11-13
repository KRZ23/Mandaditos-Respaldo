import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import React, { useCallback, useEffect, useState, useRef } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  StyleSheet,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native'
import { BottomWaves } from '../auth/login/BottomWaves'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { useNavigation, useRoute, useFocusEffect, CommonActions, type RouteProp } from '@react-navigation/native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { DeliveryMap } from '../../components/DeliveryMap'
import { useRutaDelMandado } from '../../hooks/useRutaDelMandado'
import { AvisoReemplazoCliente } from '../../components/AvisoPlazo'
import { ChoqueDeManos } from '../../components/ChoqueDeManos'
import { SosBoton } from '../../components/Sos'
import { RutaPuntos } from '../../components/RutaPuntos'
import { CancelarMandadoSheet } from '../../components/CancelarMandadoSheet'
import type { CancelMotivo } from '../../services/orderService'
import { ContactCard } from '../../components/ContactCard'
import { DeliveryCodeCard } from '../../components/DeliveryCodeCard'
import { useOrderStore, isTrackable } from '../../store/orderStore'
import { useClientTracking } from '../../hooks/useClientTracking'
import { EmptyState } from '../../components/EmptyState'
import { TermsModal } from '../../components/TermsModal'
import { orderService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { Colors, legible } from '../../theme/colors'
import { typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import { haversineMeters } from '../../services/maps'
import { categoryLabel, deliveryModeLabel, ERRAND_CATEGORIES } from '../../config/errandDetails'
import type { Order, OrderStatus } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import { useErrandDraftStore } from '../../store/errandDraftStore'

type TrackingRouteProp = RouteProp<ClientTabParamList, 'Tracking'>

// 2026-11-09: los pasos son los de la entrega. "Pendiente" sobraba —aquí se
// llega con repartidor asignado— y faltaba "Recogido": con el encargo ya en la
// moto la barra seguía diciendo "Asignado". Lo que no tiene repartidor todavía
// (comercio en cocina, buscando) queda antes del primer paso.
const STEPS = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED_TO_DROPOFF', 'DELIVERED'] as const

const STATUS_ORDER: Record<OrderStatus, number> = {
  PREPARING: -1,
  PENDING_ASSIGNMENT: -1,
  ASSIGNED: 0,
  PICKED_UP: 1,
  IN_TRANSIT: 2,
  DELIVERED: 4,
  COMPLETED_CONFIRMED: 4,
  CANCELLED: -1,
}

// 2026-11-12: "Llegó" (el repartidor ya está en la puerta) entre En camino y Entregado.
const STEP_LABELS = ['Asignado', 'Recogido', 'En camino', 'Llegó', 'Entregado']

/** Lo que pasa ahora, dicho como lo diría una persona. */
const ESTADO: Partial<Record<OrderStatus, { titulo: string; icono: keyof typeof Ionicons.glyphMap }>> = {
  ASSIGNED: { titulo: 'Tu repartidor va al punto de recojo', icono: 'bicycle' },
  PICKED_UP: { titulo: 'Ya recogió tu encargo', icono: 'cube' },
  IN_TRANSIT: { titulo: 'Va en camino a la entrega', icono: 'navigate' },
  DELIVERED: { titulo: 'Llegó tu encargo', icono: 'checkmark-done' },
  COMPLETED_CONFIRMED: { titulo: 'Mandado completado', icono: 'checkmark-circle' },
  CANCELLED: { titulo: 'Pedido cancelado', icono: 'close-circle' },
}

/**
 * Qué puede mostrar esta pantalla: lo que se sigue en vivo, más el pedido ya
 * confirmado —para que confirmar la entrega no vacíe la pantalla en el acto—.
 */
const isViewable = (order: Order | null | undefined): boolean =>
  isTrackable(order) || order?.status === 'COMPLETED_CONFIRMED'

const CONNECTION_MESSAGES: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  connected: { label: 'En vivo', color: Colors.successText, icon: 'radio-outline' },
  disconnected: { label: 'Desconectado', color: Colors.textDisabled, icon: 'radio-outline' },
}

export const TrackingScreen = () => {
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
  const insets = useSafeAreaInsets()
  const bottomSpace = useBottomSpace()
  const { width: anchoPantalla } = useWindowDimensions()
  const { activeOrder, confirmDelivery, isLoading, orders, updateOrderStatus } = useOrderStore()
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const navRoute = useRoute<TrackingRouteProp>()
  const navigation = useNavigation<any>()
  const requestedOrderId = navRoute.params?.orderId
  const [refreshing, setRefreshing] = useState(false)

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchOrders()
    } finally {
      setRefreshing(false)
    }
  }, [fetchOrders])

  // El repartidor mueve el estado desde afuera: entrar tiene que traer lo
  // último, no lo que quedó en el store de la visita anterior.
  useFocusEffect(
    useCallback(() => {
      void fetchOrders()
    }, [fetchOrders]),
  )
  // Solo pedidos con repartidor asignado: seguir uno que nadie tomó no muestra
  // nada —no hay posición ni avance— y el mapa del inicio ya cubre la espera.
  // Sin este filtro, entrar acá durante la espera agarraba `orders[último]`, que
  // podía ser justo el mandado que todavía estaba buscando repartidor.
  //
  // El pedido ya confirmado sigue siendo visible: si no, confirmar la entrega
  // vaciaba la pantalla en el mismo gesto y el usuario no llegaba a ver el
  // cierre. Se muestra, pero no se elige por su cuenta.
  const order =
    (requestedOrderId && orders.find((o) => o.id === requestedOrderId)) ||
    (isViewable(activeOrder) && activeOrder?.orderKind !== 'MERCHANT' ? activeOrder : null) ||
    [...orders].reverse().find((o) => isTrackable(o) && o.orderKind !== 'MERCHANT')

  // Un pedido de Courier pedido por id (una notificación, un enlace viejo) no
  // se sigue acá: se manda a su seguimiento, en su módulo. Aquí faltan la
  // cocina y la elección de repartidor, y "Ver la búsqueda" armaba la espera
  // de Mandados con un pedido de comida.
  const esComida = order?.orderKind === 'MERCHANT'
  useEffect(() => {
    if (!esComida || !order) return
    const destino = order.status === 'PENDING_ASSIGNMENT' || order.courierDeliveryPending ? 'CourierDelivery' : 'CourierTracking'
    navigation.dispatch(
      CommonActions.navigate({
        name: 'CourierModule',
        params: { screen: 'Main', params: { screen: destino, params: { orderId: order.id } } },
      }),
    )
  }, [esComida, order?.id, order?.status, order?.courierDeliveryPending, navigation])

  const { driverLocation, connectionStatus, lastUpdateAgo, route, currentStep } = useClientTracking(order)

  const [mapExpanded, setMapExpanded] = useState(false)
  const [confirmCancelVisible, setConfirmCancelVisible] = useState(false)
  const [clausulaVisible, setClausulaVisible] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Ciclo 34: modal de calificación tras confirmar la entrega.
  const [reviewVisible, setReviewVisible] = useState(false)
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewComment, setReviewComment] = useState('')
  const [reviewSubmitting, setReviewSubmitting] = useState(false)
  // 2026-11-09: choque de manos al confirmar; después, calificar y al mapa.
  const [celebrando, setCelebrando] = useState(false)
  const salirTrasCalificar = useRef(false)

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


  // Todos los hooks van ANTES del early return de "sin pedido activo": si
  // alguno queda debajo, al pasar de tener pedido a no tenerlo React ve menos
  // hooks que en el render anterior y revienta con "Rendered fewer hooks than
  // expected". `order` puede ser undefined acá — de ahí los `?.`.

  // 2026-11-09: el mismo mapa que ve el repartidor. Una meta a la vez —el
  // paquete y la ruta hasta él mientras va a recogerlo; la bandera y la ruta a
  // la entrega cuando ya lo lleva—, con la moto donde está.
  const { mapProps: rutaProps } = useRutaDelMandado(order, driverLocation)

  const mapProps = {
    ...rutaProps,
    currentLocation: driverLocation,
    trail: currentStep > 0 ? route.slice(0, currentStep + 1) : [],
    trailStyle: { color: Colors.textDisabled, width: 2, dashed: true },
  }

  // `Home` es una pestaña dentro de `Main` (el drawer): desde aquí hay que
  // nombrar el navegador; `navigate('Home')` a secas no lo encuentra nadie.
  const irAlMapa = () => navigation.navigate('Main', { screen: 'Home' })

  const navBar = (
    // Mismo orden que el resto de la app: menú a la izquierda, cerrar a la
    // derecha. La X hace lo que hacía la flecha: volver.
    <View style={[styles.navBar, { paddingTop: insets.top + 8 }]}>
      <TouchableOpacity accessibilityLabel="Abrir menú" accessibilityRole="button" onPress={() => navigation.openDrawer()} style={styles.navButton}>
        <Ionicons name="menu" size={24} color={Colors.textPrimary} />
      </TouchableOpacity>
      <Text style={styles.navTitle}>Seguimiento</Text>
      <TouchableOpacity
        accessibilityLabel="Cerrar seguimiento"
        accessibilityRole="button"
        onPress={() => navigation.goBack()}
        style={styles.navButton}
      >
        <Ionicons name="close" size={26} color={Colors.textPrimary} />
      </TouchableOpacity>
    </View>
  )

  /**
   * El mandado volvió a la bolsa: se rearma la espera del mapa con sus datos.
   * Al asignarse, el borrador se había limpiado (`leaveSearching`), así que sin
   * esto el cliente no tenía dónde ver las ofertas nuevas ni cambiar la tarifa.
   */
  const retomarBusqueda = useCallback((o: Order) => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'searching' && draft.searchingOrderId === o.id) {
      navigation.navigate('Main', { screen: 'Home' })
      return
    }
    // Una sola actualización: el mapa nunca debe ver un borrador intermedio
    // en «pickup» mientras estamos restaurando un mandado ya publicado.
    useErrandDraftStore.setState({
      step: 'searching', searchingOrderId: o.id, searchingStartedAt: Date.now(),
      pickupAddress: o.pickupAddress ?? '',
      pickupCoords: o.pickupLat != null && o.pickupLng != null ? { latitude: o.pickupLat, longitude: o.pickupLng } : null,
      deliveryAddress: o.deliveryAddress ?? '',
      deliveryCoords: o.deliveryLat != null && o.deliveryLng != null ? { latitude: o.deliveryLat, longitude: o.deliveryLng } : null,
      description: o.itemDescription ?? '', fee: o.deliveryFee, feeTocado: true,
      tarifa: null, routeKm: null,
      deliveryMode: o.deliveryMode === 'AL_INMUEBLE' ? 'AL_INMUEBLE' : 'A_LA_PUERTA',
      itemCategory: ERRAND_CATEGORIES.find((category) => category === o.itemCategory) ?? null,
      senderPhone: o.senderPhone ?? '', recipientPhone: o.recipientPhone ?? '',
      driverNotes: o.driverNotes ?? '', recipientType: o.recipientType === 'OTHER' ? 'OTHER' : 'SELF',
      recipientName: o.recipientName ?? '', paymentMethod: o.paymentMethod ?? 'EFECTIVO',
      recipientPays: false,
    })
    navigation.navigate('Main', { screen: 'Home' })
  }, [navigation])

  // Si el repartidor lo soltó, el pedido sigue activo en la bolsa. Volver a
  // la espera permite ver y elegir ofertas sin pasar por una pantalla vacía.
  useFocusEffect(useCallback(() => {
    if (order?.status === 'PENDING_ASSIGNMENT' && !esComida &&
        (!requestedOrderId || order.id === requestedOrderId)) {
      retomarBusqueda(order)
    }
  }, [order, requestedOrderId, retomarBusqueda]))

  // Sin pedido, o el pedido pedido ya no existe (cancelado y borrado), o
  // todavía nadie lo tomó.
  const waitingForDriver = !!order && order.status === 'PENDING_ASSIGNMENT'
  if (!order || (requestedOrderId && order.id !== requestedOrderId) || !isViewable(order)) {
    // Con la barra de siempre: sin ella esta vista no tenía salida, y se llega
    // acá sin buscarlo — p. ej. cuando el repartidor suelta el mandado (o el
    // barrido se lo quita) y vuelve a la bolsa con la pantalla abierta.
    return (
      <View style={styles.container}>
        {navBar}
        <EmptyState
          icon={waitingForDriver ? 'search-outline' : 'locate-outline'}
          title={waitingForDriver ? 'Todavía nadie lo tomó' : 'Sin pedido activo'}
          subtitle={
            waitingForDriver
              ? 'Tu mandado está esperando repartidor. Puedes ver las ofertas y ajustar la tarifa en el mapa.'
              : 'Crea un mandado para ver su seguimiento aquí'
          }
          buttonLabel={waitingForDriver ? 'Ver la búsqueda' : 'Ir al mapa'}
          onButtonPress={() => (waitingForDriver && order && !esComida ? retomarBusqueda(order) : irAlMapa())}
        />
      </View>
    )
  }

  const currentStepIndex = order.status === 'IN_TRANSIT' && order.driverAtDropoff ? 3 : STATUS_ORDER[order.status]
  const isDelivered = order.status === 'DELIVERED'
  const isCompleted = order.status === 'COMPLETED_CONFIRMED'
  const connInfo = CONNECTION_MESSAGES[connectionStatus]
  const hasDriver =
    order.status === 'ASSIGNED' ||
    order.status === 'PICKED_UP' ||
    order.status === 'IN_TRANSIT' ||
    order.status === 'DELIVERED'
  const mismaReferenciaDeMapa =
    !!order.pickupAddress?.trim() &&
    order.pickupAddress.trim().toLocaleLowerCase() === order.deliveryAddress?.trim().toLocaleLowerCase() &&
    order.pickupLat != null && order.pickupLng != null &&
    order.deliveryLat != null && order.deliveryLng != null &&
    haversineMeters(
      { latitude: order.pickupLat, longitude: order.pickupLng },
      { latitude: order.deliveryLat, longitude: order.deliveryLng },
    ) > 50
  const estado =
    order.status === 'IN_TRANSIT' && order.driverAtDropoff
      ? { titulo: 'Tu repartidor llegó: sal a recibirlo', icono: 'location' as const }
      : ESTADO[order.status]
  // Ciclo 38: cancelar sigue siendo posible después del recojo, pero deja de
  // ser gratis. `encargoYaRecogido` es lo que cambia el texto de la
  // confirmación, que es donde el cliente tiene que enterarse.
  const encargoYaRecogido = order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT'
  // 2026-11-12: con el código de entrega validado ya lo recibió; no se cancela.
  const canCancel =
    (order.status === 'PENDING_ASSIGNMENT' || order.status === 'ASSIGNED' || encargoYaRecogido) &&
    order.deliveryCodeRequired !== false
  const isCancelled = order.status === 'CANCELLED'

  const handleConfirm = async () => {
    await confirmDelivery(order.id)
    // Solo si de verdad quedó cerrado: el store ya avisó si falló.
    const cerrado = useOrderStore.getState().orders.find((o) => o.id === order.id)
    if (cerrado?.status === 'COMPLETED_CONFIRMED') setCelebrando(true)
  }

  /** Terminó la celebración: calificar (si hay repartidor) y volver al mapa. */
  const despuesDeCelebrar = () => {
    setCelebrando(false)
    if (order.driverId) {
      salirTrasCalificar.current = true
      setReviewRating(5)
      setReviewComment('')
      setReviewVisible(true)
    } else {
      irAlMapa()
    }
  }

  const cerrarCalificacion = () => {
    setReviewVisible(false)
    if (salirTrasCalificar.current) {
      salirTrasCalificar.current = false
      irAlMapa()
    }
  }

  const handleCancelOrder = async (cancelMotivo: CancelMotivo, cancelNotas: string) => {
    setCancelError(null)
    // Ciclo 77: con el encargo recogido, el servidor exige la constancia de que
    // se aceptó este aviso. Solo se manda desde acá, que es donde se muestra.
    const ok = await updateOrderStatus(
      order.id,
      'CANCELLED',
      {
        ...(encargoYaRecogido ? { lateCancelAck: true as const } : {}),
        cancelMotivo,
        cancelNotas: cancelNotas || undefined,
      },
    )
    if (ok) {
      setConfirmCancelVisible(false)
      // La orden se borró en el servidor: fuera de la pantalla.
      navigation.navigate('Main', { screen: 'MyErrands' })
    } else {
      setCancelError('No se pudo cancelar. Verifica tu conexión y reintenta.')
    }
  }

  const handleSubmitReview = async () => {
    setReviewSubmitting(true)
    try {
      await orderService.submitReview(order.id, {
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      })
      notify.success('¡Gracias por calificar!')
      setReviewComment('')
      cerrarCalificacion()
    } catch (err) {
      // 409 con `review_exists` lo traduce el servidor; los 4xx llegan intactos.
      notifyError(err, 'No se pudo guardar la calificación')
    } finally {
      setReviewSubmitting(false)
    }
  }

  // Ciclo 23: lo que se detalló al pedirlo, para comprobarlo sin volver a abrir el mandado.
  const detalles = [deliveryModeLabel(order.deliveryMode), categoryLabel(order.itemCategory)].filter(Boolean)

  return (
    <View style={styles.container}>
      {/* Fija arriba: dentro del scroll se iba con el contenido y lo de abajo
          quedaba medio cortado bajo ella. */}
      {navBar}
    <ScrollView
      style={styles.flex}
      contentContainerStyle={{ paddingBottom: isCompleted ? 0 : bottomSpace.scrollWithFab, paddingTop: spacing.sm }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
      }
    >
      {/* Qué pasa ahora, en grande; debajo, qué se pidió. */}
      <View style={styles.estado}>
        {estado ? (
          <View style={[styles.estadoIcono, isCancelled && styles.estadoIconoError]}>
            <Ionicons name={estado.icono} size={22} color={isCancelled ? Colors.errorText : Colors.primary} />
          </View>
        ) : null}
        <View style={styles.flex}>
          <Text style={styles.estadoTitulo}>{estado?.titulo ?? 'Seguimiento'}</Text>
          <Text style={styles.estadoSub} numberOfLines={2}>
            {order.itemDescription}
            {detalles.length > 0 ? ` · ${detalles.join(' · ')}` : ''}
          </Text>
        </View>
      </View>

      {/* El repartidor no llega al recojo: se lo cambiamos solos. */}
      <AvisoReemplazoCliente
        status={order.status}
        arriveBy={order.arriveBy}
        releaseAt={order.releaseAt}
      />

      <View style={styles.mapContainer}>
        <DeliveryMap {...mapProps} />

        <TouchableOpacity hitSlop={8} accessibilityRole="button"
          style={styles.expandButton}
          onPress={() => setMapExpanded(true)}
          accessibilityLabel="Ver mapa en pantalla completa"
        >
          <Ionicons name="expand-outline" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.connectionBadge}>
          <Ionicons name={connInfo.icon} size={14} color={connInfo.color} />
          <Text style={[styles.connectionText, { color: legible(connInfo.color) }]}>{connInfo.label}</Text>
          {lastUpdateAgo !== null && connectionStatus === 'connected' && (
            <Text style={styles.connectionAgo}>
              · hace {lastUpdateAgo < 60 ? `${lastUpdateAgo} s` : `${Math.floor(lastUpdateAgo / 60)} min`}
            </Text>
          )}
        </View>

        {/* Leyenda con los mismos íconos del mapa: solo la meta de ahora. */}
        <View style={styles.mapPinOverlay}>
          {rutaProps.storeCoords ? (
            <View style={styles.pinItem}>
              <View style={[styles.leyendaIcono, { backgroundColor: Colors.mapStore }]}>
                <Ionicons name="cube" size={10} color={Colors.white} />
              </View>
              <Text style={styles.pinLabel}>Recojo</Text>
            </View>
          ) : (
            <View style={styles.pinItem}>
              <View style={[styles.leyendaIcono, { backgroundColor: Colors.textPrimary }]}>
                <Ionicons name="flag" size={10} color={Colors.white} />
              </View>
              <Text style={styles.pinLabel}>Entrega</Text>
            </View>
          )}
          {hasDriver ? (
            <>
              <View style={styles.pinDivider} />
              <View style={styles.pinItem}>
                <View style={[styles.leyendaIcono, { backgroundColor: Colors.primary }]}>
                  <MaterialCommunityIcons name="moped" size={11} color={Colors.white} />
                </View>
                <Text style={styles.pinLabel}>Repartidor</Text>
              </View>
            </>
          ) : null}
        </View>

        {/* 2026-11-09: emergencias mientras el mandado está en curso. */}
        {hasDriver && !isCompleted && !isCancelled && order.status !== 'DELIVERED' ? (
          <SosBoton orderId={order.id} style={styles.sosMapa} />
        ) : null}
      </View>

      <Modal
        visible={mapExpanded}
        animationType="slide"
        onRequestClose={() => setMapExpanded(false)}
      >
        <View style={styles.fullscreenMap}>
          <DeliveryMap {...mapProps} />
          <TouchableOpacity accessibilityRole="button"
            style={[styles.collapseButton, { top: insets.top + spacing.sm }]}
            onPress={() => setMapExpanded(false)}
            accessibilityLabel="Cerrar mapa"
          >
            <Ionicons name="close" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </Modal>

      <View style={styles.statusBar}>
        {STEPS.map((step, index) => (
          <React.Fragment key={step}>
            <View style={styles.stepContainer}>
              <View
                style={[
                  styles.stepCircle,
                  index <= currentStepIndex
                    ? { backgroundColor: Colors.primary }
                    : { backgroundColor: Colors.border },
                ]}
              >
                {index < currentStepIndex || isCompleted ? (
                  <Ionicons name="checkmark" size={14} color={Colors.white} />
                ) : (
                  <Text style={[styles.stepNumber, { color: index <= currentStepIndex ? Colors.white : Colors.textPrimary }]}>
                    {index + 1}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  index <= currentStepIndex
                    ? { color: Colors.textPrimary }
                    : { color: Colors.textDisabled },
                ]}
              >
                {STEP_LABELS[index]}
              </Text>
            </View>
            {index < STEPS.length - 1 && (
              <View
                style={[
                  styles.stepLine,
                  index < currentStepIndex
                    ? { backgroundColor: Colors.primary }
                    : { backgroundColor: Colors.border },
                ]}
              />
            )}
          </React.Fragment>
        ))}
      </View>

      {hasDriver && (
        <ContactCard orderId={order.id} status={order.status} />
      )}

      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>Tu mandado</Text>
        {/* Los mismos íconos que el mapa: paquete en el recojo, bandera en la entrega. */}
        <RutaPuntos
          recojo={{ etiqueta: 'RECOJO', direccion: order.pickupAddress }}
          entrega={{
            etiqueta: 'ENTREGA',
            direccion: order.deliveryAddress,
            detalle: order.recipientType === 'OTHER' && order.recipientName ? `Recibe ${order.recipientName}` : null,
          }}
        />
        {mismaReferenciaDeMapa && (
          <Text style={styles.mismaReferencia}>
            El mapa encontró el mismo nombre de referencia para ambos puntos; A y B están marcados en lugares distintos.
          </Text>
        )}
        <View style={styles.infoDivisor} />
        <View style={styles.infoRow}>
          <Ionicons name="cash-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.infoLabel}>Tarifa del repartidor</Text>
          <Text style={styles.infoValue}>{formatCurrency(order.deliveryFee)}</Text>
        </View>
      </View>

      <DeliveryCodeCard order={order} />

      {canCancel && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.cancelledButton}
          onPress={() => {
            setCancelError(null)
            setConfirmCancelVisible(true)
          }}
          disabled={isLoading}
        >
          <Ionicons name="close-circle-outline" size={24} color={Colors.error} />
          <Text style={styles.cancelledButtonText}>
            {isLoading ? 'Cancelando...' : 'Cancelar pedido'}
          </Text>
        </TouchableOpacity>
      )}

      {isDelivered && !isCompleted && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.confirmButton}
          onPress={handleConfirm}
          disabled={isLoading}
        >
          <Ionicons name="checkmark-circle-outline" size={24} color={Colors.white} />
          <Text style={styles.confirmButtonText}>
            {isLoading ? 'Confirmando...' : 'Confirmar Recibido'}
          </Text>
        </TouchableOpacity>
      )}

      {isCompleted && (
        <View style={styles.completedSection}>
          <View style={styles.completedBanner}>
            <Ionicons name="checkmark-circle" size={24} color={Colors.success} />
            <Text style={styles.completedText}>Pedido completado</Text>
          </View>
          {/* Ciclo 34: calificar al repartidor y ver su perfil con los
              comentarios de otros clientes. */}
          {order.driverId && (
            <View style={styles.completedActions}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.rateButton}
                onPress={() => {
                  setReviewRating(5)
                  setReviewComment('')
                  setReviewVisible(true)
                }}
              >
                <Ionicons name="star-outline" size={20} color={Colors.white} />
                <Text style={styles.rateButtonText}>Calificar repartidor</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.profileButton}
                onPress={() => navigation.navigate('DriverProfile', { driverId: order.driverId! })}
              >
                <Ionicons name="person-circle-outline" size={20} color={Colors.primary} />
                <Text style={styles.profileButtonText}>Ver perfil</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {isCancelled && (
        <View style={styles.cancelledBanner}>
          <Ionicons name="close-circle" size={24} color={Colors.error} />
          <Text style={styles.cancelledBannerText}>Pedido cancelado</Text>
        </View>
      )}

      {/* 2026-11-09: cancelar pide motivo y escribir CANCELAR. */}
      <CancelarMandadoSheet
        visible={confirmCancelVisible}
        onClose={() => setConfirmCancelVisible(false)}
        onConfirm={handleCancelOrder}
        busy={isLoading}
        error={cancelError}
        conRepartidor={hasDriver}
        conEncargo={encargoYaRecogido}
        onVerClausula={() => {
          // Un modal encima de otro no se presenta en iOS: se cierra este, se
          // lee la cláusula y al cerrarla se vuelve acá.
          setConfirmCancelVisible(false)
          setClausulaVisible(true)
        }}
      />
      {/* Ciclo 77: la cláusula completa, a un toque del botón que la dispara. */}
      <TermsModal
        visible={clausulaVisible}
        onClose={() => {
          setClausulaVisible(false)
          setConfirmCancelVisible(true)
        }}
        irACancelacion
      />

      <Modal
        visible={reviewVisible}
        animationType="fade"
        transparent
        onRequestClose={cerrarCalificacion}
      >
        <KeyboardAvoidingView style={[styles.modalOverlay, { paddingBottom: teclado }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Calificar al repartidor</Text>
            <Text style={styles.modalBody}>
              ¿Cómo fue la entrega de {order.driverName ?? 'tu repartidor'}?
            </Text>

            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity accessibilityRole="button"
                  key={star}
                  onPress={() => setReviewRating(star)}
                  accessibilityLabel={star === 1 ? "1 estrella" : `${star} estrellas`}
                  accessibilityState={{ selected: star === reviewRating }}
                >
                  <Ionicons
                    name={star <= reviewRating ? 'star' : 'star-outline'}
                    size={36}
                    color={Colors.warning}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.reviewInput}
              value={reviewComment}
              onChangeText={setReviewComment}
              placeholder="Cuéntale a otros cómo fue (opcional)"
              placeholderTextColor={Colors.textDisabled}
              maxLength={500}
              multiline
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.modalCancelButton}
                onPress={cerrarCalificacion}
                disabled={reviewSubmitting}
              >
                <Text style={styles.modalCancelText}>Después</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.reviewSubmitButton}
                onPress={handleSubmitReview}
                disabled={reviewSubmitting}
              >
                <Text style={styles.reviewSubmitText}>
                  {reviewSubmitting ? 'Enviando...' : 'Calificar'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {/* 2026-11-12: el mandado terminado cierra con las olas del menú. */}
      {isCompleted ? <BottomWaves inline width={anchoPantalla} style={{ marginTop: spacing.xl }} /> : null}
    </ScrollView>
    <ChoqueDeManos
      visible={celebrando}
      subtitulo="Tu mandado llegó. Gracias por confiar en Mandaditos."
      onFin={despuesDeCelebrar}
    />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: Colors.surface,
  },
  navButton: {
    padding: 8,
  },
  navTitle: {
    ...typography.title,
    flex: 1,
    textAlign: 'center',
  },
  title: {
    ...typography.headline,
  },
  mapContainer: {
    height: 240,
    margin: 16,
    borderRadius: 20,
    overflow: 'hidden',
    ...clayShadow,
  },
  expandButton: {
    position: 'absolute',
    top: 10,
    left: 10,
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: Colors.surfaceGlass,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  fullscreenMap: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  collapseButton: {
    position: 'absolute',
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceGlass,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  connectionBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surfaceGlass,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    ...clayShadow,
  },
  connectionText: {
    ...typography.small,
  },
  connectionAgo: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 11,
    color: Colors.textDisabled,
  },
  sosMapa: { position: 'absolute', right: 10, bottom: 10 },
  mapPinOverlay: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceGlass,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    gap: 8,
    ...clayShadow,
  },
  pinItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pinLabel: {
    fontSize: 11,
    color: Colors.textPrimary,
    fontFamily: 'NunitoSans_500Medium',
    fontWeight: '500',
  },
  pinDivider: {
    width: 1,
    height: 12,
    backgroundColor: Colors.border,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    marginHorizontal: 16,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  stepContainer: {
    alignItems: 'center',
    gap: 6,
  },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: {
    fontSize: 12,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
  stepLabel: {
    fontSize: 10,
    fontFamily: 'NunitoSans_500Medium',
    fontWeight: '500',
  },
  stepLine: {
    width: 32,
    height: 2,
    marginBottom: 22,
  },
  flex: { flex: 1 },
  estado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm + 4,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  estadoIcono: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  estadoIconoError: { backgroundColor: Colors.errorBg },
  estadoTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 17,
  },
  estadoSub: {
    ...typography.caption,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  leyendaIcono: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rutaFila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rutaPunto: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rutaLetra: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
  },
  rutaDatos: { flex: 1, minWidth: 0, gap: 2 },
  rutaEtiqueta: {
    ...typography.small,
    color: Colors.textSecondary,
    fontFamily: 'NunitoSans_700Bold',
    letterSpacing: 0.35,
  },
  rutaTexto: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  mismaReferencia: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 32,
    marginTop: -4,
  },
  rutaLinea: {
    width: 2,
    height: 12,
    backgroundColor: Colors.border,
    marginLeft: 10,
    marginVertical: 2,
  },
  infoDivisor: { height: 1, backgroundColor: Colors.border, marginVertical: spacing.sm + 2 },
  infoCard: {
    backgroundColor: Colors.surface,
    margin: 16,
    marginTop: 8,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
    gap: 10,
  },
  infoTitle: {
    ...typography.bodyBold,
    marginBottom: 4,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoLabel: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 14,
    color: Colors.textSecondary,
    flex: 1,
  },
  infoValue: {
    fontSize: 14,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  confirmButton: {
    // 2026-11-09: aire fijo con el bloque de arriba (antes quedaba pegado al
    // código de entrega).
    marginTop: spacing.md,
    backgroundColor: Colors.success,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  confirmButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    // Fondo sólido: `successBg` es translúcido y con sombra se veía gris.
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.successBorder,
    ...clayShadow,
  },
  completedSection: {
    // 2026-11-09: aire fijo con el bloque de arriba (antes quedaba pegado al
    // código de entrega).
    marginTop: spacing.md,
    gap: 10,
  },
  completedActions: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
  },
  rateButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  rateButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  profileButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary + '22',
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  profileButtonText: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginVertical: 8,
  },
  reviewInput: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  reviewSubmitButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  reviewSubmitText: {
    ...typography.bodyBold,
    color: Colors.white,
    textAlign: 'center',
  },
  completedText: {
    ...typography.bodyBold,
    color: Colors.successText,
  },
  cancelledButton: {
    // 2026-11-09: aire fijo con el bloque de arriba (antes quedaba pegado al
    // código de entrega).
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.errorBg,
    borderWidth: 1,
    borderColor: Colors.error,
  },
  cancelledButtonText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
  cancelledBanner: {
    // 2026-11-09: aire fijo con el bloque de arriba (antes quedaba pegado al
    // código de entrega).
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.errorSurface,
    ...clayShadow,
  },
  cancelledBannerText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: Colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  modalCard: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
    ...clayShadow,
  },
  modalTitle: {
    ...typography.title,
  },
  modalBody: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  modalLink: {
    ...typography.small,
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  modalError: {
    ...typography.small,
    color: Colors.errorText,
    textAlign: 'center',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalCancelButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.border,
  },
  modalCancelText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  modalConfirmButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.error,
  },
  modalConfirmText: {
    ...typography.bodyBold,
    color: Colors.white,
    textAlign: 'center',
  },
})
