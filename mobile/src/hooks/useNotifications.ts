import { useEffect, useRef, useCallback } from 'react'
import { AppState, AppStateStatus } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import * as Notifications from 'expo-notifications'
import { notificationService, type PushNotificationData } from '../services/notifications'

export function useNotifications() {
  const navigation = useNavigation()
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

  const notifySyncComplete = useCallback(async () => {
    await notificationService.sendLocalNotification(
      'Sincronización completada',
      'Tus datos se han sincronizado correctamente',
      { type: 'sync_complete', message: 'Sincronización completada' },
    )
  }, [])

  return { notifySyncComplete }
}

export function useNotificationNavigator() {
  const navigation = useNavigation()

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as PushNotificationData | undefined

      if (!data?.type) return

      switch (data.type) {
        case 'new_order':
          navigation.navigate('Home' as never)
          break
        case 'status_change':
          if (data.orderId) {
            navigation.navigate('Tracking' as never)
          }
          break
        case 'payment_received':
          navigation.navigate('Earnings' as never)
          break
        case 'order_cancelled':
          navigation.navigate('Home' as never)
          break
      }
    })

    return () => sub.remove()
  }, [navigation])
}
