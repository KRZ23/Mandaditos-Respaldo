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

/**
 * Sonido propio de la marca (ciclo 75).
 *
 * Va en `.wav` y no en `.mp3` por dos motivos: iOS no reproduce mp3 en
 * `UNNotificationSound` —lo ignora en silencio y suena el de sistema— y los
 * docs de Expo 56 recomiendan wav. El nombre es minúsculas con guión bajo
 * porque el plugin lo copia a `res/raw` de Android, donde un nombre con
 * mayúsculas rompe la compilación.
 *
 * El archivo lo empaqueta el plugin `expo-notifications` desde `app.json`; acá
 * solo se lo nombra. Tiene que decir lo mismo que `PUSH_DEFAULTS.sound` del
 * backend.
 */
export const SONIDO_NOTIFICACION = 'notificacion_mandaditos.wav'

/**
 * Canal nuevo, y no el `default` de antes, porque Android **no deja cambiarle
 * el sonido a un canal ya creado**: "after a channel has been created, you can
 * modify only its name and description". Un canal que nació sin sonido propio
 * se queda sin él para siempre en ese dispositivo, y borrarlo y recrearlo con
 * el mismo id le devuelve la configuración vieja. La única salida es un id
 * distinto.
 *
 * Tiene que decir lo mismo que `PUSH_CHANNEL_ID` del backend y que
 * `defaultChannel` en `app.json`: un push con un `channelId` que no existe en
 * el dispositivo **no se muestra**, no es que suene distinto.
 */
export const CANAL_PUSH = 'mandaditos'

/**
 * Canales por categoría (2026-11-15, plan 99). Cada uno se puede silenciar desde
 * los ajustes del sistema sin perder los avisos de pedidos. Los ids tienen que
 * decir lo mismo que `CANAL_DE` del backend; el servidor solo los usa si el
 * teléfono los reporta al registrarse.
 */
export const CANALES_EXTRA = [
  { id: 'mandaditos-chat', name: 'Mensajes del chat', importance: 'HIGH', sonido: true },
  { id: 'mandaditos-recordatorios', name: 'Recordatorios', importance: 'DEFAULT', sonido: true },
  { id: 'mandaditos-promociones', name: 'Promociones y ofertas', importance: 'LOW', sonido: false },
] as const

/** Los que este teléfono ya creó; se mandan al registrar el token. */
let canalesCreados: string[] = []

/** El canal viejo, sin sonido de marca. Se borra al crear el nuevo. */
const CANAL_ANTERIOR = 'default'

export interface PushNotificationData {
  deliveryPending?: boolean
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
    /** Ciclo 79: reporte nuevo desde el chat (solo admins). */
    | 'chat_report'
    /** Plan 92: la promo con cupo de un pedido de Courier venció sin pagar. */
    | 'promo_expired'
    /** Ciclo 81: un pedido de comercio se canceló por no pagarse, o se devolvió el dinero. */
    | 'merchant_order_unpaid'
    | 'merchant_order_failed'
    | 'refund'
    | 'merchant_chat_message'
    /** Plan 93: el admin le asignó un mandado al repartidor, o aceptó una sugerencia. */
    | 'delivery_assigned'
    /** Plan 93: un traspaso volvió a la bolsa como urgente (solo admins). */
    | 'order_urgent'
    /** Plan 93: le sugerimos al repartidor un traspaso cercano. */
    | 'order_suggested'
    /** Plan 99 (2026-11-15): recordatorios y avisos nuevos. */
    | 'review_reminder'
    | 'courier_destination_reminder'
    | 'fee_raise_reminder'
    | 'payment_reminder'
    | 'merchant_delay'
    | 'earnings_summary'
    | 'shift_ending'
    | 'shift_expired'
    | 'shift_started'
    | 'driver_offline'
    | 'bid_expired'
    | 'fee_changed'
    | 'promo_new'
    | 'promo_today'
    | 'promo_last_use'
    | 'cart_reminder'
    | 'merchant_review'
    | 'merchant_order_delivered'
    | 'merchant_ready_unpicked'
    | 'merchant_payment_disconnected'
    | 'merchant_promo_sold_out'
    | 'merchant_promo_ending'
  orderId?: string
  merchantId?: string
  promotionId?: string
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

  /**
   * Crea el canal de Android con el sonido de la marca. Idempotente: llamarlo
   * de nuevo con el mismo id solo actualiza nombre y descripción, que es lo
   * único que Android deja cambiar.
   */
  private async asegurarCanal(): Promise<void> {
    if (Platform.OS !== 'android') return
    try {
      await Notifications.setNotificationChannelAsync(CANAL_PUSH, {
        name: 'Mandaditos',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: Colors.primary,
        sound: SONIDO_NOTIFICACION,
      })
      // Si no se borra, el usuario ve dos entradas en los ajustes de
      // notificaciones del sistema y una de ellas ya no recibe nada.
      await Notifications.deleteNotificationChannelAsync(CANAL_ANTERIOR)
      const creados: string[] = [CANAL_PUSH]
      for (const c of CANALES_EXTRA) {
        await Notifications.setNotificationChannelAsync(c.id, {
          name: c.name,
          importance: Notifications.AndroidImportance[c.importance],
          lightColor: Colors.primary,
          sound: c.sonido ? SONIDO_NOTIFICACION : null,
        })
        creados.push(c.id)
      }
      canalesCreados = creados
    } catch (e) {
      console.warn('[Push] No se pudo crear el canal de notificaciones:', e)
    }
  }

  async getPushToken(): Promise<string | null> {
    if (this.pushToken) return this.pushToken

    // Si la obtención del token falló recientemente (FIS_AUTH_ERROR, projectId
    // incorrecto), no reintenta — evita inundar la consola con el mismo error.
    if (Date.now() < this.pushFailedUntil) return null

    const granted = await this.requestPermission()
    if (!granted) return null

    // Antes de pedir el token, no después: si `getExpoPushTokenAsync` falla
    // —FIS_AUTH_ERROR, projectId mal— el canal igual tiene que existir. Un push
    // dirigido a un canal que no existe en el dispositivo no se muestra, así
    // que atarlo al token convertía un fallo de registro en silencio total.
    await this.asegurarCanal()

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
      // Los canales que existen en el teléfono: el servidor solo usa esos.
      await apiService.post('/push/register', { token, platform: Platform.OS, channels: canalesCreados })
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
        sound: SONIDO_NOTIFICACION,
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
