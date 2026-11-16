import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { CANAL_DE, CATEGORIAS_OPCIONALES, WEB_PUSH_ACTIVO, WEB_PUSH_PUBLIC_KEY } from '../services/notifications'

const router = Router()

const registerSchema = z.object({
  // Un token de Expo Push Service tiene SIEMPRE esa forma: lo genera el SDK con
  // `getExpoPushTokenAsync`, y no hay ningún motivo legítimo para otra cosa.
  // Sin esta validación, cualquiera podía reclamar un token ajeno o sembrar
  // basura — la fila se reasigna a quien la envíe (`ON CONFLICT (token)`).
  //
  // Acepta los DOS prefijos: `ExponentPushToken[...]` (SDK ≤47, legacy) y
  // `ExpoPushToken[...]` (SDK 48+, que acortó el nombre). Rechazar el nuevo
  // tumbaba el register en dev-client actual — el token que manda el SDK 56
  // nunca llegaba a la tabla.
  token: z
    .string()
    .regex(
      /^Expo(nent)?PushToken\[[a-zA-Z0-9\-_~]+\]$/,
      'token no es un ExpoPushToken válido'
    ),
  platform: z.enum(['ios', 'android']),
  // 2026-11-15: los canales de Android que el teléfono ya creó. Un push a un
  // canal que no existe no se muestra; una app anterior no lo manda y recibe
  // todo por el canal de siempre.
  channels: z.array(z.string().max(60)).max(20).optional(),
})

const CANALES_CONOCIDOS = new Set(Object.values(CANAL_DE))

