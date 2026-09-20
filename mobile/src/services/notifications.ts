import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { apiService } from './index'
import { Colors } from '../theme/colors'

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
  type:
    | 'new_order'
    | 'status_change'
    | 'payment_received'
    | 'order_cancelled'
    | 'chat_message'
    | 'sync_complete'
    | 'delivery_code'
    | 'driver_review'
    | 'courier_ready'
    /** Ciclo 69: un repartidor ofertó por un pedido del cliente. */
    | 'new_bid'
  orderId?: string
  /** Ciclo 69. `MERCHANT` o `ERRAND`: el seguimiento de cada uno es otra pantalla. */
  orderKind?: string
  message: string
}

class NotificationService {
  private pushToken: string | null = null
  /** Si getExpoPushTokenAsync falla (FIS_AUTH_ERROR, projectId incorrecto),
   *  no reintenta antes de este plazo — evita inundar la consola. */
  private pushFailedUntil = 0
  /** Timestamp del último intento de registro. Evita que getTokenListener y
   *  AppState Listener disparen registers en ráfaga. */
  private lastRegisterAttempt = 0
  private static PUSH_RETRY_COOLDOWN_MS = 5 * 60 * 1000
  /** Mínimo entre intentos de registro (ráfagas de token rotations + AppState). */
  private static REGISTER_THROTTLE_MS = 30_000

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

    // Si la obtención del token falló recientemente (FIS_AUTH_ERROR, projectId
    // incorrecto), no reintenta — evita inundar la consola con el mismo error.
    if (Date.now() < this.pushFailedUntil) return null

    const granted = await this.requestPermission()
    if (!granted) return null

    try {
      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId ??
        Constants?.easConfig?.projectId

      if (!projectId) {
        console.warn('[Push] No projectId found in expo-constants')
        this.pushFailedUntil = Date.now() + NotificationService.PUSH_RETRY_COOLDOWN_MS
        return null
      }

      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId })
      this.pushToken = tokenData.data

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Mandaditos',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: Colors.primary,
        })
      }

      return this.pushToken
    } catch (e) {
      console.warn('[Push] Failed to get push token:', e)
      this.pushFailedUntil = Date.now() + NotificationService.PUSH_RETRY_COOLDOWN_MS
      return null
    }
  }

  async registerToken(token: string): Promise<void> {
    try {
      this.lastRegisterAttempt = Date.now()
      await apiService.post('/push/register', { token, platform: Platform.OS })
    } catch {
      // Si el servidor rechaza el token (formato inválido, FIS_AUTH_ERROR),
      // limpiar el cache y aplicar cooldown para no reintentar en loop.
      console.warn('[Push] Failed to register token')
      this.pushToken = null
      this.pushFailedUntil = Date.now() + NotificationService.PUSH_RETRY_COOLDOWN_MS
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
    // Throttle: no reintentar si el último intento fue hace menos de 30 s.
    // Evita ráfagas de getTokenListener + AppState Listener.
    if (Date.now() - this.lastRegisterAttempt < NotificationService.REGISTER_THROTTLE_MS) return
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
    // Ojo con lo que entrega este listener: es el token NATIVO del dispositivo
    // —FCM en Android, APNs en iOS—, no el de Expo. Mandarlo tal cual a
    // `/push/register` es lo que devolvía un 400 "token no es un ExpoPushToken
    // válido" en cada arranque, y de paso pisaba `this.pushToken` con un valor
    // que luego `unregisterCurrentToken` mandaba a dar de baja.
    //
    // Cuando el token nativo rota, lo que toca es volver a pedir el de Expo:
    // es el que el servidor guarda y con el que se envían las notificaciones.
    return Notifications.addPushTokenListener(async () => {
      // Si ya tenemos un token Expo válido, no limpiarlo: el token nativo rota
      // frecuentemente en Android dev pero el Expo token sigue válido hasta que
      // el servidor lo rechace. Esto corta la ráfaga de re-registros.
      if (this.pushToken) return
      await this.registerCurrentToken()
    })
  }
}

export const notificationService = new NotificationService()
