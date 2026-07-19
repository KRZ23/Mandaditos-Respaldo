import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import { Platform } from 'react-native'
import { apiService } from './index'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export interface PushNotificationData {
  type: 'new_order' | 'status_change' | 'payment_received' | 'order_cancelled' | 'sync_complete'
  orderId?: string
  message: string
}

class NotificationService {
  private pushToken: string | null = null

  async requestPermission(): Promise<boolean> {
    if (!Device.isDevice) {
      console.warn('[Push] Must use physical device for push notifications')
      return false
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync()
    let finalStatus = existingStatus

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync()
      finalStatus = status
    }

    if (finalStatus !== 'granted') {
      console.warn('[Push] Permission not granted')
      return false
    }

    return true
  }

  async getPushToken(): Promise<string | null> {
    if (this.pushToken) return this.pushToken

    const granted = await this.requestPermission()
    if (!granted) return null

    try {
      const tokenData = await Notifications.getExpoPushTokenAsync()
      this.pushToken = tokenData.data

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'default',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#FF6B40',
        })
      }

      return this.pushToken
    } catch {
      console.warn('[Push] Failed to get push token')
      return null
    }
  }

  async registerToken(token: string): Promise<void> {
    try {
      await apiService.post('/push/register', { token, platform: Platform.OS })
    } catch {
      console.warn('[Push] Failed to register token')
    }
  }

  async sendLocalNotification(title: string, body: string, data?: PushNotificationData) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: (data ?? {}) as Record<string, unknown>,
        sound: 'default',
      },
      trigger: null,
    })
  }

  getResponseListener() {
    return Notifications.addNotificationResponseReceivedListener((response) => {
      return response.notification.request.content.data as PushNotificationData | undefined
    })
  }

  getForegroundListener() {
    return Notifications.addNotificationReceivedListener((notification) => {
      return notification.request.content.data as PushNotificationData | undefined
    })
  }
}

export const notificationService = new NotificationService()