// Register or update push token
router.post('/push/register', requireAuth, async (req: Request, res: Response) => {
  try {
    const { token, platform, channels } = registerSchema.parse(req.body)
    const canales = (channels ?? []).filter((c) => CANALES_CONOCIDOS.has(c))
    const userId = req.user!.userId

    // `ON CONFLICT (token)`, no `(user_id, token)`: un token identifica un
    // DISPOSITIVO, y su dueño es quien tiene la sesión activa ahí — uno solo.
    //
    // Con el conflicto sobre la pareja, iniciar sesión con otra cuenta en el
    // mismo teléfono insertaba una fila más en vez de reasignar, y el aparato
    // quedaba suscrito a las notificaciones de las dos identidades. Pasó de
    // verdad: un teléfono recibía el "Te calificaron" dirigido al repartidor
    // mientras tenía abierta la sesión del cliente.
    await query(
      `INSERT INTO push_tokens (user_id, token, platform, channels, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (token)
       DO UPDATE SET user_id = EXCLUDED.user_id,
                     platform = EXCLUDED.platform,
                     channels = EXCLUDED.channels,
                     updated_at = now()`,
      [userId, token, platform, canales]
    )

    // Tokens viejos de ESTE usuario en otros dispositivos que ya no reportan.
    // Los de otras cuentas no se tocan acá: cada aparato se reasigna solo
    // cuando alguien inicia sesión en él.
    await query(
      `DELETE FROM push_tokens
       WHERE user_id = $1 AND token != $2
       AND updated_at < now() - interval '30 days'`,
      [userId, token]
    )

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      // Se registra el PREFIJO, no el token. Cuando un dispositivo deja de
      // recibir push, lo que hace falta saber es qué formato está mandando
      // —`ExponentPushToken[`, `ExpoPushToken[` o un token FCM crudo—, y eso
      // se ve en los primeros caracteres. El token entero en los logs deja a
      // quien los lea con capacidad de mandarle notificaciones a ese aparato.
      const recibido = String((req.body as { token?: unknown })?.token ?? '')
      console.warn(
        `[Push] register rechazado — formato "${recibido.slice(0, 18)}…" (${recibido.length} chars)`,
      )
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Push] register error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Remove push token (e.g. on logout)
router.post('/push/unregister', requireAuth, async (req: Request, res: Response) => {
  try {
    const { token } = z.object({ token: z.string() }).parse(req.body)
    await query('DELETE FROM push_tokens WHERE user_id = $1 AND token = $2', [
      req.user!.userId,
      token,
    ])
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Preferencias (2026-11-15) ──────────────────────────────
// Sin fila = todo prendido. Los avisos de pedidos y de la cuenta no se apagan.

router.get('/me/notification-preferences', requireAuth, async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<Record<string, boolean>>(
      'SELECT chat, recordatorios, promociones FROM notification_preferences WHERE user_id = $1',
      [req.user!.userId],
    )
    res.json({ chat: fila?.chat ?? true, recordatorios: fila?.recordatorios ?? true, promociones: fila?.promociones ?? true })
  } catch (err) {
    console.error('[Push] preferencias:', err)
    res.status(500).json({ error: 'No pudimos cargar tus preferencias' })
  }
})

const preferenciasSchema = z
  .object(Object.fromEntries(CATEGORIAS_OPCIONALES.map((c) => [c, z.boolean().optional()])) as Record<
    (typeof CATEGORIAS_OPCIONALES)[number],
    z.ZodOptional<z.ZodBoolean>
  >)
  .strict()

router.put('/me/notification-preferences', requireAuth, async (req: Request, res: Response) => {
  const parsed = preferenciasSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Preferencias inválidas' })
    return
  }
  const d = parsed.data
  try {
    const fila = await queryOne<Record<string, boolean>>(
      `INSERT INTO notification_preferences (user_id, chat, recordatorios, promociones)
       VALUES ($1, COALESCE($2, true), COALESCE($3, true), COALESCE($4, true))
       ON CONFLICT (user_id) DO UPDATE SET
         chat = COALESCE($2, notification_preferences.chat),
         recordatorios = COALESCE($3, notification_preferences.recordatorios),
         promociones = COALESCE($4, notification_preferences.promociones),
         updated_at = now()
       RETURNING chat, recordatorios, promociones`,
      [req.user!.userId, d.chat ?? null, d.recordatorios ?? null, d.promociones ?? null],
    )
    res.json(fila)
  } catch (err) {
    console.error('[Push] guardar preferencias:', err)
    res.status(500).json({ error: 'No pudimos guardar tus preferencias' })
  }
})

// ── Web Push del panel (2026-11-15) ────────────────────────

router.get('/push/web/public-key', (_req: Request, res: Response) => {
  res.json({ enabled: WEB_PUSH_ACTIVO, publicKey: WEB_PUSH_ACTIVO ? WEB_PUSH_PUBLIC_KEY : null })
})

const webSubSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'endpoint inválido'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
})

router.post('/push/web/subscribe', requireAuth, async (req: Request, res: Response) => {
  const parsed = webSubSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Suscripción inválida' })
    return
  }
  const { endpoint, keys } = parsed.data
  try {
    // Como los tokens de la app: el endpoint es un navegador, y su dueño es
    // quien tiene la sesión ahí.
    await query(
      `INSERT INTO web_push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent, updated_at = now()`,
      [req.user!.userId, endpoint, keys.p256dh, keys.auth, String(req.headers['user-agent'] ?? '').slice(0, 300)],
    )
    res.json({ ok: true })
  } catch (err) {
    console.error('[WebPush] subscribe:', err)
    res.status(500).json({ error: 'No pudimos activar los avisos' })
  }
})

router.post('/push/web/unsubscribe', requireAuth, async (req: Request, res: Response) => {
  const endpoint = z.object({ endpoint: z.string().max(1000) }).safeParse(req.body)
  if (!endpoint.success) {
    res.status(400).json({ error: 'Falta el endpoint' })
    return
  }
  await query('DELETE FROM web_push_subscriptions WHERE user_id = $1 AND endpoint = $2', [
    req.user!.userId,
    endpoint.data.endpoint,
  ]).catch(() => {})
  res.json({ ok: true })
})

export default router
