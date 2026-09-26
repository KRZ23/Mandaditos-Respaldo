/**
 * Ciclo 60: Rutas driver para ver sus suscripciones de turnos.
 *
 * GET /driver/shifts/config   — Precios y horarios
 * GET /driver/shifts/active   — Mi suscripción activa
 * GET /driver/shifts/history  — Historial
 *
 * La compra está DESACTIVADA (se maneja externamente).
 */

// `::text` sobre un timestamptz da "2026-09-18 19:24:06.411+00": espacio en
// vez de "T" y desfase sin dos puntos. Node lo parsea igual, pero Hermes —el
// motor de React Native— devuelve Invalid Date, y así se veía en la app:
// "vence Invalid Date". Sin el cast, el driver de pg entrega un Date y
// `res.json` lo serializa en ISO 8601, que sí entienden los dos.
import { Router, Request, Response } from 'express'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { SHIFT_CONFIG, type ShiftType } from '../config/shifts'
import { getCurrentShift, shiftCoversCurrent } from '../utils/shifts'

const router = Router()

router.use(requireAuth, requireRole('DRIVER'))

/**
 * GET /driver/shifts/config
 *
 * Devuelve la configuración de turnos y el turno actual.
 */
router.get('/config', (_req: Request, res: Response) => {
  const currentShift = getCurrentShift()
  res.json({
    shifts: Object.entries(SHIFT_CONFIG).map(([key, cfg]) => ({
      type: key as ShiftType,
      label: cfg.label,
      hours: cfg.hours,
      price: cfg.price,
      description: cfg.description,
      isCurrent: key === currentShift || key === 'BOTH',
    })),
    currentShift,
  })
})

/**
 * GET /driver/shifts/active
 *
 * Devuelve la suscripción activa del driver (si existe) y si puede
 * ponerse en línea en este momento.
 */
router.get('/active', async (req: Request, res: Response) => {
  try {
    // Buscar suscripción ACTIVA (que cubra el turno actual)
    const sub = await queryOne<{
      id: string
      shift_type: string
      paid_amount: string
      starts_at: Date
      ends_at: Date
    }>(
      `SELECT id, shift_type, paid_amount::text, starts_at, ends_at
         FROM driver_shift_subscriptions
        WHERE driver_id = $1
          AND status = 'ACTIVE'
          AND starts_at <= now()
          AND ends_at > now()
        ORDER BY ends_at DESC
        LIMIT 1`,
      [req.user!.userId],
    )

    // Buscar suscripción PENDING (próxima a activarse)
    const pending = await queryOne<{
      id: string
      shift_type: string
      paid_amount: string
      starts_at: Date
      ends_at: Date
    }>(
      `SELECT id, shift_type, paid_amount::text, starts_at, ends_at
         FROM driver_shift_subscriptions
        WHERE driver_id = $1
          AND status = 'PENDING'
          AND starts_at >= now() - interval '1 minute'
        ORDER BY starts_at ASC
        LIMIT 1`,
      [req.user!.userId],
    )

    if (!sub) {
      res.json({
        hasActiveSubscription: false,
        canGoOnline: false,
        currentShift: getCurrentShift(),
        subscription: null,
        pendingSubscription: pending
          ? {
              id: pending.id,
              shiftType: pending.shift_type as ShiftType,
              paidAmount: Number(pending.paid_amount),
              startsAt: pending.starts_at,
              endsAt: pending.ends_at,
            }
          : null,
      })
      return
    }

    const covers = shiftCoversCurrent(sub.shift_type as ShiftType)
    res.json({
      hasActiveSubscription: true,
      canGoOnline: covers,
      currentShift: getCurrentShift(),
      subscription: {
        id: sub.id,
        shiftType: sub.shift_type as ShiftType,
        paidAmount: Number(sub.paid_amount),
        startsAt: sub.starts_at,
        endsAt: sub.ends_at,
        coversCurrentShift: covers,
      },
      pendingSubscription: pending
        ? {
            id: pending.id,
            shiftType: pending.shift_type as ShiftType,
            paidAmount: Number(pending.paid_amount),
            startsAt: pending.starts_at,
            endsAt: pending.ends_at,
          }
        : null,
    })
  } catch (err) {
    console.error('[DriverShifts] active:', err)
    res.status(500).json({ error: 'No pudimos verificar tu suscripción' })
  }
})

/**
 * GET /driver/shifts/history
 *
 * Historial de suscripciones del driver.
 */
router.get('/history', async (req: Request, res: Response) => {
  try {
    const rows = await query<{
      id: string
      shift_type: string
      status: string
      paid_amount: string
      starts_at: Date
      ends_at: Date
      created_at: Date
    }>(
      `SELECT id, shift_type, status, paid_amount::text,
              starts_at, ends_at, created_at
         FROM driver_shift_subscriptions
        WHERE driver_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [req.user!.userId],
    )

    res.json({
      subscriptions: rows.map((r) => ({
        id: r.id,
        shiftType: r.shift_type as ShiftType,
        status: r.status,
        paidAmount: Number(r.paid_amount),
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        createdAt: r.created_at,
      })),
    })
  } catch (err) {
    console.error('[DriverShifts] history:', err)
    res.status(500).json({ error: 'No pudimos cargar tu historial' })
  }
})

export default router
