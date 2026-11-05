import React, { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  Linking,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { DeliveryMap } from '../../components/DeliveryMap'
import { useOrderStore } from '../../store/orderStore'
import { notify } from '../../store/feedbackStore'
import { PickupCodeCard } from '../../components/PickupCodeCard'
import { orderService, mapsService } from '../../services'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { useNavigationRoute } from '../../hooks/useNavigationRoute'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { ContactCard } from '../../components/ContactCard'
import { OfflineBanner } from '../../components/OfflineBanner'
import { EmptyState } from '../../components/EmptyState'
import { ReleaseOrderSheet } from '../../components/ReleaseOrderSheet'
import { NavAppSheet } from '../../components/NavAppSheet'
import { usePickupProof } from '../../hooks/usePickupProof'
import { AppHeader } from '../../components/AppHeader'
import { Colors, tint } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency, toE164Peru } from '../../utils'
import { errorMessage } from '../../utils/errorMessage'
import {
  openExternalNavigation,
  getPreferredNavApp,
  setPreferredNavApp,
  type NavApp,
} from '../../utils/externalNavigation'
import {
  categoryLabel,
  deliveryModeLabel,
  DELIVERY_MODE_LABELS,
  type DeliveryMode,
} from '../../config/errandDetails'
import type { DeliveryStatus, Coordinates, PaymentMethod, OrderStatus } from '../../types'
import type { DriverScreensParamList } from '../../types/navigation'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/** Mientras el mandado está en curso los teléfonos se muestran; después no. */
const PHONE_VISIBLE_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

/**
 * Cada botón reporta el estado al que se PASA, no en el que se está.
 *
 * Estaba corrido una posición: "Llegué al punto de recojo" mandaba `ASSIGNED`,
 * que es donde el pedido ya estaba. El resultado es que ningún botón hacía
 * avanzar nada — en la base, todas las entregas quedaron en `ASSIGNED`, con
 * `picked_up_at` y `delivered_at` en NULL, y ningún pedido llegó nunca a
 * `DELIVERED`. Las etiquetas siempre describieron bien la acción; el estado
 * que viajaba era el equivocado.
 */
const NEXT_ACTIONS: { status: DeliveryStatus; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { status: 'ARRIVED_TO_PICKUP', label: 'Llegué al punto de recojo', icon: 'cube-outline' },
  { status: 'IN_TRANSIT', label: 'Encargo recogido, en camino', icon: 'car-outline' },
  { status: 'DELIVERED', label: 'Encargo entregado', icon: 'checkmark-circle-outline' },
]

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  YAPE: 'Yape',
  PLIN: 'Plin',
  TARJETA: 'Tarjeta',
  EFECTIVO: 'Efectivo',
}

const PAYMENT_METHOD_ICONS: Record<PaymentMethod, keyof typeof Ionicons.glyphMap> = {
  YAPE: 'wallet',
  PLIN: 'phone-portrait',
  TARJETA: 'card',
  EFECTIVO: 'cash',
}

