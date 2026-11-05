import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore, selectAvailableOrders } from '../../store/orderStore'
import { useBidStore } from '../../store/bidStore'
import { useShiftStore } from '../../store/shiftStore'
import { notify } from '../../store/feedbackStore'
import {
  iniciarUbicacionSegundoPlano,
  pedirPermisoNotificaciones,
  detenerUbicacionSegundoPlano,
} from '../../tasks/backgroundLocation'
import { notifyError } from '../../utils/errorMessage'
import { OnlineToggle } from '../../components/OnlineToggle'
import { OrderCard } from '../../components/OrderCard'
import { BidSheet } from '../../components/BidSheet'
import { EmptyState } from '../../components/EmptyState'
import { OrderListSkeleton } from '../../components/skeleton'
import { OfflineBanner } from '../../components/OfflineBanner'
import { CustodyCard } from '../../components/CustodyCard'
import { gpsService, orderService } from '../../services'
import { haversineMeters } from '../../services/maps'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { useNetworkStatus } from '../../hooks/useNetworkStatus'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { AppHeader, HeaderAvatarButton } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import type { Order, Coordinates, Custody } from '../../types'
import type {
  AvailableOrderEvent,
  BidRejectedEvent,
  DriverOfflineEvent,
  OrderDeletedEvent,
  OrderFeeEvent,
  OrderTakenEvent,
} from '../../ws/types'
import type { DriverScreensParamList } from '../../types/navigation'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type HomeNavProp = MaterialTopTabNavigationProp<DriverScreensParamList, 'Home'>

/** Cuánto hay que moverse para recalcular las distancias de la lista. */
const DISTANCE_REFRESH_M = 100

/** Mandado con lo que el repartidor necesita para decidir antes de ofertar. */
interface OrderWithDistance {
  order: Order
  /** Metros hasta el punto de recojo. `undefined` sin posición fiable. */
  toPickup?: number
  /** Metros del recorrido, recojo a entrega. */
  trip?: number
}

/** Coordenada del pedido, si la tiene. Los mandados viejos pueden no tenerla. */
function coordsOf(lat?: number | null, lng?: number | null): Coordinates | null {
  return lat != null && lng != null ? { latitude: Number(lat), longitude: Number(lng) } : null
}

/**
 * El pedido que anuncia el socket, con el shape que espera el store.
 *
 * Las direcciones son nullable en la base, así que llegan opcionales. La
 * tarjeta necesita un string: sin esto, un pedido viejo sin descripción rompía
 * el render en vez de mostrarse incompleto.
 */
function toOrder(event: AvailableOrderEvent): Order {
  return {
    ...event,
    status: event.status as Order['status'],
    itemDescription: event.itemDescription ?? '',
    pickupAddress: event.pickupAddress ?? '',
    deliveryAddress: event.deliveryAddress ?? '',
    // El evento no trae teléfonos a propósito: quien lo recibe todavía no
    // aceptó el mandado. Llegan con `GET /orders/:id` una vez asignado.
    deliveryMode: event.deliveryMode,
    itemCategory: event.itemCategory ?? null,
    driverNotes: event.driverNotes ?? null,
    // El nombre de quien recibe tampoco viene: llega con `GET /orders/:id` una
    // vez asignado, como los teléfonos.
    recipientType: event.recipientType,
  }
}

/**
 * Dónde está el repartidor ahora mismo, para registrarlo al ponerse en línea.
 *
 * Si el permiso no está dado o el GPS no engancha, esto lanza y el interruptor
 * revierte: mejor no entrar en línea que entrar con una posición inventada, que
 * es lo que hacía antes con el centro de Piura fijo.
 */
async function getCurrentCoords(): Promise<Coordinates> {
  const { status } = await Location.requestForegroundPermissionsAsync()
  if (status !== 'granted') throw new Error('Location permission denied')
  const position = await Location.getCurrentPositionAsync({})
  return { latitude: position.coords.latitude, longitude: position.coords.longitude }
}

