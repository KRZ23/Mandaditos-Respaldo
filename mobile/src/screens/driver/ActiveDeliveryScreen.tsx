import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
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
import { avisar } from '../../store/dialogoStore'
import { PickupCodeCard } from '../../components/PickupCodeCard'
import { orderService, mapsService } from '../../services'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { ContactCard } from '../../components/ContactCard'
import { OfflineBanner } from '../../components/OfflineBanner'
import { EmptyState } from '../../components/EmptyState'
import { ReleaseOrderSheet } from '../../components/ReleaseOrderSheet'
import { NavAppSheet } from '../../components/NavAppSheet'
import { usePickupProof } from '../../hooks/usePickupProof'
import { AppHeader } from '../../components/AppHeader'
import { SlideToConfirm } from '../../components/SlideToConfirm'
import { AvisoPlazoRepartidor } from '../../components/AvisoPlazo'
import { ChoqueDeManos } from '../../components/ChoqueDeManos'
import { SosBoton } from '../../components/Sos'
import { useRutaDelMandado, vaAlRecojo, type FaseEntrega } from '../../hooks/useRutaDelMandado'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { Colors, tint } from '../../theme/colors'
import { typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency, toE164Peru, toWhatsappNumber } from '../../utils'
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
import type { DeliveryStatus, PaymentMethod } from '../../types'
import type { DriverScreensParamList } from '../../types/navigation'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { deliveryStatusForOrder } from '../../config/deliveryProgress'


/**
 * Los cuatro pasos del mandado (2026-11-09).
 *
 * Cada paso se cierra deslizando, no tocando: un toque en falso con el
 * teléfono en el soporte de la moto marcaba "llegué" sin haber llegado. Cada
 * uno reporta el estado al que se PASA (ver `faseDeEntrega`).
 */
const PASOS: Record<
  Exclude<FaseEntrega, 'TERMINADO'>,
  { num: number; titulo: string; ayuda: string; accion: string; icono: keyof typeof Ionicons.glyphMap }
> = {
  AL_RECOJO: {
    num: 1,
    titulo: 'Ve al punto de recojo',
    ayuda: 'Cuando estés en la puerta, desliza para avisar que llegaste.',
    accion: 'Llegué al punto de recojo',
    icono: 'location',
  },
  EN_RECOJO: {
    num: 2,
    titulo: 'Recoge el encargo',
    ayuda: 'Ya puedes llamar o escribir a quien te lo entrega.',
    accion: 'Ya tengo el paquete',
    icono: 'cube',
  },
  A_LA_ENTREGA: {
    num: 3,
    titulo: 'Lleva el encargo a la entrega',
    ayuda: 'Al llegar a la puerta, desliza: el cliente recibe su código de entrega.',
    accion: 'Llegué a la entrega',
    icono: 'flag',
  },
  EN_ENTREGA: {
    num: 4,
    titulo: 'Pide el código de entrega',
    ayuda: 'El cliente ya lo tiene en su app. Escríbelo y termina el mandado.',
    accion: 'Terminar mandado',
    icono: 'checkmark-done',
  },
}

/**
 * Courier (2026-11-12): en el local no se desliza "Llegué". El repartidor
 * muestra su código, el local lo ingresa y eso ya es el recojo (ver
 * `49_courier_pickup_code.sql`). Los textos del mandado decían otra cosa.
 */
