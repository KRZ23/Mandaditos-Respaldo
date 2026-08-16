import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'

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
})

// Register or update push token
router.post('/push/register', requireAuth, async (req: Request, res: Response) => {
  try {
    const { token, platform } = registerSchema.parse(req.body)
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
      `INSERT INTO push_tokens (user_id, token, platform, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (token)
       DO UPDATE SET user_id = EXCLUDED.user_id,
                     platform = EXCLUDED.platform,
                     updated_at = now()`,
      [userId, token, platform]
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

export default router