export const HomeScreen = () => {
  // El botón de ganancias va al pie: con tres botones quedaba bajo la barra del sistema.
  const bottomSpace = useBottomSpace()
  const { user } = useAuthStore()
  // useShallow: selectAvailableOrders devuelve un array nuevo en cada llamada
  // (usa .filter()), y sin comparación shallow Zustand lo ve siempre distinto
  // y entra en un bucle de renders.
  const availableOrders = useOrderStore(useShallow(selectAvailableOrders))
  const isLoading = useOrderStore((s) => s.isLoading)
  const fetchAvailableOrders = useOrderStore((s) => s.fetchAvailableOrders)
  const [refreshing, setRefreshing] = React.useState(false)
  // Hasta que vuelve la primera lectura no se sabe si hay mandados: la lista
  // vacía de antes decía "Esperando pedidos..." mientras todavía cargaba.
  const [primeraCarga, setPrimeraCarga] = React.useState(true)

  const refrescar = React.useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchAvailableOrders()
    } finally {
      setRefreshing(false)
    }
  }, [fetchAvailableOrders])
  const applyRemoteFee = useOrderStore((s) => s.applyRemoteFee)
  const addAvailableOrder = useOrderStore((s) => s.addAvailableOrder)
  const removeAvailableOrder = useOrderStore((s) => s.removeAvailableOrder)
  const activeOrder = useOrderStore((s) => s.activeOrder)
  const myBids = useBidStore((s) => s.byOrderId)
  const outcomes = useBidStore((s) => s.outcomes)
  const isPlacingBid = useBidStore((s) => s.isPlacing)
  const refreshBids = useBidStore((s) => s.refresh)
  const withdrawBid = useBidStore((s) => s.withdraw)
  const markBidLost = useBidStore((s) => s.markLost)
  const clearOutcome = useBidStore((s) => s.clearOutcome)
  const navigation = useNavigation<HomeNavProp>()
  const { isConnected } = useNetworkStatus()
  const { pendingCount } = useOfflineSync()
  const { canGoOnline, fetchActive: fetchShiftActive } = useShiftStore()

  const [isOnline, setIsOnline] = React.useState(false)
  const [isTogglingOnline, setIsTogglingOnline] = React.useState(false)

  // ── Dónde estoy, para saber a qué distancia queda cada mandado ──
  //
  // Una lectura al abrir (sirve aunque el interruptor esté apagado: mirar la
  // lista antes de activarse es lo normal) y, mientras está en línea, la
  // posición fresca que ya reporta el GPS — sin pedirla dos veces.
  //
  // `isReal` importa: `useDeviceLocation` cae al centro de Piura si el permiso
  // falla, y calcular distancias desde un punto inventado es peor que no
  // mostrarlas. Con eso en false, las tarjetas salen sin distancia.
  const { location: deviceLocation, isReal: locationIsReal } = useDeviceLocation()
  const [liveCoords, setLiveCoords] = React.useState<Coordinates | null>(null)
  const myCoords = liveCoords ?? (locationIsReal ? deviceLocation : null)

  // Ciclo 38: un encargo que soltó pero que sigue en su moto. No es un mandado
  // suyo —ya lo tomó o lo tomará otro— así que no aparece en ninguna lista, y
  // sin esto la app no le recordaría en ningún sitio que tiene algo ajeno.
  const [custody, setCustody] = React.useState<Custody | null>(null)
  const refreshCustody = React.useCallback(() => {
    orderService
      .getCustody()
      .then((r) => setCustody(r.custody))
      .catch(() => {})
  }, [])

  useFocusEffect(
    React.useCallback(() => {
      fetchAvailableOrders().finally(() => setPrimeraCarga(false))
      // Mis ofertas vivas no se guardan en disco —viven dos minutos—, así que la
      // única forma de saber qué tengo puesto es preguntárselo al servidor.
      refreshBids()
      refreshCustody()
      // Ciclo 60: verificar si tengo turno activo
      fetchShiftActive()
    }, [refreshCustody, fetchShiftActive])
  )

  // La disponibilidad vive en el servidor, no acá: al abrir la app el
  // interruptor arrancaba siempre en "desconectado" aunque el repartidor
  // siguiera en línea, y tocarlo para "activarse" lo apagaba.
  React.useEffect(() => {
    gpsService
      .getMyStatus()
      .then((status) => setIsOnline(status.isOnline))
      .catch(() => {})
  }, [])

  React.useEffect(() => {
    const socket = getTrackingSocket()
    const handleFee = (data: OrderFeeEvent) => applyRemoteFee(data.orderId, data.deliveryFee)
    // Un mandado nuevo entra en la lista sin esperar al próximo `focus`.
    const handleNew = (data: AvailableOrderEvent) => addAvailableOrder(toOrder(data))
    // Y sale de ella en cuanto otro lo acepta o el cliente lo cancela, en vez
    // de quedarse ahí invitando a tocar Aceptar sobre algo que ya no está.
    const handleTaken = (data: OrderTakenEvent) => removeAvailableOrder(data.orderId)
    const handleDeleted = (data: OrderDeletedEvent) => removeAvailableOrder(data.orderId)
    // `bid:accepted` se maneja en `useNotifications` (ciclo 35): escuchar acá
    // dejaba la navegación a la entrega atada a esta pantalla — en otra tab o
    // con la app en segundo plano, el mandado ganado no abría. El gate global
    // adopta el pedido y navega a la entrega desde cualquier parte.
    // Mi oferta se cayó: la tarjeta lo dice y vuelve a ofrecer ofertar. Sin
    // esto se quedaría con un cronómetro en cero esperando algo que no llega.
    const handleBidRejected = (data: BidRejectedEvent) => markBidLost(data.orderId, data.reason)
    // El servidor nos sacó de línea por dejar de reportar posición. El
    // interruptor tiene que bajar: si se queda arriba, el repartidor cree estar
    // disponible mientras no le llega ni un mandado y no hay forma de que
    // entienda por qué.
    const handleForcedOffline = (_data: DriverOfflineEvent) => {
      setIsOnline(false)
      notify.warning(
        'Te desconectamos',
        'Dejamos de recibir tu ubicación. Vuelve a activarte cuando tengas GPS',
      )
    }

    socket.on('order:fee', handleFee)
    socket.on('order:new', handleNew)
    socket.on('order:taken', handleTaken)
    socket.on('order:deleted', handleDeleted)
    socket.on('bid:rejected', handleBidRejected)
    socket.on('driver:offline', handleForcedOffline)
    return () => {
      socket.off('order:fee', handleFee)
      socket.off('order:new', handleNew)
      socket.off('order:taken', handleTaken)
      socket.off('order:deleted', handleDeleted)
      socket.off('bid:rejected', handleBidRejected)
      socket.off('driver:offline', handleForcedOffline)
    }
  }, [
    applyRemoteFee,
    addAvailableOrder,
    removeAvailableOrder,
    markBidLost,
    navigation,
  ])

  // Mientras hay una entrega en curso, quien reporta el GPS es la pantalla de
  // entrega: dos `watchPositionAsync` a la vez solo gastan batería.
  const hasActiveDelivery =
    !!activeOrder &&
    activeOrder.status !== 'COMPLETED_CONFIRMED' &&
    activeOrder.status !== 'CANCELLED' &&
    activeOrder.status !== 'PENDING_ASSIGNMENT'

  const { reportLocation } = useTrackingSocket({ enabled: isOnline && !hasActiveDelivery })

  const handleAvailableLocation = React.useCallback(
    (coords: { latitude: number; longitude: number }) => {
      reportLocation(coords.latitude, coords.longitude)
      // Solo si se movió de verdad. El GPS reporta cada 7 s o cada 20 m, y
      // volver a renderizar la lista entera por cada tic no cambia ninguna
      // distancia de forma perceptible.
      setLiveCoords((prev) =>
        prev && haversineMeters(prev, coords) < DISTANCE_REFRESH_M ? prev : coords,
      )
    },
    [reportLocation],
  )

  // Estar disponible también reporta posición. Antes el GPS solo corría durante
  // una entrega, así que `driver_gps_track.updated_at` de un repartidor libre
  // nunca se refrescaba: quedaba fuera del filtro de frescura y "repartidores
  // cerca" respondía cero a los clientes que esperaban.
  useDriverGps({
    isActive: isOnline && !hasActiveDelivery,
    sendLocation: handleAvailableLocation,
  })

  const handleToggleOnline = async (online: boolean) => {
    setIsOnline(online)
    setIsTogglingOnline(true)
    try {
      // Con la posición real. Antes iba el centro de Piura fijo, así que todos
      // los repartidores se registraban en el mismo punto y la distancia que
      // calcula el servidor no significaba nada.
      const coords = await getCurrentCoords()
      await gpsService.setOnlineStatus(online, coords)

      // El rastreo en segundo plano sigue al interruptor. Sin él, salir de la
      // app —navegar con el mapa, apagar la pantalla— cortaba los reportes y a
      // los cinco minutos el barrido lo daba por desconectado.
      if (online) {
        // Antes que la ubicación: el aviso fijo del servicio necesita este
        // permiso para verse (ciclo 79). No frena el rastreo si lo niega.
        const avisoVisible = await pedirPermisoNotificaciones()
        if (!avisoVisible) {
          notify.info(
            'Activa las notificaciones',
            'Sin ellas no verás el aviso de que compartes tu ubicación ni los mandados nuevos.',
          )
        }
        const activo = await iniciarUbicacionSegundoPlano()
        if (!activo) {
          notify.warning(
            'Solo te ubicamos con la app abierta',
            'Sin permiso de ubicación en segundo plano vas a aparecer desconectado al salir de la app.',
          )
        }
      } else {
        await detenerUbicacionSegundoPlano()
      }
    } catch (err) {
      // Ciclo 39: el 403 de `pending_review` llegaba acá y se tragaba con un
      // `console.error`, así que el interruptor volvía solo a apagado y el
      // repartidor no tenía forma de saber por qué. El servidor manda el motivo
      // escrito; lo único que hacía falta era enseñarlo.
      notifyError(err, 'No se pudo cambiar tu disponibilidad')
      setIsOnline(!online) // revert on failure
    } finally {
      setIsTogglingOnline(false)
    }
  }

  // ── Ofertas (ciclo 27) ──
  //
  // Aceptar dejó de asignar: ahora manda una oferta por la tarifa publicada, y
  // quien decide es el cliente. Por eso la tarjeta no navega a la entrega — se
  // queda esperando con su cronómetro hasta que llegue `bid:accepted`.
  const [bidOrder, setBidOrder] = React.useState<Order | null>(null)
  const [bidError, setBidError] = React.useState<string | null>(null)

  const placeBid = React.useCallback(
    async (orderId: string, amount: number) => {
      const result = await useBidStore.getState().place(orderId, amount)
      if (result.ok) {
        setBidOrder(null)
        setBidError(null)
        return
      }
      // Con la hoja abierta el motivo va dentro, que es donde está mirando. Sin
      // hoja —el botón Aceptar— va por el canal común del ciclo 29.
      if (bidOrder) setBidError(result.message)
      else notify.error(result.message)
    },
    [bidOrder],
  )

  const handleAccept = (orderId: string) => {
    const order = availableOrders.find((o) => o.id === orderId)
    if (order) void placeBid(orderId, order.deliveryFee)
  }

  /**
   * Los mandados con sus distancias, del más cercano al más lejano.
   *
   * Hasta acá el repartidor ofertaba a ciegas sobre lo único que determina su
   * costo real: cuánto tiene que moverse. La tarjeta ya tenía el sitio para el
   * dato —`OrderCard` acepta `distance` desde siempre— pero nadie se lo pasaba.
   *
   * Se calcula en el dispositivo: el pedido trae sus coordenadas y la posición
   * propia ya la tenemos, así que no hace falta pedirle nada al servidor.
   */
  const ordersWithDistance = React.useMemo<OrderWithDistance[]>(() => {
    const items = availableOrders.map((order) => {
      const pickup = coordsOf(order.pickupLat, order.pickupLng)
      const delivery = coordsOf(order.deliveryLat, order.deliveryLng)
      return {
        order,
        toPickup: myCoords && pickup ? haversineMeters(myCoords, pickup) : undefined,
        trip: pickup && delivery ? haversineMeters(pickup, delivery) : undefined,
      }
    })

    // Manda lo que paga. La distancia queda de desempate: entre dos mandados de
    // la misma tarifa, primero el que está más cerca.
    //
    // No es el orden con el que más gana el repartidor —S/20 a 40 km rinde peor
    // que S/8 a la vuelta de la esquina—, y por eso la distancia se ve en cada
    // tarjeta: el orden propone, pero la decisión se toma con los dos números
    // delante.
    return items.sort(
      (a, b) =>
        b.order.deliveryFee - a.order.deliveryFee ||
        (a.toPickup ?? Infinity) - (b.toPickup ?? Infinity),
    )
  }, [availableOrders, myCoords])

  // Las distancias del mandado que se está ofertando: la hoja las necesita para
  // que el precio no se decida a ciegas.
  const bidDistances = React.useMemo(
    () => ordersWithDistance.find((i) => i.order.id === bidOrder?.id),
    [ordersWithDistance, bidOrder],
  )

  const renderOrder = ({ item }: { item: OrderWithDistance }) => (
    <OrderCard
      order={item.order}
      distance={item.toPickup}
      tripDistance={item.trip}
      onAccept={handleAccept}
      onBid={(order) => {
        setBidError(null)
        setBidOrder(order)
      }}
      onWithdraw={(orderId) => void withdrawBid(orderId)}
      onDismissOutcome={clearOutcome}
      myBid={myBids[item.order.id] ?? null}
      bidOutcome={outcomes[item.order.id] ?? null}
      showAccept
    />
  )

  return (
    <View style={styles.container}>
      <AppHeader
        title={`Hola, ${user?.firstName ?? ''}`}
        subtitle="Mandados, mejor pagados primero"
        actions={
          <HeaderAvatarButton onPress={() => navigation.navigate('Profile')} />
        }
      />

      <OnlineToggle
        isOnline={isOnline}
        onToggle={handleToggleOnline}
        busy={isTogglingOnline}
        shiftRequired={!canGoOnline}
        onPressShiftRequired={() => navigation.navigate('ShiftSubscription')}
      />

      <OfflineBanner isConnected={isConnected} pendingCount={pendingCount} />

      <FlatList
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
        }
        data={ordersWithDistance}
        keyExtractor={(item) => item.order.id}
        renderItem={renderOrder}
        contentContainerStyle={styles.list}
        // Va arriba de la lista y no como banner flotante: es lo primero que
        // tiene que ver al abrir la app, por encima de cualquier mandado nuevo
        // que le tiente mientras carga con algo que no es suyo.
        ListHeaderComponent={
          custody ? (
            <View style={styles.custodyWrapper}>
              <CustodyCard
                custody={custody}
                currentLocation={myCoords}
                onRefresh={refreshCustody}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          primeraCarga ? (
            <OrderListSkeleton label="Buscando mandados" />
          ) : (
            <EmptyState
              icon="bicycle-outline"
              title={isOnline ? 'Esperando pedidos...' : 'Actívate para recibir pedidos'}
              subtitle={isOnline ? 'Te notificaremos cuando haya uno cerca' : 'Usa el interruptor de arriba para ponerte disponible'}
            />
          )
        }
      />

      <TouchableOpacity accessibilityRole="button"
        style={[styles.earningsButton, { marginBottom: bottomSpace.footer }]}
        onPress={() => navigation.navigate('Earnings')}
      >
        <Ionicons name="wallet-outline" size={20} color={Colors.textPrimary} />
        <Text style={styles.earningsText}>Mis Ganancias</Text>
        <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
      </TouchableOpacity>

      <BidSheet
        order={bidOrder}
        toPickup={bidDistances?.toPickup}
        trip={bidDistances?.trip}
        onClose={() => {
          setBidOrder(null)
          setBidError(null)
        }}
        onSubmit={(amount) => {
          if (bidOrder) void placeBid(bidOrder.id, amount)
        }}
        busy={isPlacingBid}
        error={bidError}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  custodyWrapper: {
    marginBottom: 16,
  },
  list: {
    padding: 16,
    paddingBottom: 24,
  },
  earningsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    gap: 10,
    ...clayShadow,
  },
  earningsText: {
    flex: 1,
    ...typography.bodyBold,
  },
})
