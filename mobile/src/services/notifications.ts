import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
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
  type: 'new_order' | 'status_change' | 'payment_received' | 'order_cancelled' | 'chat_message' | 'sync_complete' | 'delivery_code' | 'driver_review'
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
      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId ??
        Constants?.easConfig?.projectId

      if (!projectId) {
        console.warn('[Push] No projectId found in expo-constants')
        return null
      }

      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId })
      this.pushToken = tokenData.data

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Mandaditos',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#FF6B40',
        })
      }

      return this.pushToken
    } catch (e) {
      console.warn('[Push] Failed to get push token:', e)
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

  async unregisterToken(token: string): Promise<void> {
    try {
      await apiService.post('/push/unregister', { token })
    } catch {
      console.warn('[Push] Failed to unregister token')
    }
  }

  async unregisterCurrentToken(): Promise<void> {
    if (!this.pushToken) return
    await this.unregisterToken(this.pushToken)
    this.pushToken = null
  }

  /**
   * T1 (ciclo 35): registrar el token del dispositivo actual en el servidor.
   *
   * `useNotifications` lo llama al montar la app, pero si arranca sin sesión
   * el register falla por 401. Este método se rellama desde `authStore` tras
   * login/register/restore, que es cuando el token de auth ya existe.
   */
  async registerCurrentToken(): Promise<void> {
    if (!apiService.getToken?.()) return
    const token = await this.getPushToken()
    if (token) await this.registerToken(token)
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

  getTokenListener() {
    return Notifications.addPushTokenListener(async (token) => {
      this.pushToken = token.data
      await this.registerToken(token.data)
    })
  }
}

export const notificationService = new NotificationService()
