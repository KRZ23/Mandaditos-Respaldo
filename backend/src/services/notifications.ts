import webpush from 'web-push'
import { query } from '../db'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import { contarAlertaAdmin } from './metricas'

// ============================================================
// Notificaciones push (Expo para la app, Web Push para el panel)
// ============================================================
// Todo aviso pasa por `entregar`, que decide en un solo lugar:
//   1. la CATEGORÍA, según el `type` (pedidos, chat, recordatorios, promociones);
//   2. quién la tiene apagada (preferencias; sin fila = prendida);
//   3. si ya se mandó (clave de no-repetición) y el tope diario de promociones;
//   4. el canal de Android, solo si el teléfono ya lo creó.
// Ver plan/99-notificaciones.md.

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
 * Sonido propio de la marca (ciclo 75). Tiene que decir exactamente lo mismo que
 * `SONIDO_NOTIFICACION` en `mobile/src/services/notifications.ts`.
 */
const SONIDO = process.env.PUSH_SOUND ?? 'notificacion_mandaditos.wav'

/**
 * Canal de Android de siempre. Un push con un `channelId` que el dispositivo no
 * tiene **no se muestra**: por eso los canales nuevos solo se usan si el
 * teléfono los reportó al registrarse (`push_tokens.channels`).
 */
const CANAL = process.env.PUSH_CHANNEL_ID ?? 'mandaditos'

// ── Categorías ──────────────────────────────────────────────

export type CategoriaPush = 'pedidos' | 'chat' | 'recordatorios' | 'promociones'

/** Las que la persona puede apagar desde su perfil. */
export const CATEGORIAS_OPCIONALES = ['chat', 'recordatorios', 'promociones'] as const
export type CategoriaOpcional = (typeof CATEGORIAS_OPCIONALES)[number]

const TIPOS_CHAT = new Set(['chat_message', 'merchant_chat_message'])

/** Útiles pero no urgentes: se pueden apagar y no interrumpen. */
const TIPOS_RECORDATORIO = new Set([
  'review_reminder',
  'courier_destination_reminder',
  'fee_raise_reminder',
  'payment_reminder',
  'merchant_delay',
  'earnings_summary',
  'shift_ending',
  'merchant_review',
  'merchant_order_delivered',
  'merchant_promo_sold_out',
  'merchant_promo_ending',
  'driver_review',
])

/** Marketing. Tope diario y fuera del horario nocturno. */
const TIPOS_PROMOCION = new Set(['promo_new', 'promo_today', 'promo_last_use'])

export function categoriaDe(type: unknown): CategoriaPush {
  const t = typeof type === 'string' ? type : ''
  if (TIPOS_CHAT.has(t)) return 'chat'
  if (TIPOS_RECORDATORIO.has(t)) return 'recordatorios'
  if (TIPOS_PROMOCION.has(t)) return 'promociones'
  return 'pedidos'
}

/** Canal de Android de cada categoría. `pedidos` usa el de siempre. */
export const CANAL_DE: Record<CategoriaPush, string> = {
  pedidos: CANAL,
  chat: 'mandaditos-chat',
  recordatorios: 'mandaditos-recordatorios',
  promociones: 'mandaditos-promociones',
}

/** Cómo suena cada categoría: los pedidos interrumpen, las promos no. */
const ESTILO: Record<CategoriaPush, Partial<ExpoPushMessage>> = {
  pedidos: { sound: SONIDO, priority: 'high', interruptionLevel: 'time-sensitive', ttl: 60 * 30 },
  chat: { sound: SONIDO, priority: 'high', interruptionLevel: 'active', ttl: 60 * 60 },
  recordatorios: { sound: SONIDO, priority: 'normal', interruptionLevel: 'active', ttl: 60 * 60 * 3 },
  promociones: { sound: null, priority: 'normal', interruptionLevel: 'passive', ttl: 60 * 60 * 6 },
}

/** Promocionales por persona cada 24 h. */
export const PROMO_POR_DIA = Number(process.env.PUSH_PROMO_PER_DAY ?? 1)
/** Sin promociones de noche (hora de Lima). */
const PROMO_HORA_INICIO = Number(process.env.PUSH_PROMO_FROM_HOUR ?? 9)
const PROMO_HORA_FIN = Number(process.env.PUSH_PROMO_TO_HOUR ?? 21)

export function horaLima(fecha = new Date()): number {
  return (
    Number(
      new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: BUSINESS_TIMEZONE }).format(fecha),
    ) % 24
  )
}

