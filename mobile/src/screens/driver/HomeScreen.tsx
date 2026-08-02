import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore, selectAvailableOrders } from '../../store/orderStore'
import { useBidStore } from '../../store/bidStore'
import { OnlineToggle } from '../../components/OnlineToggle'
import { OrderCard } from '../../components/OrderCard'
import { BidSheet } from '../../components/BidSheet'
import { EmptyState } from '../../components/EmptyState'
import { OfflineBanner } from '../../components/OfflineBanner'
import { gpsService } from '../../services'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { useNetworkStatus } from '../../hooks/useNetworkStatus'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import type { Order, Coordinates } from '../../types'
import type {
  AvailableOrderEvent,
  BidAcceptedEvent,
  BidRejectedEvent,
  DriverOfflineEvent,
  OrderDeletedEvent,
  OrderFeeEvent,
  OrderTakenEvent,
} from '../../ws/types'
import type { DriverTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type HomeNavProp = BottomTabNavigationProp<DriverTabParamList, 'Home'>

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
  const insets = useSafeAreaInsets()
  const { user } = useAuthStore()
  // useShallow: selectAvailableOrders devuelve un array nuevo en cada llamada
  // (usa .filter()), y sin comparación shallow Zustand lo ve siempre distinto
  // y entra en un bucle de renders.
  const availableOrders = useOrderStore(useShallow(selectAvailableOrders))
  const isLoading = useOrderStore((s) => s.isLoading)
  const adoptWonOrder = useOrderStore((s) => s.adoptWonOrder)
  const fetchAvailableOrders = useOrderStore((s) => s.fetchAvailableOrders)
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
  const clearBid = useBidStore((s) => s.clear)
  const navigation = useNavigation<HomeNavProp>()
  const { isConnected } = useNetworkStatus()
  const { pendingCount } = useOfflineSync()

  const [isOnline, setIsOnline] = React.useState(false)
  const [isTogglingOnline, setIsTogglingOnline] = React.useState(false)

  useFocusEffect(
    React.useCallback(() => {
      fetchAvailableOrders()
      // Mis ofertas vivas no se guardan en disco —viven dos minutos—, así que la
      // única forma de saber qué tengo puesto es preguntárselo al servidor.
      refreshBids()
    }, [])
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
    // Me eligieron: el mandado pasa a ser mío. Se trae entero —el evento no lo
    // lleva— y recién ahí se navega a la entrega.
    const handleBidAccepted = (data: BidAcceptedEvent) => {
      clearBid(data.orderId)
      adoptWonOrder(data.orderId).then((ok) => {
        if (ok) navigation.navigate('ActiveDelivery')
      })
    }
    // Mi oferta se cayó: la tarjeta lo dice y vuelve a ofrecer ofertar. Sin
    // esto se quedaría con un cronómetro en cero esperando algo que no llega.
    const handleBidRejected = (data: BidRejectedEvent) => markBidLost(data.orderId, data.reason)
    // El servidor nos sacó de línea por dejar de reportar posición. El
    // interruptor tiene que bajar: si se queda arriba, el repartidor cree estar
    // disponible mientras no le llega ni un mandado y no hay forma de que
    // entienda por qué.
    const handleForcedOffline = (_data: DriverOfflineEvent) => {
      setIsOnline(false)
      Alert.alert(
        'Te desconectamos',
        'Dejamos de recibir tu ubicación, así que saliste de línea. Vuelve a activarte cuando tengas GPS.',
      )
    }

    socket.on('order:fee', handleFee)
    socket.on('order:new', handleNew)
    socket.on('order:taken', handleTaken)
    socket.on('order:deleted', handleDeleted)
    socket.on('bid:accepted', handleBidAccepted)
    socket.on('bid:rejected', handleBidRejected)
    socket.on('driver:offline', handleForcedOffline)
    return () => {
      socket.off('order:fee', handleFee)
      socket.off('order:new', handleNew)
      socket.off('order:taken', handleTaken)
      socket.off('order:deleted', handleDeleted)
      socket.off('bid:accepted', handleBidAccepted)
      socket.off('bid:rejected', handleBidRejected)
      socket.off('driver:offline', handleForcedOffline)
    }
  }, [
    applyRemoteFee,
    addAvailableOrder,
    removeAvailableOrder,
    adoptWonOrder,
    clearBid,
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
    } catch (err) {
      console.error('[GPS] online toggle error:', err)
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
  const [banner, setBanner] = React.useState<string | null>(null)

  const placeBid = React.useCallback(
    async (orderId: string, amount: number) => {
      const result = await useBidStore.getState().place(orderId, amount)
      if (result.ok) {
        setBidOrder(null)
        setBidError(null)
        return
      }
      // Con la hoja abierta el motivo va dentro; desde el botón Aceptar no hay
      // hoja, así que va como franja. En ningún caso un `Alert` del sistema.
      if (bidOrder) setBidError(result.message)
      else setBanner(result.message)
    },
    [bidOrder],
  )

  const handleAccept = (orderId: string) => {
    const order = availableOrders.find((o) => o.id === orderId)
    if (order) void placeBid(orderId, order.deliveryFee)
  }

  const renderOrder = ({ item }: { item: Order }) => (
    <OrderCard
      order={item}
      onAccept={handleAccept}
      onBid={(order) => {
        setBidError(null)
        setBidOrder(order)
      }}
      onWithdraw={(orderId) => void withdrawBid(orderId)}
      onDismissOutcome={clearOutcome}
      myBid={myBids[item.id] ?? null}
      bidOutcome={outcomes[item.id] ?? null}
      showAccept
    />
  )

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <View>
          <Text style={styles.greeting}>Hola, {user?.firstName}</Text>
          <Text style={styles.subtitle}>Pedidos cerca de ti</Text>
        </View>
        <TouchableOpacity
          style={styles.profileButton}
          onPress={() => navigation.navigate('Profile')}
        >
          <Ionicons name="person-circle-outline" size={32} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <OnlineToggle isOnline={isOnline} onToggle={handleToggleOnline} busy={isTogglingOnline} />

      <OfflineBanner isConnected={isConnected} pendingCount={pendingCount} />

      {/* Rechazo del servidor al ofertar desde el botón Aceptar, donde no hay
          hoja donde ponerlo. Franja propia, no `Alert` del sistema. */}
      {banner && (
        <TouchableOpacity style={styles.banner} onPress={() => setBanner(null)}>
          <Ionicons name="alert-circle" size={18} color={Colors.error} />
          <Text style={styles.bannerText}>{banner}</Text>
          <Ionicons name="close" size={16} color={Colors.textSecondary} />
        </TouchableOpacity>
      )}

      <FlatList
        data={availableOrders}
        keyExtractor={(item) => item.id}
        renderItem={renderOrder}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="bicycle-outline"
            title={isOnline ? 'Esperando pedidos...' : 'Actívate para recibir pedidos'}
            subtitle={isOnline ? 'Te notificaremos cuando haya uno cerca' : 'Usa el interruptor de arriba para ponerte disponible'}
          />
        }
      />

      <TouchableOpacity
        style={styles.earningsButton}
        onPress={() => navigation.navigate('Earnings')}
      >
        <Ionicons name="wallet-outline" size={20} color={Colors.textPrimary} />
        <Text style={styles.earningsText}>Mis Ganancias</Text>
        <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
      </TouchableOpacity>

      <BidSheet
        order={bidOrder}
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
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  greeting: {
    ...typography.title,
  },
  subtitle: {
    ...typography.caption,
    marginTop: 2,
  },
  profileButton: {
    padding: 4,
  },
  list: {
    padding: 16,
    paddingBottom: 100,
  },
  earningsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginBottom: 16,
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
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: Colors.error + '18',
  },
  bannerText: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
})
