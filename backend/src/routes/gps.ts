import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { withdrawBidsOfOfflineDrivers } from '../services/bidSweep'
import { getCurrentShift, shiftCoversCurrent } from '../utils/shifts'
import type { ShiftType } from '../config/shifts'
import type { DbGpsTrack } from '../types/db'

const router = Router()

router.post('/gps/online', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const { isOnline, latitude, longitude } = z.object({
      isOnline: z.boolean(),
      latitude: z.number(),
      longitude: z.number(),
    }).parse(req.body)

    // Ciclo 39: ponerse en línea exige tener los papeles en regla. Un
    // repartidor en `PENDING_REVIEW` puede entrar a la app, ver su perfil y
    // subir lo que falta —no está castigado— pero no puede aceptar mandados.
    //
    // `requireAuth` no lo cubre: ahí solo se corta a los SUSPENDED. La
    // diferencia es deliberada; ver D3 del plan 39.
    //
    // Solo se comprueba al ENTRAR en línea. Salir se permite siempre: dejar a
    // alguien atrapado en línea porque se le venció el SOAT sería absurdo.
    if (isOnline) {
      const cuenta = await queryOne<{ account_status: string }>(
        'SELECT account_status FROM users WHERE id = $1',
        [req.user!.userId],
      )
      if (cuenta && cuenta.account_status !== 'ACTIVE') {
        res.status(403).json({
          error:
            cuenta.account_status === 'PENDING_REVIEW'
              ? 'Tus documentos están en revisión o alguno venció. Revísalos en tu perfil.'
              : 'Tu cuenta está suspendida. Escríbenos para resolverlo.',
          code: cuenta.account_status === 'PENDING_REVIEW' ? 'pending_review' : 'account_suspended',
        })
        return
      }

      // Ciclo 60: ponerse en línea exige tener una suscripción de turno activa
      // que cubra el turno actual. Compra externa por ahora.
      const sub = await queryOne<{ shift_type: string }>(
        `SELECT shift_type FROM driver_shift_subscriptions
          WHERE driver_id = $1
            AND status = 'ACTIVE'
            AND starts_at <= now()
            AND ends_at > now()
          LIMIT 1`,
        [req.user!.userId],
      )
      if (!sub) {
        res.status(403).json({
          error: 'Necesitas una suscripción de turno activa para ponerte en línea.',
          code: 'shift_required',
          currentShift: getCurrentShift(),
        })
        return
      }
      if (!shiftCoversCurrent(sub.shift_type as ShiftType)) {
        res.status(403).json({
          error: `Tu turno no cubre el horario actual. Tu turno: ${sub.shift_type}.`,
          code: 'shift_mismatch',
          currentShift: getCurrentShift(),
        })
        return
      }
    }

    await query(
      `INSERT INTO driver_gps_track (driver_id, last_lat, last_lng, is_online, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (driver_id)
       DO UPDATE SET last_lat = $2, last_lng = $3, is_online = $4, updated_at = now()`,
      [req.user!.userId, latitude, longitude, isOnline]
    )

    // Salir de línea con ofertas vivas dejaría al cliente eligiendo a alguien
    // que ya cerró el turno (ciclo 27). El barrido de presencia hace lo mismo
    // con los que se van sin avisar.
    if (!isOnline) {
      await withdrawBidsOfOfflineDrivers([req.user!.userId]).catch((err) =>
        console.error('[GPS] no se pudieron retirar las ofertas:', err),
      )
    }

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[GPS] online error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Mi propia disponibilidad. La app del repartidor la consulta al abrir para no
 * pintar el interruptor en "desconectado" cuando el servidor lo tiene en línea
 * —el estado vivía solo en memoria y se perdía en cada arranque—.
 */
router.get('/gps/me', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    // `updated_at` es `timestamp` sin zona y se escribe con `now()` de una base en
    // UTC: sin el AT TIME ZONE, un proceso en America/Lima lo leía cinco horas
    // corrido y la app mostraba "En vivo -17913s". Mismo fallo que el ciclo 69.
    //
    // 2026-12-01: sin filtro de frescura. "En línea" es "en turno y no apagó el
    // interruptor"; una posición vieja no lo saca (ver `services/presence.ts`).
    const track = await queryOne<DbGpsTrack>(
      `SELECT is_online, updated_at AT TIME ZONE 'UTC' AS updated_at
         FROM driver_gps_track WHERE driver_id = $1`,
      [req.user!.userId]
    )
    // Sin fila es un repartidor que nunca se conectó: offline, no un error.
    res.json({ isOnline: track?.is_online ?? false, updatedAt: track?.updated_at ?? null })
  } catch (err) {
    console.error('[GPS] me error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Solo la plataforma. Devuelve nombre y coordenadas EXACTAS de cada repartidor
// en línea: con `requireAuth` a secas, cualquier cliente con sesión podía
// pedirlo y obtener justo lo que `GET /orders/:id/nearby-drivers` se toma el
// trabajo de difuminar y despersonalizar.
router.get('/gps/drivers', requireAuth, requireRole('PLATFORM_ADMIN'), async (_req: Request, res: Response) => {
  try {
    const rows = await query<DbGpsTrack & { first_name: string; last_name: string }>(
      `SELECT g.driver_id, g.last_lat, g.last_lng, g.is_online, g.updated_at AT TIME ZONE 'UTC' AS updated_at,
              u.first_name, u.last_name
       FROM driver_gps_track g
       JOIN users u ON u.id = g.driver_id
       WHERE g.is_online = true
       ORDER BY g.updated_at DESC`
    )

    res.json(rows.map((r: DbGpsTrack & { first_name: string; last_name: string }) => ({
      driverId: r.driver_id,
      latitude: Number(r.last_lat),
      longitude: Number(r.last_lng),
      isOnline: r.is_online,
      updatedAt: r.updated_at,
      firstName: r.first_name,
      lastName: r.last_name,
    })))
  } catch (err) {
    console.error('[GPS] drivers error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Última posición conocida de un repartidor. La usa el cliente al abrir el
 * seguimiento, para no mirar un mapa vacío hasta el primer tick del socket.
 *
 * Solo el repartidor mismo o el cliente de un pedido suyo en curso: sin esta
 * comprobación bastaba un id de repartidor para seguir a cualquiera, y los ids
 * viajan en los propios pedidos.
 */
router.get('/gps/track/:driverId', requireAuth, async (req: Request, res: Response) => {
  try {
    if (req.params.driverId !== req.user!.userId) {
      const link = await queryOne<{ exists: boolean }>(
        `SELECT true AS exists
           FROM deliveries d
           JOIN orders o ON o.id = d.order_id
          WHERE d.driver_id = $1
            AND d.released_at IS NULL
            AND o.client_id = $2
            AND o.status NOT IN ('COMPLETED_CONFIRMED', 'CANCELLED')
          LIMIT 1`,
        [req.params.driverId, req.user!.userId]
      )
      if (!link) {
        res.status(403).json({ error: 'Not your driver' })
        return
      }
    }

    const track = await queryOne<DbGpsTrack>(
      "SELECT driver_id, last_lat, last_lng, is_online, updated_at AT TIME ZONE 'UTC' AS updated_at FROM driver_gps_track WHERE driver_id = $1",
      [req.params.driverId]
    )

    if (!track) {
      res.status(404).json({ error: 'Driver not found' })
      return
    }

    res.json({
      driverId: track.driver_id,
      latitude: Number(track.last_lat),
      longitude: Number(track.last_lng),
      isOnline: track.is_online,
      updatedAt: track.updated_at,
    })
  } catch (err) {
    console.error('[GPS] track error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