export function enHorarioDePromos(fecha = new Date()): boolean {
  const h = horaLima(fecha)
  return h >= PROMO_HORA_INICIO && h < PROMO_HORA_FIN
}

export interface OpcionesPush {
  /**
   * Clave para no repetir el aviso. Con `cadaMinutos` no se manda de nuevo hasta
   * que pase ese tiempo; sin él, se manda una sola vez en la vida de la clave.
   */
  clave?: string
  cadaMinutos?: number
}

// ── Envío por Expo ──────────────────────────────────────────

/**
 * Send push notifications via Expo Push Service (HTTP API).
 * Handles batching (max 100 per request) and error responses.
 */
export async function sendPushNotifications(messages: ExpoPushMessage[]): Promise<void> {
  if (messages.length === 0) return

  const BATCH_SIZE = 100
  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const batch = messages.slice(i, i + BATCH_SIZE)
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch),
      })

      if (!res.ok) {
        console.error('[Push] Expo API error:', res.status, await res.text())
        continue
      }

      // Expo devuelve un ticket por mensaje, y ahí está la única señal de que
      // algo no llegó: un token de un teléfono desinstalado, credenciales de FCM
      // mal configuradas, un mensaje rechazado.
      const cuerpo = (await res.json().catch(() => null)) as
        | { data?: { status: string; message?: string; details?: { error?: string } }[] }
        | null

      const muertos: string[] = []
      ;(cuerpo?.data ?? []).forEach((ticket, indice) => {
        if (ticket.status !== 'error') return
        const destino = batch[indice]?.to
        console.error(`[Push] rechazado (${ticket.details?.error ?? 'sin código'}): ${ticket.message ?? ''}`)
        // El teléfono desinstaló la app o revocó el permiso: ese token ya no sirve.
        if (ticket.details?.error === 'DeviceNotRegistered' && destino) muertos.push(destino)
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

// ── Web Push (panel de comercios) ───────────────────────────

const VAPID_PUBLIC = process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? ''
const VAPID_PRIVATE = process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? ''
const VAPID_SUBJECT = process.env.WEB_PUSH_SUBJECT ?? 'mailto:soporte@mandaditos.pe'
export const WEB_PUSH_ACTIVO = Boolean(VAPID_PUBLIC && VAPID_PRIVATE)
if (WEB_PUSH_ACTIVO) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)
export const WEB_PUSH_PUBLIC_KEY = VAPID_PUBLIC

/** Tipos que también van al panel web: lo que un comercio tiene que atender. */
const TIPOS_WEB = new Set([
  'merchant_new_order',
  'merchant_chat_message',
  'merchant_payment_pending',
  'merchant_refund_pending',
  'merchant_comandas_paused',
  'merchant_ready_unpicked',
  'merchant_payment_disconnected',
  'merchant_review',
  'merchant_order_delivered',
  'merchant_promo_sold_out',
  'merchant_promo_ending',
  'order_cancelled',
])

async function enviarWeb(userIds: string[], title: string, body: string, data: Record<string, unknown>): Promise<void> {
  if (!WEB_PUSH_ACTIVO || userIds.length === 0 || !TIPOS_WEB.has(String(data.type ?? ''))) return
  const subs = await query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    'SELECT id, endpoint, p256dh, auth FROM web_push_subscriptions WHERE user_id = ANY($1)',
    [userIds],
  )
  const payload = JSON.stringify({ title, body, data })
  const muertas: string[] = []
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 30,
          urgency: 'high',
        })
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode
        // 404/410: el navegador dio de baja la suscripción.
        if (code === 404 || code === 410) muertas.push(s.id)
        else console.error('[WebPush] envío fallido:', code ?? (err as Error).message)
      }
    }),
  )
  if (muertas.length) await query('DELETE FROM web_push_subscriptions WHERE id = ANY($1)', [muertas]).catch(() => {})
}

// ── Núcleo ──────────────────────────────────────────────────

/**
 * A quién de `userIds` le corresponde este aviso: filtra preferencias, clave de
 * no-repetición y tope diario de promociones.
 */
