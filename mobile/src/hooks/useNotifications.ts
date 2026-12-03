import { useEffect, useRef } from 'react'
import { AppState, AppStateStatus } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import * as Notifications from 'expo-notifications'
import { notificationService, type PushNotificationData } from '../services/notifications'
import { iniciarRecordatorioCarrito } from '../services/recordatorioCarrito'
import { useFuncionesStore } from '../store/funcionesStore'
import { useAuthStore } from '../store/authStore'
import { useOrderStore } from '../store/orderStore'
import { useBidStore } from '../store/bidStore'
import { getTrackingSocket } from '../ws/trackingSocket'
import type { BidAcceptedEvent, DeliveryAssignedEvent } from '../ws/types'
import type { RootStackParamList } from '../types/navigation'
import { enviarSaludoAutomatico } from '../services/saludoAutomatico'

export function useNotifications() {
  const appState = useRef(AppState.currentState)

  useEffect(() => {
    // `registerCurrentToken` y no `registerToken` a secas: al arrancar la app
    // todavía no hay sesión, y `/push/register` exige estar autenticado. Antes
    // esto disparaba un 401 y un "[Push] Failed to register token" en cada
    // arranque — ruido que parecía un fallo de las notificaciones sin serlo.
    //
    // Sin sesión no hace nada: ni pide el permiso ni saca token. Y está bien
    // que así sea, porque pedirle permiso de notificaciones a alguien que aún
    // no entró a la app es justo cuando más se deniega. Todo ocurre tras el
    // login, donde `authStore` lo vuelve a llamar.
    function setup() {
      notificationService.registerCurrentToken()
    }
    setup()

    const responseSub = notificationService.getResponseListener()
    const foregroundSub = notificationService.getForegroundListener()
    const tokenSub = notificationService.getTokenListener()

    const pararCarrito = iniciarRecordatorioCarrito()

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && nextState === 'active') {
        setup()
      }
      appState.current = nextState
    })

    return () => {
      responseSub.remove()
      foregroundSub.remove()
      tokenSub.remove()
      appStateSub.remove()
      pararCarrito()
    }
  }, [])
}