export const ActiveDeliveryScreen = () => {
  const bottomSpace = useBottomSpace()
  const insets = useSafeAreaInsets()
  const { activeOrder, isLoading, updateDeliveryStatus } = useOrderStore()
  const { isConnected, enqueue } = useOfflineSync()
  const navigation = useNavigation<MaterialTopTabNavigationProp<DriverScreensParamList, 'ActiveDelivery'>>()
  const order = activeOrder

  const gpsActive = !!order && order.status !== 'DELIVERED' && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED'

  // Fase 8 (R1): tras reiniciar la app el activeOrder del store está vacío —
  // recuperar la entrega en curso del backend para que el chat/teléfono sigan
  // disponibles. Sin esto el repartidor se quedaba sin acceso a la conversación.
  //
  // Se consulta al ENTRAR a la pantalla, no solo al montarla. Quien adopta el
  // pedido ganado es el evento `bid:accepted`, y un evento que no llega —app
  // en segundo plano, cambio de red, socket reconectando— dejaba al repartidor
  // con una entrega asignada en el servidor y "no hay entregas activas" en
  // pantalla. Como las pantallas del pager quedan montadas, el efecto de
  // montaje ya había corrido y no volvía a mirar: la única salida era
  // reiniciar la app. El servidor es la fuente de verdad de en qué entrega
  // estoy, así que se aplica lo que responda.
  useFocusEffect(
    useCallback(() => {
      let vivo = true
      orderService
        .getDriverActive()
        .then((active) => {
          if (!vivo) return
          const enStore = useOrderStore.getState().activeOrder
          if (active && active.id !== enStore?.id) {
            useOrderStore.getState().setActiveOrder(active)
          } else if (!active && enStore) {
            useOrderStore.getState().setActiveOrder(null)
          }
        })
        .catch(() => {})
      return () => {
        vivo = false
      }
    }, []),
  )

  const { reportLocation, reportStatus } = useTrackingSocket({
    orderId: order?.id,
    enabled: gpsActive,
    // El cliente canceló y el servidor borró la orden: fuera de la entrega.
    onOrderDeleted: useCallback(() => {
      useOrderStore.getState().setActiveOrder(null)
      navigation.navigate('Home')
    }, [navigation]),
  })

  const handleLocationChange = useCallback((coords: { latitude: number; longitude: number }) => {
    if (isConnected) return
    enqueue('GPS_COORDINATE', {
      latitude: coords.latitude,
      longitude: coords.longitude,
      timestamp: new Date().toISOString(),
    })
  }, [enqueue, isConnected])

  const handleSendLocation = useCallback((coords: { latitude: number; longitude: number }) => {
    reportLocation(coords.latitude, coords.longitude)
  }, [reportLocation])

  const { currentLocation, status: gpsStatus, route } = useDriverGps({
    isActive: gpsActive,
    orderId: order?.id,
    onLocationChange: handleLocationChange,
    sendLocation: handleSendLocation,
  })

  const [mapExpanded, setMapExpanded] = useState(false)

  // Ciclo 35: el cliente genera un código de confirmación y lo dicta EN
  // PERSONA. El repartidor lo ingresa acá antes de marcar la entrega como
  // hecha; sin verificación el servidor rechaza el DELIVERED con 409.
  // Ciclo 38: soltar el mandado por un percance.
  const [releaseVisible, setReleaseVisible] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [releaseError, setReleaseError] = useState<string | null>(null)

  // Ciclo 38: el código que el repartidor ANTERIOR dicta al entregar el
  // encargo. Es el mismo mecanismo que el de entrega, pero entre dos
  // repartidores en la calle en vez de repartidor y cliente.
  const [handoffCodeVisible, setHandoffCodeVisible] = useState(false)
  const [handoffCodeInput, setHandoffCodeInput] = useState('')
  const [handoffCodeError, setHandoffCodeError] = useState<string | null>(null)
  const [verifyingHandoff, setVerifyingHandoff] = useState(false)

  // Ciclo 40: qué app de navegación usar. Se pregunta una vez y se recuerda.
  const [eligiendoNavApp, setEligiendoNavApp] = useState(false)

  // Ciclo 19 fase 7: la foto del encargo, que el ciclo 41 hizo posible.
  const { enviarPrueba, enviandoPrueba } = usePickupProof(order?.id)

  const [codeModalVisible, setCodeModalVisible] = useState(false)
  const [codeInput, setCodeInput] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [verifyingCode, setVerifyingCode] = useState(false)

  const storeCoords: Coordinates | null =
    order?.pickupLat != null && order?.pickupLng != null
      ? { latitude: order.pickupLat, longitude: order.pickupLng }
      : null
  const deliveryCoords: Coordinates | null =
    order?.deliveryLat != null && order?.deliveryLng != null
      ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
      : null

  // Antes del recojo el repartidor va hacia el encargo; después, a entregarlo.
  const headingToPickup = order?.status === 'ASSIGNED' || order?.status === 'PENDING_ASSIGNMENT'

  // Tramo hacia el recojo (ámbar): solo mientras no haya recogido el encargo.
  const routeToStore = useNavigationRoute(
    headingToPickup ? currentLocation : null,
    headingToPickup ? storeCoords : null,
  )
  // Tramo hacia la entrega (teal): parte del punto de recojo mientras va hacia
  // él, y de la posición del repartidor una vez que ya salió con el encargo.
  const routeToDelivery = useNavigationRoute(
    headingToPickup ? storeCoords : currentLocation,
    deliveryCoords,
  )

  const mapProps = {
    storeCoords,
    deliveryCoords,
    currentLocation,
    trail: route,
    // Atenuado: acá lo importante son los tramos que faltan por recorrer.
    trailStyle: { color: Colors.textDisabled, width: 2, dashed: true },
    routeToStore,
    routeToDelivery,
  }

  // Marca la entrega como hecha y refresca el pedido del store. Se llama por
  // el botón "Encargo entregado" o tras confirmar el código en el modal. El
  // servidor responde 409 `delivery_code_required` mientras el código de
  // entrega —obligatorio en toda entrega— no se verificó: ahí se abre el modal.
  //
  // Va ANTES del `return` de "sin entrega activa" aunque solo se use después:
  // es el último hook del componente, y quedando debajo del return React
  // contaba menos hooks en esa rama y reventaba con "Rendered fewer hooks than
  // expected" justo al terminar una entrega, que es cuando `order` pasa a
  // null.
  const deliverOrder = useCallback(async () => {
    const orderId = order?.id
    if (!orderId) return
    const coords = currentLocation ?? undefined
    try {
      await orderService.updateDeliveryStatus(orderId, {
        deliveryStatus: 'DELIVERED',
        latitude: coords?.latitude,
        longitude: coords?.longitude,
      })
      const fresh = await orderService.getById(orderId)
      useOrderStore.getState().setActiveOrder(fresh)
      reportStatus('DELIVERED')
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === 'delivery_code_required') {
        setCodeModalVisible(true)
        return
      }
      notify.error(
        'No se pudo marcar la entrega',
        (err as { message?: string })?.message ?? 'Revisa tu conexión e inténtalo de nuevo',
      )
    }
  }, [order?.id, currentLocation, reportStatus])

  // La cabecera va también en esta rama. Sin pedido activo la pantalla se
  // quedaba sin hamburguesa, y como el pager tenía el swipe desactivado acá,
  // el repartidor no tenía ninguna forma de salir.
  if (!order) {
    return (
      <View style={styles.container}>
        <AppHeader title="Entrega Activa" />
        <EmptyState
          icon="bicycle-outline"
          title="Sin entrega activa"
          subtitle="Acepta un pedido desde el inicio para verlo aquí"
        />
      </View>
    )
  }

  const deliveryStatus = ((): DeliveryStatus => {
    if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') return 'DELIVERED'
    if (order.status === 'IN_TRANSIT') return 'IN_TRANSIT'
    if (order.status === 'PICKED_UP') return 'ARRIVED_TO_PICKUP'
    return 'ASSIGNED'
  })()

  const currentStepIndex = (() => {
    if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') return 3
    if (order.status === 'IN_TRANSIT') return 2
    if (order.status === 'PICKED_UP') return 1
    return 0
  })()

  const currentAction = NEXT_ACTIONS[currentStepIndex]

  // Un relevo cuyo encargo todavía no ha cambiado de manos: el mandado es suyo
  // pero el paquete no. `isHandoff` deja de venir en cuanto el traspaso se
  // confirma, porque el servidor limpia la custodia.
  const esRelevoPendiente = Boolean(order.isHandoff) && order.status === 'ASSIGNED'
  const isComplete = order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED'
  const esRecojoEnLocal = order.orderKind === 'MERCHANT' && order.status === 'ASSIGNED' && !esRelevoPendiente

  // Solo `paid` cuenta como prepagado, y lo escribe el webhook de la pasarela.
  // La condición es estricta a propósito: dar por pagado algo que no lo está
  // hace que el repartidor entregue gratis, que es peor que el doble cobro.
  const isPrepaid = order.paymentStatus === 'paid'
  const isUnconfirmedCard = order.paymentMethod === 'TARJETA' && !isPrepaid

  // Mismo ciclo de vida que `ContactCard`: los teléfonos están a mano mientras
  // el mandado se está haciendo, no después.
  const showContactPhones = PHONE_VISIBLE_STATUSES.includes(order.status)

  // A dónde tiene que ir ahora: al encargo si todavía no lo recogió, y al
  // destino una vez que salió con él.
  const navTarget = headingToPickup ? storeCoords : deliveryCoords

  /**
   * Suelta el mandado.
   *
   * La dirección del punto de traspaso se resuelve acá y no en el servidor: el
   * backend no habla con Nominatim, y quien tiene el mapa delante es el
   * repartidor. Si la geocodificación falla, se manda sin ella — el punto en el
   * mapa es lo que de verdad hace falta para ir a buscarlo.
   */
  const handleRelease = async (reason: string, notes: string) => {
    setReleasing(true)
    setReleaseError(null)
    try {
      let handoffAddress: string | undefined
      if (currentLocation) {
        handoffAddress =
          (await mapsService.reverseGeocode(currentLocation).catch(() => null)) ?? undefined
      }
      const res = await orderService.releaseOrder(order.id, { reason, notes, handoffAddress })
      setReleaseVisible(false)
      useOrderStore.getState().fetchOrders()
      if (res.cancelled) {
        notify.warning('El mandado se canceló', 'Ya había pasado por demasiados repartidores.')
      } else if (res.isHandoff) {
        notify.info(
          'Sigues con el encargo',
          'Cuídalo hasta que llegue el relevo. Te avisaremos cuando alguien lo tome.',
        )
      } else {
        notify.success('Mandado liberado', 'Ya está disponible para otro repartidor.')
      }
      navigation.navigate('Home')
    } catch (err) {
      setReleaseError(errorMessage(err, 'No se pudo soltar el mandado'))
    } finally {
      setReleasing(false)
    }
  }

  /**
   * Navegar hacia donde toque, con la app que el repartidor prefiera.
   *
   * La primera vez pregunta; después va directo. Preguntar en cada entrega
   * sería un toque de más justo cuando menos ganas hay de tocar la pantalla.
   */
  const handleOpenMaps = async () => {
    if (!navTarget) return
    const preferida = await getPreferredNavApp()
    if (!preferida) {
      setEligiendoNavApp(true)
      return
    }
    await navegarCon(preferida)
  }

  const navegarCon = async (app: NavApp) => {
    if (!navTarget) return
    const opened = await openExternalNavigation(navTarget, app)
    if (!opened) {
      notify.error(
        'No se pudo abrir el navegador',
        'Instala Google Maps o Waze, o abre la dirección a mano',
      )
    }
  }

  const callPhone = async (phone: string) => {
    try {
      await Linking.openURL(`tel:${toE164Peru(phone)}`)
    } catch {
      notify.error('No se pudo llamar', 'Abre el marcador e ingresa el número a mano')
    }
  }

  const handleConfirmHandoff = async () => {
    const clean = handoffCodeInput.trim()
    if (!/^\d{6}$/.test(clean)) {
      setHandoffCodeError('El código tiene 6 dígitos')
      return
    }
    setVerifyingHandoff(true)
    setHandoffCodeError(null)
    try {
      await orderService.verifyHandoffCode(order.id, clean)
      setHandoffCodeVisible(false)
      setHandoffCodeInput('')
      const fresh = await orderService.getById(order.id)
      useOrderStore.getState().setActiveOrder(fresh)
      notify.success('Encargo recibido', 'Ya puedes llevarlo al destino.')
    } catch (err) {
      setHandoffCodeError(errorMessage(err, 'No se pudo confirmar el traspaso'))
    } finally {
      setVerifyingHandoff(false)
    }
  }

  const handleConfirmCode = async () => {
    const orderId = order?.id
    if (!orderId) return
    const clean = codeInput.trim()
    if (!/^\d{6}$/.test(clean)) {
      setCodeError('El código tiene 6 dígitos')
      return
    }
    setVerifyingCode(true)
    setCodeError(null)
    try {
      await orderService.verifyDeliveryCode(orderId, clean)
      setCodeModalVisible(false)
      setCodeInput('')
      deliverOrder()
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === 'no_active_code') {
        // El cliente todavía no generó el código (el texto del servidor se lo
        // dice). Se refresca por si ya se verificó en otro lado y el flag
        // tiene que bajar. Un código vencido responde `code_expired`.
        orderService
          .getById(orderId)
          .then((fresh) => useOrderStore.getState().setActiveOrder(fresh))
          .catch(() => {})
      }
      setCodeError(
        (err as { message?: string })?.message ??
          'No se pudo validar el código. Revisa tu conexión.',
      )
    } finally {
      setVerifyingCode(false)
    }
  }

  const handleNext = () => {
    if (!currentAction) return

    // Entregar exige validar el código contra el servidor: encolado sin señal,
    // el servidor lo descartaría al sincronizar y el repartidor creería que
    // ya entregó.
    if (!isConnected && currentAction.status === 'DELIVERED' && order.deliveryCodeRequired) {
      notify.warning(
        'Necesitas conexión para entregar',
        'El código de entrega se valida en línea. Busca señal y vuelve a intentarlo.',
      )
      return
    }

    if (!isConnected) {
      enqueue('STATUS_CHANGE', {
        orderId: order.id,
        status: currentAction.status,
        timestamp: new Date().toISOString(),
      })
      return
    }

    if (currentAction.status === 'DELIVERED') {
      // Código de entrega sin validar: primero pedirlo en persona.
      if (order.deliveryCodeRequired) {
        setCodeModalVisible(true)
        return
      }
      deliverOrder()
      return
    }

    updateDeliveryStatus(order.id, currentAction.status, currentLocation ?? undefined)
    reportStatus(currentAction.status)
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}>
      {/* En Courier lo que ubica al repartidor es el local del que recoge, no
          la descripción del encargo: el título lo dice antes de entrar. */}
      <AppHeader
        title={order.orderKind === 'MERCHANT' ? 'Pedido Courier' : 'Entrega Activa'}
        subtitle={
          order.orderKind === 'MERCHANT'
            ? `${order.merchantName || 'Comercio'} · ${order.itemDescription}`
            : order.itemDescription
        }
      />

      <OfflineBanner isConnected={isConnected} />

      <DeliveryStepIndicator currentStatus={deliveryStatus} />

      <ContactCard
        orderId={order.id}
        status={order.status}
        // El chat y la llamada de esta tarjeta son con quien pidió el mandado.
        // Cuando el encargo es para un tercero son dos personas distintas, y el
        // destinatario ni siquiera tiene la app.
        hint={
          order.recipientType === 'OTHER'
            ? 'Pidió el mandado, pero no es quien lo recibe'
            : undefined
        }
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

        <View style={[styles.gpsBadge, { backgroundColor: gpsStatus === 'connected' ? Colors.success + '20' : Colors.surface + 'E6', borderColor: gpsStatus === 'connected' ? Colors.success : Colors.border }]}>
          <Ionicons
            name={gpsStatus === 'connected' ? 'radio-outline' : 'radio-outline'}
            size={14}
            color={gpsStatus === 'connected' ? Colors.success : Colors.textDisabled}
          />
          <Text style={[styles.gpsText, { color: gpsStatus === 'connected' ? Colors.success : Colors.textDisabled }]}>
            {gpsStatus === 'connected' ? 'GPS activo' : 'GPS inactivo'}
          </Text>
        </View>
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

      {/* El mapa de arriba dibuja el recorrido, pero no dice "gira a la derecha
          en 200 m". Sin esto el repartidor copiaba la dirección a mano en otra
          app. El destino cambia solo según dónde esté del mandado. */}
      {navTarget && !isComplete && (
        <TouchableOpacity accessibilityRole="button" style={styles.navButton} onPress={handleOpenMaps}>
          <Ionicons name="navigate-circle" size={22} color={Colors.textPrimary} />
          <View style={styles.navTexts}>
            <Text style={styles.navTitle}>
              {headingToPickup ? 'Navegar al recojo' : 'Navegar a la entrega'}
            </Text>
            <Text style={styles.navHint} numberOfLines={1}>
              {headingToPickup ? order.pickupAddress : order.deliveryAddress}
            </Text>
          </View>
          <Ionicons name="open-outline" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
      )}

      <View style={styles.addressCard}>
        <View style={styles.addressRow}>
          <View style={[styles.dot, { backgroundColor: Colors.mapStore }]} />
          <View style={styles.addressContent}>
            <Text style={styles.addressLabel}>Recojo</Text>
            <Text style={styles.addressText}>{order.pickupAddress}</Text>
          </View>
        </View>
        <View style={styles.addressDivider} />
        <View style={styles.addressRow}>
          <View style={[styles.dot, { backgroundColor: Colors.mapDelivery }]} />
          <View style={styles.addressContent}>
            <Text style={styles.addressLabel}>Entrega</Text>
            <Text style={styles.addressText}>{order.deliveryAddress}</Text>
          </View>
        </View>
      </View>

      {/*
        Ciclo 23: lo que el cliente detalló al pedirlo. El teléfono del
        destinatario puede ser el de otra persona —quien recibe no siempre es
        quien pidió— y por eso va aparte del `ContactCard`, que llama al cliente.
      */}
      <View style={styles.deliveryDetailsCard}>
        <View style={styles.detailRow}>
          <Ionicons
            name={order.deliveryMode === 'AL_INMUEBLE' ? 'business-outline' : 'walk-outline'}
            size={18}
            color={Colors.textSecondary}
          />
          <View style={styles.detailTexts}>
            <Text style={styles.detailTitle}>{deliveryModeLabel(order.deliveryMode)}</Text>
            <Text style={styles.detailHint}>
              {DELIVERY_MODE_LABELS[(order.deliveryMode ?? 'A_LA_PUERTA') as DeliveryMode]?.hint ?? ''}
            </Text>
          </View>
        </View>

        {/* El último metro: a quién hay que buscar al llegar. Sin esto el
            repartidor tocaba una puerta sin saber por quién preguntar. */}
        {order.recipientType === 'OTHER' && (
          <View style={styles.detailRow}>
            <Ionicons name="person-circle-outline" size={18} color={Colors.primary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>
                Entregar a {order.recipientName ?? 'otra persona'}
              </Text>
              <Text style={styles.detailHint}>
                No es quien pidió el mandado: pregunta por esta persona
              </Text>
            </View>
          </View>
        )}

        {categoryLabel(order.itemCategory) && (
          <View style={styles.detailRow}>
            <Ionicons name="pricetag-outline" size={18} color={Colors.textSecondary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>{categoryLabel(order.itemCategory)}</Text>
              <Text style={styles.detailHint}>Qué estás llevando</Text>
            </View>
          </View>
        )}

        {order.driverNotes ? (
          <View style={styles.detailRow}>
            <Ionicons name="chatbubble-ellipses-outline" size={18} color={Colors.textSecondary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>Nota del cliente</Text>
              <Text style={styles.detailHint}>{order.driverNotes}</Text>
            </View>
          </View>
        ) : null}

        {/* Los números se ocultan al cerrar el mandado, igual que en
            `ContactCard`: terminado el trabajo, dejan de estar a mano. */}
        {showContactPhones && (order.senderPhone || order.recipientPhone) ? (
          <View style={styles.phoneRow}>
            {order.senderPhone ? (
              <TouchableOpacity accessibilityRole="button"
                style={styles.phoneButton}
                onPress={() => callPhone(order.senderPhone!)}
              >
                <Ionicons name="call-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.phoneText}>Quien entrega</Text>
              </TouchableOpacity>
            ) : null}
            {order.recipientPhone ? (
              <TouchableOpacity accessibilityRole="button"
                style={styles.phoneButton}
                onPress={() => callPhone(order.recipientPhone!)}
              >
                <Ionicons name="call-outline" size={16} color={Colors.textPrimary} />
                {/* Con nombre cuando lo hay: "Llamar a María" es más útil en la
                    puerta que un genérico "Quien recibe". */}
                <Text style={styles.phoneText} numberOfLines={1}>
                  {order.recipientName ? `Llamar a ${order.recipientName}` : 'Quien recibe'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {/*
        Qué tiene que hacer el repartidor con el dinero. Antes decía siempre "A
        cobrar al entregar", también en los pedidos que el cliente ya había
        pagado con tarjeta: el repartidor le pedía la plata otra vez.
      */}
      {/*
        Courier: lo que se pagó en la app es SOLO la comida. La tarifa del
        repartidor se cobra igual en la puerta; antes decía "No le cobres nada"
        y el repartidor entregaba sin cobrar su propio trabajo.
      */}
      {order.orderKind === 'MERCHANT' ? (
        <>
          {isPrepaid && (
            <View style={[styles.receiptCard, styles.receiptCardPaid]}>
              <View style={styles.receiptTextBlock}>
                <Text style={styles.receiptTitlePaid}>La comida ya está pagada</Text>
                <Text style={styles.receiptSubtitle}>No la cobres: solo tu tarifa</Text>
              </View>
              <Ionicons name="checkmark-circle" size={26} color={Colors.success} />
            </View>
          )}
          <View style={styles.receiptCard}>
            <Text style={styles.receiptTitle}>Tu tarifa, a cobrar al entregar</Text>
            <Text style={styles.receiptAmount}>{formatCurrency(order.deliveryFee)}</Text>
          </View>
        </>
      ) : isPrepaid ? (
        <View style={[styles.receiptCard, styles.receiptCardPaid]}>
          <View style={styles.receiptTextBlock}>
            <Text style={styles.receiptTitlePaid}>Ya pagado por la app</Text>
            <Text style={styles.receiptSubtitle}>No le cobres nada al entregar</Text>
          </View>
          <Ionicons name="checkmark-circle" size={26} color={Colors.success} />
        </View>
      ) : (
        <View style={styles.receiptCard}>
          <Text style={styles.receiptTitle}>A cobrar al entregar</Text>
          <Text style={styles.receiptAmount}>{formatCurrency(order.deliveryFee)}</Text>
          <View style={styles.paymentMethodRow}>
            <Ionicons
              name={PAYMENT_METHOD_ICONS[order.paymentMethod ?? 'EFECTIVO']}
              size={16}
              color={Colors.textSecondary}
            />
            <Text style={styles.paymentMethodText}>
              Pago: {PAYMENT_METHOD_LABELS[order.paymentMethod ?? 'EFECTIVO']}
            </Text>
          </View>
        </View>
      )}

      {/*
        Eligió tarjeta pero el pago no está confirmado. No es lo mismo que un
        pedido en efectivo: cobrarlo a mano sería cobrar por fuera de lo que el
        cliente aceptó, y entregarlo sin más puede terminar en encargo sin pagar.
      */}
      {isUnconfirmedCard && order.orderKind !== 'MERCHANT' && (
        <View style={styles.paymentWarning}>
          <Ionicons name="alert-circle" size={18} color={Colors.warning} />
          <Text style={styles.paymentWarningText}>
            Pago con tarjeta sin confirmar. Verifica antes de entregar.
          </Text>
        </View>
      )}

      {/*
        Código de entrega, obligatorio en toda entrega (ciclo 81). Se recuerda
        antes del botón para que el repartidor lo pida EN PERSONA — el sistema
        nunca lo manda por chat ni por push.
      */}
      {order.deliveryCodeRequired && !isComplete && (
        <View style={styles.codeRequiredBanner}>
          <Ionicons name="keypad-outline" size={20} color={Colors.warning} />
          <Text style={styles.codeRequiredText}>
            Para cerrar la entrega pide el código de entrega a quien recibe. El
            cliente lo genera en su app.
          </Text>
        </View>
      )}

      {/*
        Relevo pendiente (ciclo 38): este mandado trae el encargo en la moto de
        otro. Hasta que se lo entregue con código, avanzar de estado no tiene
        sentido —no tiene nada que llevar—, así que el botón de recoger se
        sustituye por el del traspaso.
      */}
      {esRelevoPendiente && (
        <View style={styles.relevoAviso}>
          <Ionicons name="swap-horizontal" size={20} color={Colors.warning} />
          <View style={styles.relevoAvisoTexto}>
            <Text style={styles.relevoAvisoTitulo}>Recoge el encargo del otro repartidor</Text>
            <Text style={styles.relevoAvisoBody}>
              {order.handoffAddress
                ? `Está en ${order.handoffAddress}. Cuando lo tengas, pídele su código.`
                : 'Ve al punto marcado en el mapa y pídele su código cuando te lo entregue.'}
            </Text>
          </View>
        </View>
      )}

      {esRelevoPendiente && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.actionButton}
          onPress={() => {
            setHandoffCodeError(null)
            setHandoffCodeVisible(true)
          }}
        >
          <Ionicons name="keypad-outline" size={24} color={Colors.textPrimary} />
          <Text style={styles.actionText}>Ya lo tengo — ingresar código</Text>
        </TouchableOpacity>
      )}

      {/* Courier: en el local no se marca "llegué"; el repartidor muestra su
          código, el local lo ingresa y el pedido pasa a recogido solo. */}
      {esRecojoEnLocal && <PickupCodeCard order={order} />}

      {currentAction && !isComplete && !esRelevoPendiente && !esRecojoEnLocal && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.actionButton}
          onPress={handleNext}
          disabled={isLoading}
        >
          <Ionicons name={currentAction.icon} size={24} color={Colors.textPrimary} />
          <Text style={styles.actionText}>
            {isLoading
              ? 'Actualizando...'
              : currentAction.status === 'DELIVERED' && order.deliveryCodeRequired
                ? 'Pedir código de confirmación'
                : currentAction.label}
          </Text>
        </TouchableOpacity>
      )}

      {/*
        Ciclo 19 fase 7: la foto del encargo, opcional y solo con el encargo ya
        recogido — antes de eso no hay nada que fotografiar. La versión vieja
        bloqueaba el flujo con `needsPhoto`; esta no frena nada.
      */}
      {(order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT') && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.pruebaButton}
          onPress={enviarPrueba}
          disabled={enviandoPrueba}
        >
          <Ionicons name="camera-outline" size={20} color={Colors.textPrimary} />
          <Text style={styles.pruebaText}>
            {enviandoPrueba ? 'Enviando foto...' : 'Enviar foto del encargo'}
          </Text>
          <Text style={styles.pruebaOpcional}>opcional</Text>
        </TouchableOpacity>
      )}

      {/*
        Soltar va acá abajo y en texto plano, nunca al lado del botón de
        avanzar: son la acción esperada y la excepcional, y confundirlas con un
        toque en falso le cuesta el mandado a alguien que iba bien.
      */}
      {!isComplete && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.releaseLink}
          onPress={() => {
            setReleaseError(null)
            setReleaseVisible(true)
          }}
          disabled={isLoading || releasing}
        >
          <Ionicons name="alert-circle-outline" size={18} color={Colors.textSecondary} />
          <Text style={styles.releaseLinkText}>No puedo terminar este mandado</Text>
        </TouchableOpacity>
      )}

      {isComplete && (
        <View style={styles.completedBanner}>
          <Ionicons name="checkmark-circle" size={28} color={Colors.success} />
          <Text style={styles.completedText}>Entrega completada</Text>
        </View>
      )}

      <NavAppSheet
        visible={eligiendoNavApp}
        onClose={() => setEligiendoNavApp(false)}
        onSelect={async (app, recordar) => {
          setEligiendoNavApp(false)
          if (recordar) await setPreferredNavApp(app)
          await navegarCon(app)
        }}
      />

      <ReleaseOrderSheet
        visible={releaseVisible}
        onClose={() => setReleaseVisible(false)}
        busy={releasing}
        error={releaseError}
        conEncargoEnMano={order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT'}
        onConfirm={handleRelease}
      />

      {/* Mismo modal que el código de entrega, pero entre dos repartidores: el
          que tiene el encargo dicta, el que llega teclea. */}
      <Modal
        visible={handoffCodeVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (verifyingHandoff) return
          setHandoffCodeVisible(false)
          setHandoffCodeInput('')
          setHandoffCodeError(null)
        }}
      >
        <KeyboardAvoidingView style={styles.codeModalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.codeModalCard}>
            <Text style={styles.codeModalTitle}>Código del repartidor</Text>
            <Text style={styles.codeModalHint}>
              Pídeselo EN PERSONA cuando te entregue el encargo. Con eso queda
              registrado que el paquete pasó a tus manos.
            </Text>
            <TextInput
              style={styles.codeInput}
              value={handoffCodeInput}
              onChangeText={(text) => {
                setHandoffCodeInput(text.replace(/[^0-9]/g, '').slice(0, 6))
                setHandoffCodeError(null)
              }}
              keyboardType="number-pad"
              placeholder="000000"
              placeholderTextColor={Colors.textDisabled}
              maxLength={6}
              autoFocus
              editable={!verifyingHandoff}
            />
            {handoffCodeError ? <Text style={styles.codeError}>{handoffCodeError}</Text> : null}
            <View style={styles.codeModalActions}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.codeModalCancel}
                onPress={() => {
                  setHandoffCodeVisible(false)
                  setHandoffCodeInput('')
                  setHandoffCodeError(null)
                }}
                disabled={verifyingHandoff}
              >
                <Text style={styles.codeModalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.codeModalConfirm}
                onPress={handleConfirmHandoff}
                disabled={verifyingHandoff}
              >
                <Text style={styles.codeModalConfirmText}>
                  {verifyingHandoff ? 'Verificando...' : 'Confirmar'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={codeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (verifyingCode) return
          setCodeModalVisible(false)
          setCodeInput('')
          setCodeError(null)
        }}
      >
        <KeyboardAvoidingView style={styles.codeModalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.codeModalCard}>
            <Text style={styles.codeModalTitle}>Código de confirmación</Text>
            <Text style={styles.codeModalHint}>
              Pídelo al cliente EN PERSONA y escríbelo. Sin ese código no se
              puede marcar la entrega como hecha.
            </Text>
            <TextInput
              style={styles.codeInput}
              value={codeInput}
              onChangeText={(text) => {
                setCodeInput(text.replace(/[^0-9]/g, '').slice(0, 6))
                setCodeError(null)
              }}
              keyboardType="number-pad"
              placeholder="000000"
              placeholderTextColor={Colors.textDisabled}
              maxLength={6}
              autoFocus
              editable={!verifyingCode}
            />
            {codeError ? <Text style={styles.codeError}>{codeError}</Text> : null}
            <View style={styles.codeModalActions}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.codeModalCancel}
                onPress={() => {
                  setCodeModalVisible(false)
                  setCodeInput('')
                  setCodeError(null)
                }}
                disabled={verifyingCode}
              >
                <Text style={styles.codeModalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[
                  styles.codeModalConfirm,
                  codeInput.length !== 6 && styles.codeModalConfirmDisabled,
                ]}
                onPress={handleConfirmCode}
                disabled={verifyingCode || codeInput.length !== 6}
              >
                <Text style={styles.codeModalConfirmText}>
                  {verifyingCode ? 'Validando...' : 'Confirmar código'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  subtitle: {
    ...typography.caption,
    marginTop: 4,
  },
  mapContainer: {
    height: 240,
    marginHorizontal: 16,
    marginTop: 8,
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
  gpsBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  gpsText: {
    ...typography.small,
  },
  addressCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 16,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  addressRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 4,
  },
  addressContent: {
    flex: 1,
    gap: 2,
  },
  addressLabel: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  addressText: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 14,
    color: Colors.textPrimary,
  },
  addressDivider: {
    width: 2,
    height: 20,
    backgroundColor: Colors.border,
    marginLeft: 4,
    marginVertical: 6,
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
    ...clayShadow,
  },
  navTexts: {
    flex: 1,
  },
  navTitle: {
    ...typography.bodyBold,
  },
  navHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  deliveryDetailsCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: 12,
    gap: 12,
    ...clayShadow,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  detailTexts: {
    flex: 1,
  },
  detailTitle: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  detailHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 12,
  },
  phoneButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingVertical: 10,
  },
  phoneText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  receiptCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...clayShadow,
  },
  receiptTitle: {
    ...typography.caption,
    flex: 1,
  },
  receiptAmount: {
    ...typography.bodyBold,
  },
  receiptCardPaid: {
    // Opaco, no `Colors.success + '18'`: la tarjeta lleva sombra (`clayShadow`)
    // y con un fondo translúcido la sombra se ve a través, como un rectángulo
    // gris dentro de la tarjeta. Ver `tint` en theme/colors.ts.
    backgroundColor: tint(Colors.success, 0x18 / 255),
  },
  receiptTextBlock: {
    flex: 1,
    gap: 2,
  },
  receiptTitlePaid: {
    ...typography.bodyBold,
    color: Colors.successText,
  },
  receiptSubtitle: {
    ...typography.caption,
  },
  paymentWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.warning + '1A',
  },
  paymentWarningText: {
    ...typography.caption,
    flex: 1,
    color: Colors.textPrimary,
  },
  paymentMethodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  paymentMethodText: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    marginHorizontal: 16,
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  actionText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  pruebaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
  },
  pruebaText: { ...typography.body, color: Colors.textPrimary, flex: 1 },
  pruebaOpcional: { ...typography.small, color: Colors.textDisabled },
  releaseLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    marginTop: 4,
  },
  releaseLinkText: {
    ...typography.small,
    color: Colors.textSecondary,
    textDecorationLine: 'underline',
  },
  relevoAviso: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.warningBg,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 12,
  },
  relevoAvisoTexto: {
    flex: 1,
  },
  relevoAvisoTitulo: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  relevoAvisoBody: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.successBg,
    ...clayShadow,
  },
  completedText: {
    ...typography.bodyBold,
    color: Colors.successText,
  },
  codeRequiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.warning + '1A',
  },
  codeRequiredText: {
    ...typography.caption,
    flex: 1,
    color: Colors.textPrimary,
  },
  codeModalBackdrop: {
    flex: 1,
    backgroundColor: Colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  codeModalCard: {
    alignSelf: 'stretch',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
    ...clayShadow,
  },
  codeModalTitle: {
    ...typography.title,
    textAlign: 'center',
  },
  codeModalHint: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  codeInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '800',
    fontFamily: typography.metric.fontFamily,
    color: Colors.textPrimary,
    letterSpacing: 8,
    backgroundColor: Colors.background,
  },
  codeError: {
    ...typography.caption,
    color: Colors.errorText,
    textAlign: 'center',
  },
  codeModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  codeModalCancel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  codeModalCancelText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  codeModalConfirm: {
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  codeModalConfirmDisabled: {
    opacity: 0.5,
  },
  codeModalConfirmText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
