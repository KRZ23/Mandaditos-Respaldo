import { useEffect, useRef } from 'react'
import { AppState, AppStateStatus } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import * as Notifications from 'expo-notifications'
import { notificationService, type PushNotificationData } from '../services/notifications'
import { useAuthStore } from '../store/authStore'
import type { RootStackParamList } from '../types/navigation'

export function useNotifications() {
  const appState = useRef(AppState.currentState)

  useEffect(() => {
    async function setup() {
      const token = await notificationService.getPushToken()
      if (token) {
        await notificationService.registerToken(token)
      }
    }
    setup()

    const responseSub = notificationService.getResponseListener()
    const foregroundSub = notificationService.getForegroundListener()
    const tokenSub = notificationService.getTokenListener()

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
            navigation.navigate('DriverTabs', { screen: 'ActiveDelivery' })
          } else {
            navigation.navigate('ClientTabs', {
              screen: 'Tracking',
              params: data.orderId ? { orderId: data.orderId } : undefined,
            })
          }
          break
        case 'payment_received':
          if (role === 'DRIVER') {
            navigation.navigate('DriverTabs', { screen: 'Earnings' })
          }
          break
        case 'order_cancelled':
          navigation.navigate('Home' as never)
          break
        case 'chat_message':
          if (data.orderId) {
            navigation.navigate('Chat', { orderId: data.orderId })
          }
          break
      }
    })

    return () => sub.remove()
  }, [navigation])
}