// Fix de navegación por rol (R2 del plan): antes 'Tracking'/'Earnings' se
// navegaban a ciegas y fallaban en silencio según el rol. Ahora cada destino
// escribe a la rama correcta del root stack, donde vive Chat.
export function useNotificationNavigator() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as PushNotificationData | undefined

      if (!data?.type) return
      const role = useAuthStore.getState().user?.role

      switch (data.type) {
        case 'new_order':
          navigation.navigate('Home' as never)
          break
        case 'status_change':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
          } else if (data.orderKind === 'MERCHANT' && data.orderId) {
            // Un pedido de comida se sigue en Courier, no en Mandados.
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: 'CourierTracking', params: { orderId: data.orderId } },
            })
          } else {
            navigation.navigate('ClientTabs', {
              screen: 'Tracking',
              params: data.orderId ? { orderId: data.orderId } : undefined,
            })
          }
          break
        case 'payment_received':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Earnings' } })
          }
          break
        case 'order_cancelled':
          // El mandado fue borrado del servidor. El repartidor vuelve a su
          // lista; el cliente a sus mandados, que ya no lo incluyen.
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Home' } })
          } else if (data.orderKind === 'MERCHANT') {
            // Plan 91: un pedido de comida se ve en "Mis pedidos" de Courier.
            navigation.navigate('CourierModule', { screen: 'Main', params: { screen: 'CourierOrders' } })
          } else {
            navigation.navigate('ClientTabs', { screen: 'Main', params: { screen: 'MyErrands' } })
          }
          break
        // Plan 93: se lo asignó el admin (o aceptó una sugerencia): a la entrega.
        case 'delivery_assigned':
          if (role === 'DRIVER' && data.orderId) {
            useOrderStore.getState().adoptWonOrder(data.orderId).then((ok) => {
              if (ok) navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
            })
          }
          break
        // Plan 93: sugerencia de traspaso. La hoja (`SugerenciaSheet`) pregunta
        // por ella sola al volver la app a primer plano; acá solo se va al inicio.
        case 'order_suggested':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Home' } })
          }
          break
        // Plan 93: un traspaso quedó sin repartidor. Al admin, a Mandados.
        case 'order_urgent':
          if (role === 'PLATFORM_ADMIN') {
            navigation.navigate('AdminTabs', { screen: 'Main', params: { screen: 'Mandados' } })
          }
          break
        // Ciclo 79: alguien reportó a otra persona desde el chat.
        case 'chat_report':
          if (role === 'PLATFORM_ADMIN') {
            navigation.navigate('AdminTabs', { screen: 'Main', params: { screen: 'Reportes' } })
          }
          break
        case 'chat_message':
          if (data.orderId) {
            navigation.navigate('Chat', { orderId: data.orderId })
          }
          break
        // Ciclo 35: el cliente generó el código de la entrega. El repartidor
        // va directo a la entrega a pedirlo en persona.
        case 'delivery_code':
          if (role === 'DRIVER' && data.orderId) {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
          }
          break
        case 'driver_review':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Profile' } })
          }
          break
        // Plan 92: la promo venció; lo útil es ver el precio nuevo y pagar.
        case 'promo_expired':
          if (role === 'DRIVER' || !data.orderId) break
          navigation.navigate('CourierModule', {
            screen: 'Main',
            params: { screen: 'CourierPayment', params: { orderId: data.orderId } },
          })
          break
        // Ciclo 69: hay una oferta esperando respuesta y vence en dos minutos.
        // Va directo a donde se elige, que según el pedido es una pantalla u
        // otra: el `orderKind` viene en la propia notificación.
        case 'new_bid':
          if (role === 'DRIVER' || !data.orderId) break
          if (data.orderKind === 'MERCHANT') {
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: 'CourierTracking', params: { orderId: data.orderId } },
            })
          } else {
            navigation.navigate('ClientTabs', {
              screen: 'Tracking',
              params: { orderId: data.orderId },
            })
          }
          break
        // Ciclo 81: cancelado sin pagar, cancelado por el local o reembolso. Lo
        // que el cliente quiere ver es su lista de pedidos de Courier.
        case 'merchant_order_unpaid':
        case 'merchant_order_failed':
        case 'refund':
          // Plan 100: al seguimiento, donde está el estado del reembolso.
          navigation.navigate('CourierModule', {
            screen: 'Main',
            params: data.orderId
              ? { screen: 'CourierTracking', params: { orderId: data.orderId } }
              : { screen: 'CourierOrders' },
          })
          break
        case 'merchant_chat_message':
          if (role === 'MERCHANT') navigation.navigate('MerchantDashboard')
          else if (data.orderId) navigation.navigate('ChatLocal', { orderId: data.orderId })
          break
        // ── Plan 99 (2026-11-15) ──
        // Recordatorios del cliente: al seguimiento del pedido.
        case 'review_reminder':
        case 'fee_raise_reminder':
        case 'merchant_delay':
          if (role === 'DRIVER' || !data.orderId) break
          if (data.orderKind === 'MERCHANT') {
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: 'CourierTracking', params: { orderId: data.orderId } },
            })
          } else {
            navigation.navigate('ClientTabs', { screen: 'Tracking', params: { orderId: data.orderId } })
          }
          break
        case 'courier_destination_reminder':
          if (data.orderId) {
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: 'CourierDelivery', params: { orderId: data.orderId } },
            })
          }
          break
        case 'payment_reminder':
          if (data.orderId) {
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: 'CourierPayment', params: { orderId: data.orderId } },
            })
          }
          break
        // Promocionales: a la ficha del local, con la promo elegida.
        case 'promo_new':
        case 'promo_today':
        case 'promo_last_use':
          if (role === 'DRIVER' || !data.merchantId) break
          // Con Courier apagado, una notificación vieja no lleva a un catálogo cerrado.
          if (!useFuncionesStore.getState().courierEnabled) break
          navigation.navigate('CourierModule', {
            screen: 'Main',
            params: { screen: 'Merchant', params: { id: data.merchantId, promotionId: data.promotionId } },
          })
          break
        // Carrito abandonado (notificación local del teléfono).
        case 'cart_reminder':
          if (!useFuncionesStore.getState().courierEnabled) break
          navigation.navigate('CourierModule', { screen: 'Main', params: { screen: 'Cart' } })
          break
        // Repartidor.
        case 'driver_offline':
        case 'bid_expired':
        case 'fee_changed':
          if (role === 'DRIVER') navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Home' } })
          break
        case 'earnings_summary':
          if (role === 'DRIVER') navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'Earnings' } })
          break
        case 'shift_ending':
        case 'shift_expired':
        case 'shift_started':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ShiftSubscription' } })
          }
          break
        // Comercio en la app: a su panel.
        case 'merchant_review':
        case 'merchant_order_delivered':
        case 'merchant_ready_unpicked':
        case 'merchant_payment_disconnected':
        case 'merchant_promo_sold_out':
        case 'merchant_promo_ending':
          if (role === 'MERCHANT') navigation.navigate('MerchantDashboard')
          break
        case 'courier_ready':
          // Al seguimiento del pedido, no a la lista: el aviso dice "busca un
          // repartidor" y es ahí donde están las ofertas para elegir.
          if (data.orderId) {
            navigation.navigate('CourierModule', {
              screen: 'Main',
              params: { screen: data.deliveryPending ? 'CourierDelivery' : 'CourierTracking', params: { orderId: data.orderId } },
            })
          }
          break
      }
    })

    return () => sub.remove()
  }, [navigation])

  // T4 (ciclo 35): te eligieron. Antes esto lo escuchaba solo la tab del
  // repartidor — si estaba en Chat, Seguimiento o con la app en segundo plano,
  // el pedido ganado no abría la entrega. Acá es global: esté donde esté,
  // adopta el mandado y navega a la entrega activa.
  useEffect(() => {
    const socket = getTrackingSocket()
    const handleBidAccepted = (data: BidAcceptedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      useBidStore.getState().clear(data.orderId)
      useOrderStore.getState().adoptWonOrder(data.orderId).then((ok) => {
        if (!ok) return
        void enviarSaludoAutomatico(data.orderId)
        navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
      })
    }
    // Plan 93: el admin se lo asignó, o aceptó una sugerencia. Mismo camino:
    // adoptar el pedido y abrir la entrega.
    const handleAssigned = (data: DeliveryAssignedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      useBidStore.getState().clear(data.orderId)
      useOrderStore.getState().adoptWonOrder(data.orderId).then((ok) => {
        if (!ok) return
        void enviarSaludoAutomatico(data.orderId)
        navigation.navigate('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
      })
    }
    socket.on('bid:accepted', handleBidAccepted)
    socket.on('delivery:assigned', handleAssigned)
    return () => {
      socket.off('bid:accepted', handleBidAccepted)
      socket.off('delivery:assigned', handleAssigned)
    }
  }, [navigation])
}
