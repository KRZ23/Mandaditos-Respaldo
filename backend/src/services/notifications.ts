import { query } from '../db'

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

interface ExpoPushMessage {
  to: string
  title: string
  body: string
  data?: Record<string, unknown>
  sound?: string | null
  badge?: number
  channelId?: string
  /**
   * Prioridad de entrega. Sin esto, Android agrupa y retrasa el mensaje cuando
   * el teléfono está en Doze —pantalla apagada, quieto un rato—, que es
   * justamente cuando una notificación de mandado tiene que sonar. Con `high`,
   * FCM despierta el dispositivo y la entrega es inmediata.
   */
  priority?: 'default' | 'normal' | 'high'
  /** iOS: sin esto la notificación no interrumpe si el usuario tiene Focus. */
  interruptionLevel?: 'active' | 'critical' | 'passive' | 'time-sensitive'
  /** Cuánto vale la pena reintentar. Un mandado viejo no sirve de nada. */
  ttl?: number
}

/**
 * Todo lo que mandamos es accionable y perecedero: un mandado disponible, una
 * oferta que vence en dos minutos, un código que hay que dictar. Nada de esto
 * es informativo, así que todo va con prioridad alta.
 */
/**
 * Sonido propio de la marca (ciclo 75).
 *
 * El archivo lo empaqueta la app —plugin `expo-notifications` en `app.json`— y
 * acá solo se lo nombra, con extensión, como pide la API de push de Expo. Tiene
 * que decir exactamente lo mismo que `SONIDO_NOTIFICACION` en
 * `mobile/src/services/notifications.ts`; un nombre que no existe en el bundle
 * se ignora en silencio y suena el de sistema.
 */
const SONIDO = process.env.PUSH_SOUND ?? 'notificacion_mandaditos.wav'

/**
 * Canal de Android. Antes era `default`, y cambió porque Android no deja
 * ponerle sonido a un canal ya creado.
 *
 * **Cuidado con el orden de despliegue:** un push con un `channelId` que el
 * dispositivo no tiene **no se muestra en absoluto**. Primero sale la build de
 * la app que crea el canal, después este backend. La variable existe para poder
 * volver a `default` sin recompilar si hace falta.
 */
const CANAL = process.env.PUSH_CHANNEL_ID ?? 'mandaditos'

const PUSH_DEFAULTS = {
  sound: SONIDO,
  channelId: CANAL,
  priority: 'high' as const,
  interruptionLevel: 'time-sensitive' as const,
  ttl: 60 * 30,
}

/**
 * Send push notifications via Expo Push Service (HTTP API).
 * Handles batching (max 100 per request) and error responses.
 */
export async function sendPushNotifications(messages: ExpoPushMessage[]): Promise<void> {
  if (messages.length === 0) return

  // Expo allows max 100 messages per request
  const BATCH_SIZE = 100
  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const batch = messages.slice(i, i + BATCH_SIZE)
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(batch),
      })

      if (!res.ok) {
        console.error('[Push] Expo API error:', res.status, await res.text())
        continue
      }

      // La respuesta se leía y se tiraba. Expo devuelve un ticket por mensaje,
      // y ahí está la única señal de que algo no llegó: un token de un teléfono
      // desinstalado, credenciales de FCM mal configuradas, un mensaje
      // rechazado. Sin mirarlos, "no me llegan las notificaciones" no deja
      // rastro en ningún log y no hay por dónde empezar a buscar.
      const cuerpo = (await res.json().catch(() => null)) as
        | { data?: { status: string; message?: string; details?: { error?: string } }[] }
        | null

      const tickets = cuerpo?.data ?? []
      const muertos: string[] = []

      tickets.forEach((ticket, indice) => {
        if (ticket.status !== 'error') return
        const destino = batch[indice]?.to
        console.error(
          `[Push] rechazado (${ticket.details?.error ?? 'sin código'}): ${ticket.message ?? ''}`,
        )
        // El teléfono desinstaló la app o revocó el permiso: ese token ya no
        // sirve y seguir usándolo solo genera errores en cada envío.
        if (ticket.details?.error === 'DeviceNotRegistered' && destino) {
          muertos.push(destino)
        }
      })

      if (muertos.length > 0) {
        await query('DELETE FROM push_tokens WHERE token = ANY($1)', [muertos]).catch((err) =>
          console.error('[Push] no se pudieron borrar los tokens muertos:', err),
        )
        console.log(`[Push] ${muertos.length} token(s) sin registrar, eliminados`)
      }
    } catch (err) {
      console.error('[Push] Failed to send batch:', err)
    }
  }
}

/**
 * Send push to a single user (all their registered tokens).
 */
export async function notifyUser(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const tokens = await query<{ token: string }>(
    'SELECT token FROM push_tokens WHERE user_id = $1',
    [userId]
  )

  if (tokens.length === 0) return

  const messages: ExpoPushMessage[] = tokens.map((t) => ({
    to: t.token,
    title,
    body,
    data: data ?? {},
    ...PUSH_DEFAULTS,
  }))

  await sendPushNotifications(messages)
}

/**
 * Avisa a todos los administradores (ciclo 43).
 *
 * Hasta acá las push iban siempre a alguien concreto: al cliente de este
 * mandado, al repartidor de aquella entrega. El panel de administración no
 * recibía nada, así que enterarse de que había papeles esperando revisión —o de
 * que alguien está abandonando mandados en cadena— dependía de que a un humano
 * se le ocurriera abrir la app y mirar. Un panel al que hay que acordarse de
 * entrar no vigila nada.
 *
 * La consulta busca el rol en vez de recibir ids porque quién es admin cambia
 * sin que este código se entere, y una lista de ids en el código sería una lista
 * desactualizada.
 *
 * Los suspendidos quedan fuera: un admin suspendido no debería seguir
 * recibiendo el trabajo del panel al que ya no puede entrar.
 */
export async function notifyAdmins(
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const admins = await query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'PLATFORM_ADMIN' AND account_status = 'ACTIVE'`,
  )
  if (admins.length === 0) return
  await notifyUsers(
    admins.map((a) => a.id),
    title,
    body,
    { ...(data ?? {}), audience: 'admin' },
  )
}

/**
 * Send push to multiple users at once.
 */
export async function notifyUsers(
  userIds: string[],
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  if (userIds.length === 0) return

  const tokens = await query<{ token: string }>(
    'SELECT token FROM push_tokens WHERE user_id = ANY($1)',
    [userIds]
  )

  if (tokens.length === 0) return

  const messages: ExpoPushMessage[] = tokens.map((t) => ({
    to: t.token,
    title,
    body,
    data: data ?? {},
    ...PUSH_DEFAULTS,
  }))

  await sendPushNotifications(messages)
}