export async function destinatarios(
  userIds: string[],
  categoria: CategoriaPush,
  opciones: OpcionesPush = {},
  ahora = new Date(),
): Promise<string[]> {
  let ids = [...new Set(userIds)]
  if (ids.length === 0) return ids

  if (categoria !== 'pedidos') {
    const apagados = await query<{ user_id: string }>(
      `SELECT user_id FROM notification_preferences WHERE user_id = ANY($1) AND ${categoria} = false`,
      [ids],
    )
    const fuera = new Set(apagados.map((f) => f.user_id))
    ids = ids.filter((id) => !fuera.has(id))
  }

  if (categoria === 'promociones' && ids.length) {
    if (!enHorarioDePromos(ahora)) return []
    const saturados = await query<{ user_id: string }>(
      `SELECT user_id FROM notification_log
        WHERE user_id = ANY($1) AND category = 'promociones' AND sent_at > now() - interval '24 hours'
        GROUP BY user_id HAVING count(*) >= $2`,
      [ids, PROMO_POR_DIA],
    )
    const fuera = new Set(saturados.map((f) => f.user_id))
    ids = ids.filter((id) => !fuera.has(id))
  }

  if (opciones.clave && ids.length) {
    const repetidos = await query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM notification_log
        WHERE user_id = ANY($1) AND dedup_key = $2
          AND ($3::int IS NULL OR sent_at > now() - make_interval(mins => $3::int))`,
      [ids, opciones.clave, opciones.cadaMinutos ?? null],
    )
    const fuera = new Set(repetidos.map((f) => f.user_id))
    ids = ids.filter((id) => !fuera.has(id))
  }

  return ids
}

async function entregar(
  userIds: string[],
  title: string,
  body: string,
  data: Record<string, unknown>,
  opciones: OpcionesPush = {},
): Promise<void> {
  const categoria = categoriaDe(data.type)
  const ids = await destinatarios(userIds, categoria, opciones)
  if (ids.length === 0) return

  // Se anota antes de enviar: dos barridos seguidos no deben repetir un aviso.
  if (opciones.clave || categoria === 'promociones') {
    await query(
      `INSERT INTO notification_log (user_id, category, dedup_key, type)
       SELECT unnest($1::uuid[]), $2, $3, $4`,
      [ids, categoria, opciones.clave ?? null, String(data.type ?? '')],
    )
  }

  const tokens = await query<{ token: string; channels: string[] | null }>(
    'SELECT token, channels FROM push_tokens WHERE user_id = ANY($1)',
    [ids],
  )
  const canal = CANAL_DE[categoria]
  const messages: ExpoPushMessage[] = tokens.map((t) => ({
    to: t.token,
    title,
    body,
    data: { ...data, category: categoria },
    ...ESTILO[categoria],
    channelId: t.channels?.includes(canal) ? canal : CANAL,
  }))

  await Promise.all([sendPushNotifications(messages), enviarWeb(ids, title, body, data)])
}

/** Send push to a single user (all their registered tokens). */
export async function notifyUser(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
  opciones?: OpcionesPush,
): Promise<void> {
  await entregar([userId], title, body, data ?? {}, opciones)
}

/** Send push to multiple users at once. */
export async function notifyUsers(
  userIds: string[],
  title: string,
  body: string,
  data?: Record<string, unknown>,
  opciones?: OpcionesPush,
): Promise<void> {
  await entregar(userIds, title, body, data ?? {}, opciones)
}

/**
 * Avisa a todos los administradores (ciclo 43). La consulta busca el rol: quién
 * es admin cambia sin que este código se entere. Los suspendidos quedan fuera.
 */
export async function notifyAdmins(
  title: string,
  body: string,
  data?: Record<string, unknown>,
  opciones?: OpcionesPush,
): Promise<void> {
  // Se cuenta aunque no haya admins: la alerta existió y Grafana debe verla.
  contarAlertaAdmin(data?.type)
  const admins = await query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'PLATFORM_ADMIN' AND account_status = 'ACTIVE'`,
  )
  if (admins.length === 0) return
  await notifyUsers(
    admins.map((a) => a.id),
    title,
    body,
    { ...(data ?? {}), audience: 'admin' },
    opciones,
  )
}

/** Dueños y personal de un comercio (para los avisos del local). */
export async function usuariosDelComercio(merchantId: string): Promise<string[]> {
  const filas = await query<{ user_id: string }>('SELECT user_id FROM merchant_users WHERE merchant_id = $1', [
    merchantId,
  ])
  return filas.map((f) => f.user_id)
}

/** Avisa al personal del comercio. */
export async function notifyMerchant(
  merchantId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
  opciones?: OpcionesPush,
): Promise<void> {
  await notifyUsers(await usuariosDelComercio(merchantId), title, body, { ...(data ?? {}), merchantId }, opciones)
}

/** El registro solo sirve para decidir; pasado un mes y medio no aporta nada. */
export async function purgarRegistroPush(): Promise<void> {
  await query(`DELETE FROM notification_log WHERE sent_at < now() - interval '45 days'`)
}