function pasoDe(fase: Exclude<FaseEntrega, 'TERMINADO'>, merchantName: string | null | undefined) {
  const paso = PASOS[fase]
  if (!merchantName) return paso
  if (fase === 'AL_RECOJO') {
    return {
      ...paso,
      titulo: `Ve a ${merchantName}`,
      ayuda: 'Al llegar, pide tu código de recojo y muéstraselo al local. Cuando lo ingrese, el pedido es tuyo.',
    }
  }
  if (fase === 'EN_RECOJO') {
    return {
      ...paso,
      titulo: 'Ya tienes el pedido',
      ayuda: `${merchantName} confirmó que te lo entregó. Desliza para salir hacia el cliente.`,
      accion: 'Voy a la entrega',
    }
  }
  return paso
}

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
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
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

  const salirPedidoLiberado = useCallback((reason?: string) => {
    useOrderStore.getState().setActiveOrder(null)
    notify.error(
      'Te quitamos el mandado',
      reason === 'DRIVER_INACTIVO'
        ? 'No llegaste al recojo a tiempo y volvió a la lista. Cuenta como abandono.'
        : 'Volvió a la lista de mandados.',
    )
    navigation.navigate('Home')
  }, [navigation])

  const { reportLocation, reportStatus } = useTrackingSocket({
    orderId: order?.id,
    enabled: gpsActive,
    // `order:released` llega por la sala del pedido. Escucharlo también con
    // el hook evita depender solo del evento dirigido al socket del usuario:
    // si el socket reconectó entre la asignación y el vencimiento, la sala se
    // vuelve a suscribir al abrir esta pantalla.
    onOrderReleased: useCallback((data) => {
      if (data.orderId === order?.id) salirPedidoLiberado(data.reason)
    }, [order?.id, salirPedidoLiberado]),
    // El cliente canceló y el servidor borró la orden: fuera de la entrega.
    onOrderDeleted: useCallback(() => {
      useOrderStore.getState().setActiveOrder(null)
      navigation.navigate('Home')
    }, [navigation]),
  })

  // El aviso local llega a cero antes de que el barrido o un socket recuperado
  // actualicen esta pantalla. Consulta la fuente de verdad cada 15 s desde ese
  // momento; así también sale si el evento se perdió mientras el teléfono no
  // tenía conexión.
  useEffect(() => {
    if (!order?.id || !order.releaseAt) return
    const timer = setInterval(() => {
      if (Date.parse(order.releaseAt!) > Date.now()) return
      orderService.getDriverActive().then((active) => {
        if (!active || active.id !== order.id) {
          salirPedidoLiberado('DRIVER_INACTIVO')
        } else if (active.releaseAt !== order.releaseAt) {
          useOrderStore.getState().setActiveOrder(active)
        }
      }).catch(() => {})
    }, 15_000)
    return () => clearInterval(timer)
  }, [order?.id, order?.releaseAt, salirPedidoLiberado])

  // El evento de cancelación lo puede recibir por dos salas, así que se
  // deduplica por pedido antes de mostrar el aviso del encargo en custodia.
  const orderIdActual = order?.id
  useEffect(() => {
    if (!orderIdActual) return
    const socket = getTrackingSocket()
    // 2026-11-09: el cliente canceló. Con el repartidor ya en el recojo o con
    // el encargo encima, se le dice que puede quedárselo o desecharlo
    // (cláusula 5). Llega por la room del pedido y por la suya: una vez basta.
    const avisados = new Set<string>()
    const alCancelar = (data: { orderId: string; reason: string }) => {
      if (data.orderId !== orderIdActual || avisados.has(data.orderId)) return
      avisados.add(data.orderId)
      if (data.reason === 'CLIENTE_DESISTIO_CON_ENCARGO') {
        void avisar(
          'El cliente canceló el mandado',
          'Ya estabas en el recojo o con el encargo. Tienes la potestad de quedarte con el encargo o desecharlo: no tienes que devolverlo.',
        )
      }
      // Sin encargo de por medio basta el aviso general de `useAppNotifications`.
    }
    socket.on('order:cancelled', alCancelar)
    // 2026-11-12: con el código validado, si no deslizó, el servidor cierra la
    // entrega solo a los 5 minutos. La pantalla lo celebra igual que al deslizar.
    const alCerrar = (data: { orderId: string; status: string }) => {
      if (data.orderId !== orderIdActual || data.status !== 'COMPLETED_CONFIRMED') return
      const actual = useOrderStore.getState().activeOrder
      if (!actual || actual.id !== orderIdActual || actual.status === 'COMPLETED_CONFIRMED') return
      useOrderStore.getState().setActiveOrder({ ...actual, status: 'COMPLETED_CONFIRMED' })
      setCelebrando(true)
    }
    socket.on('order:status', alCerrar)
    return () => {
      socket.off('order:cancelled', alCancelar)
      socket.off('order:status', alCerrar)
    }
  }, [orderIdActual, navigation])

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
  // 2026-11-09: choque de manos al terminar; después, al inicio.
  const [celebrando, setCelebrando] = useState(false)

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

  const [codeInput, setCodeInput] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [verifyingCode, setVerifyingCode] = useState(false)

  // Una sola meta a la vez: el recojo hasta tener el encargo, después la
  // entrega. Es el mismo mapa que ve el cliente en su seguimiento.
  const { fase, destino, mapProps: rutaProps } = useRutaDelMandado(order, currentLocation)
  const [avanzando, setAvanzando] = useState(false)

  const mapProps = {
    ...rutaProps,
    currentLocation,
    trail: route,
    // Atenuado: acá lo importante es el tramo que falta por recorrer.
    trailStyle: { color: Colors.textDisabled, width: 2, dashed: true },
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
      setCelebrando(true)
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === 'delivery_code_required') {
        notify.warning('Falta el código', 'Pídeselo al cliente y escríbelo arriba.')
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

  // La misma cuenta que el seguimiento del cliente: con `driverAtDropoff` el
  // paso es "Llegó", no "En camino".
  const deliveryStatus: DeliveryStatus = deliveryStatusForOrder(order) ?? 'ASSIGNED'

  // Un relevo cuyo encargo todavía no ha cambiado de manos: el mandado es suyo
  // pero el paquete no. `isHandoff` deja de venir en cuanto el traspaso se
  // confirma, porque el servidor limpia la custodia.
  const esRelevoPendiente = Boolean(order.isHandoff) && order.status === 'ASSIGNED'
  const isComplete = fase === 'TERMINADO'
  const esRecojoEnLocal = order.orderKind === 'MERCHANT' && order.status === 'ASSIGNED' && !esRelevoPendiente

  // Solo `paid` cuenta como prepagado, y lo escribe el webhook de la pasarela.
  // La condición es estricta a propósito: dar por pagado algo que no lo está
  // hace que el repartidor entregue gratis, que es peor que el doble cobro.
  const isPrepaid = order.paymentStatus === 'paid'
  const isUnconfirmedCard = order.paymentMethod === 'TARJETA' && !isPrepaid

  const alRecojo = vaAlRecojo(fase)
  const paso = isComplete
    ? null
    : pasoDe(fase as Exclude<FaseEntrega, 'TERMINADO'>, order.orderKind === 'MERCHANT' ? order.merchantName || 'el local' : null)
  // Los contactos del tramo de recojo están disponibles desde la asignación.
  const conContactos = !isComplete
  const codigoListo = !order.deliveryCodeRequired
  // De camino se navega; parado en el punto, no hace falta.
  const enMovimiento = fase === 'AL_RECOJO' || fase === 'A_LA_ENTREGA'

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
   * El destino es el de la etapa actual. Maps recibe además el mismo origen
   * que ve el repartidor en el mapa; Waze usa el GPS de su propia app.
   * Solo se omite el selector cuando eligió recordar expresamente.
   */
  const handleOpenMaps = async () => {
    if (!destino) return
    const preferida = await getPreferredNavApp()
    if (!preferida) {
      setEligiendoNavApp(true)
      return
    }
    await navegarCon(preferida)
  }

  const navegarCon = async (app: NavApp) => {
    if (!destino) return
    const opened = await openExternalNavigation(destino, app, currentLocation)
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

  const abrirWhatsApp = async (phone: string) => {
    try {
      await Linking.openURL(`https://wa.me/${toWhatsappNumber(phone)}`)
    } catch {
      notify.error('WhatsApp no disponible', 'Abre la conversación desde la app de WhatsApp')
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

  // El código ya no cierra la entrega solo: se valida, y terminar es un gesto
  // aparte (deslizar). Así un código bien escrito no entrega por su cuenta
  // algo que todavía está en la mano del repartidor.
  const handleConfirmCode = async () => {
    const clean = codeInput.trim()
    if (!/^\d{6}$/.test(clean)) {
      setCodeError('El código tiene 6 dígitos')
      return
    }
    if (!isConnected) {
      setCodeError('Necesitas conexión: el código se valida en línea.')
      return
    }
    setVerifyingCode(true)
    setCodeError(null)
    try {
      await orderService.verifyDeliveryCode(order.id, clean)
      setCodeInput('')
      const fresh = await orderService.getById(order.id)
      useOrderStore.getState().setActiveOrder(fresh)
      notify.success('Código correcto', 'Ya puedes terminar el mandado.')
    } catch (err) {
      setCodeError(
        (err as { message?: string })?.message ??
          'No se pudo validar el código. Revisa tu conexión.',
      )
    } finally {
      setVerifyingCode(false)
    }
  }

  /** Pasa al siguiente paso. Sin señal se encola, salvo terminar. */
  const avanzar = async (status: DeliveryStatus) => {
    if (!isConnected) {
      enqueue('STATUS_CHANGE', {
        orderId: order.id,
        status,
        timestamp: new Date().toISOString(),
      })
      notify.info('Sin señal', 'Lo enviamos apenas vuelva la conexión.')
      return
    }
    setAvanzando(true)
    try {
      await updateDeliveryStatus(order.id, status, currentLocation ?? undefined)
    } finally {
      setAvanzando(false)
    }
  }

  const alDeslizar = async () => {
    switch (fase) {
      case 'AL_RECOJO':
        return avanzar('ARRIVED_TO_PICKUP')
      case 'EN_RECOJO':
        return avanzar('IN_TRANSIT')
      case 'A_LA_ENTREGA':
        return avanzar('ARRIVED_TO_DROPOFF')
      case 'EN_ENTREGA':
        // Entregar exige el código validado en el servidor: encolado sin
        // señal, se descartaría al sincronizar y el repartidor creería que
        // ya entregó.
        if (!isConnected) {
          notify.warning('Necesitas conexión para terminar', 'Busca señal y vuelve a deslizar.')
          return
        }
        setAvanzando(true)
        try {
          await deliverOrder()
        } finally {
          setAvanzando(false)
        }
        return
    }
  }

  /** Alguien que no tiene la app: quien entrega o quien recibe. */
  const tarjetaPersona = (
    titulo: string,
    nombre: string | null | undefined,
    telefono: string | null | undefined,
    tono: 'recojo' | 'entrega',
  ) => (
    <View style={styles.persona}>
      <View style={[styles.personaIcono, tono === 'recojo' ? styles.iconoRecojo : styles.iconoEntrega]}>
        <Ionicons name="person" size={18} color={Colors.white} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.personaTitulo}>{titulo}</Text>
        <Text style={styles.personaNombre} numberOfLines={1}>
          {nombre || (telefono ? `+51 ${telefono}` : 'Sin datos')}
        </Text>
      </View>
      {telefono ? (
        <>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Llamar a ${nombre || titulo.toLowerCase()}`}
            style={[styles.personaBoton, styles.personaLlamar]}
            onPress={() => callPhone(telefono)}
          >
            <Ionicons name="call" size={18} color={Colors.white} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Escribir por WhatsApp a ${nombre || titulo.toLowerCase()}`}
            style={[styles.personaBoton, styles.personaWa]}
            onPress={() => abrirWhatsApp(telefono)}
          >
            <Ionicons name="logo-whatsapp" size={18} color={Colors.white} />
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  )

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
      keyboardShouldPersistTaps="handled"
    >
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

      {/* Cuánto le queda para llegar al recojo antes de que se lo quiten, y
          en rojo si no hay GPS, se acaba el tiempo o no se mueve. */}
      {fase === 'AL_RECOJO' && (
        <AvisoPlazoRepartidor
          arriveBy={order.arriveBy}
          releaseAt={order.releaseAt}
          posicion={currentLocation}
          recojo={
            order.pickupLat != null && order.pickupLng != null
              ? { latitude: order.pickupLat, longitude: order.pickupLng }
              : null
          }
          gpsActivo={gpsStatus === 'connected'}
          esComercio={order.orderKind === 'MERCHANT'}
        />
      )}

      <View style={styles.pasosContainer}>
        <DeliveryStepIndicator currentStatus={deliveryStatus} />
      </View>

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
            name="radio-outline"
            size={14}
            color={gpsStatus === 'connected' ? Colors.success : Colors.textDisabled}
          />
          <Text style={[styles.gpsText, { color: gpsStatus === 'connected' ? Colors.successText : Colors.textSecondary }]}>
            {gpsStatus === 'connected' ? 'GPS activo' : 'GPS inactivo'}
          </Text>
        </View>

        {/* 2026-11-09: emergencias, con los números de la ciudad donde está. */}
        {!isComplete && <SosBoton orderId={order.id} posicion={currentLocation} style={styles.sosMapa} />}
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

      <View style={styles.cuerpo}>
        {/* Qué toca ahora, con el punto al que hay que ir y lo que hace falta
            saber para ese tramo. Lo del otro tramo no se muestra todavía. */}
        {paso && (
          <View style={[styles.ahora, alRecojo ? styles.ahoraRecojo : styles.ahoraEntrega]}>
            <View style={styles.ahoraCabecera}>
              <View style={[styles.ahoraIcono, alRecojo ? styles.iconoRecojo : styles.iconoEntrega]}>
                <Ionicons name={alRecojo ? 'cube' : 'flag'} size={18} color={Colors.white} />
              </View>
              <View style={[styles.flex, styles.ahoraTitulos]}>
                <Text style={[styles.ahoraPaso, { color: alRecojo ? Colors.primaryText : Colors.successText }]}>
                  PASO {paso.num} DE 4 · {alRecojo ? 'RECOJO' : 'ENTREGA'}
                </Text>
                <Text style={styles.ahoraTitulo}>{paso.titulo}</Text>
              </View>
            </View>

            <View style={styles.ahoraUbicacion}>
              <Text style={styles.ahoraUbicacionLabel}>
                {alRecojo ? 'Dirección de recojo' : 'Dirección de entrega'}
              </Text>
              <Text style={styles.ahoraDireccion}>
                {order.isHandoff && alRecojo ? order.handoffAddress || order.pickupAddress : alRecojo ? order.pickupAddress : order.deliveryAddress}
              </Text>
            </View>
            <Text style={styles.ahoraAyuda}>{paso.ayuda}</Text>

            {/* Detalles del tramo */}
            {alRecojo && categoryLabel(order.itemCategory) ? (
              <View style={styles.detailRow}>
                <Ionicons name="pricetag-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.detailHint}>Llevas: {categoryLabel(order.itemCategory)}</Text>
              </View>
            ) : null}
            {!alRecojo ? (
              <View style={styles.detailRow}>
                <Ionicons
                  name={order.deliveryMode === 'AL_INMUEBLE' ? 'business-outline' : 'walk-outline'}
                  size={16}
                  color={Colors.textSecondary}
                />
                <Text style={styles.detailHint}>
                  {deliveryModeLabel(order.deliveryMode)} ·{' '}
                  {DELIVERY_MODE_LABELS[(order.deliveryMode ?? 'A_LA_PUERTA') as DeliveryMode]?.hint ?? ''}
                </Text>
              </View>
            ) : null}
            {order.driverNotes ? (
              <View style={styles.detailRow}>
                <Ionicons name="chatbubble-ellipses-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.detailHint}>Nota del cliente: {order.driverNotes}</Text>
              </View>
            ) : null}

            {enMovimiento && destino ? (
              <TouchableOpacity accessibilityRole="button" style={styles.navButton} onPress={handleOpenMaps}>
                <Ionicons name="navigate" size={18} color={Colors.white} />
                <Text style={styles.navTitle}>
                  {alRecojo ? 'Ir al recojo con Maps o Waze' : 'Ir a la entrega con Maps o Waze'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {/* Contactos del tramo. En el recojo, quien entrega el encargo; en la
            entrega, quien lo recibe si no es el cliente. El chat y la llamada
            de `ContactCard` son con el cliente, que pidió el mandado. */}
        {conContactos && alRecojo && order.senderPhone
          ? tarjetaPersona('Quien te entrega el encargo', null, order.senderPhone, 'recojo')
          : null}
        {conContactos && !alRecojo && order.recipientType === 'OTHER'
          ? tarjetaPersona('Quien recibe', order.recipientName, order.recipientPhone, 'entrega')
          : null}
        {conContactos && (
          <ContactCard
            orderId={order.id}
            status={order.status}
            hint={
              order.recipientType === 'OTHER'
                ? 'Pidió el mandado, pero no es quien lo recibe'
                : undefined
            }
          />
        )}

        {/* Paso 4: el código que el cliente dicta en persona. */}
        {fase === 'EN_ENTREGA' && (
          <View style={[styles.codigoCard, codigoListo && styles.codigoListo]}>
            {codigoListo ? (
              <View style={styles.detailRow}>
                <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
                <View style={styles.flex}>
                  <Text style={[styles.codigoTitulo, { color: Colors.successText }]}>Código validado</Text>
                  <Text style={styles.detailHint}>Desliza abajo para terminar el mandado. Si no lo haces, se cierra solo en 5 minutos.</Text>
                </View>
              </View>
            ) : (
              <>
                <View style={styles.detailRow}>
                  <Ionicons name="keypad" size={20} color={Colors.primary} />
                  <View style={styles.flex}>
                    <Text style={styles.codigoTitulo}>Código de entrega</Text>
                    <Text style={styles.detailHint}>
                      Pídeselo en persona a {order.recipientType === 'OTHER' && order.recipientName ? order.recipientName : 'quien recibe'}. Nunca llega por chat.
                    </Text>
                  </View>
                </View>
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
                  editable={!verifyingCode}
                  accessibilityLabel="Código de entrega de 6 dígitos"
                />
                {codeError ? <Text style={styles.codeError}>{codeError}</Text> : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.codigoBoton, (codeInput.length !== 6 || verifyingCode) && styles.codeModalConfirmDisabled]}
                  onPress={handleConfirmCode}
                  disabled={verifyingCode || codeInput.length !== 6}
                >
                  <Text style={styles.codeModalConfirmText}>
                    {verifyingCode ? 'Validando…' : 'Validar código'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/*
          Qué tiene que hacer con el dinero: va con la entrega, que es donde se
          cobra. Courier: lo pagado en la app es SOLO la comida; la tarifa del
          repartidor se cobra igual en la puerta.
        */}
        {!alRecojo && !isComplete && (
          order.orderKind === 'MERCHANT' ? (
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
              <View style={styles.receiptTextBlock}>
                <Text style={styles.receiptTitle}>A cobrar al entregar</Text>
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
              <Text style={styles.receiptAmount}>{formatCurrency(order.deliveryFee)}</Text>
            </View>
          )
        )}

        {isUnconfirmedCard && order.orderKind !== 'MERCHANT' && !alRecojo && (
          <View style={styles.paymentWarning}>
            <Ionicons name="alert-circle" size={18} color={Colors.warning} />
            <Text style={styles.paymentWarningText}>
              Pago con tarjeta sin confirmar. Verifica antes de entregar.
            </Text>
          </View>
        )}

        {/*
          Relevo pendiente (ciclo 38): este mandado trae el encargo en la moto de
          otro. Hasta que se lo entregue con código, avanzar no tiene sentido.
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
            <Ionicons name="keypad-outline" size={22} color={Colors.white} />
            <Text style={styles.actionText}>Ya lo tengo — ingresar código</Text>
          </TouchableOpacity>
        )}

        {/* Courier: en el local no se marca "llegué"; el repartidor muestra su
            código, el local lo ingresa y el pedido pasa a recogido solo. */}
        {esRecojoEnLocal && (
          <View style={styles.bloque}>
            <PickupCodeCard order={order} />
          </View>
        )}

        {paso && !esRelevoPendiente && !esRecojoEnLocal && (
          <View style={styles.riel}>
            <SlideToConfirm
              // Un riel por paso: al avanzar se monta otro, con la perilla al inicio.
              key={fase}
              label={paso.accion}
              icon={fase === 'EN_ENTREGA' ? 'checkmark' : 'chevron-forward'}
              color={alRecojo ? Colors.primary : Colors.success}
              busy={avanzando || isLoading}
              disabled={fase === 'EN_ENTREGA' && !codigoListo}
              disabledHint="Primero valida el código de entrega"
              onConfirm={alDeslizar}
            />
          </View>
        )}

        {/*
          Ciclo 19 fase 7: la foto del encargo, opcional y solo con el encargo
          delante — antes de eso no hay nada que fotografiar.
        */}
        {(fase === 'EN_RECOJO' || fase === 'A_LA_ENTREGA') && (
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
          Soltar va acá abajo y en texto plano, nunca al lado del riel: son la
          acción esperada y la excepcional.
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
      </View>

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

      {/* Mismo código que el de entrega, pero entre dos repartidores: el que
          tiene el encargo dicta, el que llega teclea. */}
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
        <KeyboardAvoidingView style={[styles.codeModalBackdrop, { paddingBottom: teclado }]}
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

      <ChoqueDeManos
        visible={celebrando}
        subtitulo={`Ganaste ${formatCurrency(order.deliveryFee)}. ¡Buen trabajo!`}
        onFin={() => {
          setCelebrando(false)
          useOrderStore.getState().setActiveOrder(null)
          navigation.navigate('Home')
        }}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sosMapa: { position: 'absolute', right: 10, bottom: 10 },
  cuerpo: {
    paddingBottom: spacing.sm,
  },
  bloque: {
    marginHorizontal: 16,
    marginTop: 12,
  },
  ahora: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 16,
  },
  ahoraRecojo: {
    backgroundColor: Colors.chipBg,
    borderColor: Colors.primaryBorder,
  },
  ahoraEntrega: {
    backgroundColor: tint(Colors.success, 0x14 / 255),
    borderColor: Colors.successBorder,
  },
  ahoraCabecera: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  ahoraTitulos: { gap: 6 },
  ahoraUbicacion: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 14,
    gap: 6,
  },
  ahoraUbicacionLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  ahoraIcono: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconoRecojo: { backgroundColor: Colors.primary },
  iconoEntrega: { backgroundColor: Colors.success },
  ahoraPaso: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    letterSpacing: 0.5,
  },
  ahoraTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 18,
    lineHeight: 25,
    color: Colors.textPrimary,
  },
  ahoraDireccion: {
    ...typography.body,
    fontSize: 16,
    lineHeight: 25,
    fontFamily: 'NunitoSans_600SemiBold',
    color: Colors.textPrimary,
  },
  ahoraAyuda: {
    ...typography.caption,
    lineHeight: 21,
    color: Colors.textSecondary,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  detailHint: {
    ...typography.caption,
    color: Colors.textSecondary,
    flex: 1,
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    marginTop: 4,
    borderRadius: radius.full,
    backgroundColor: Colors.textPrimary,
  },
  navTitle: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 15,
    color: Colors.white,
  },
  persona: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  personaIcono: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personaTitulo: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  personaNombre: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  personaBoton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personaLlamar: { backgroundColor: Colors.primary },
  personaWa: { backgroundColor: Colors.successText },
  codigoCard: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    ...clayShadow,
  },
  codigoListo: {
    borderColor: Colors.successBorder,
    backgroundColor: tint(Colors.success, 0x14 / 255),
  },
  codigoTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  codigoBoton: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
  },
  riel: {
    marginHorizontal: 16,
    marginTop: 16,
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
  paymentWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.warningBg,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    marginHorizontal: 16,
    marginTop: 16,
    minHeight: 54,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  pruebaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginHorizontal: 16,
    marginTop: 12,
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
    marginHorizontal: 16,
    marginTop: 12,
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
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  pasosContainer: { marginTop: spacing.md },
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
  actionText: {
    ...typography.bodyBold,
    color: Colors.white,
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
  completedText: {
    ...typography.bodyBold,
    color: Colors.successText,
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
