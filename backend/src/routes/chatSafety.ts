// ============================================================
// Reportar y bloquear desde el chat (ciclo 79)
// ============================================================
// Google Play pide ambas cosas en toda app donde los usuarios se escriban o se
// manden fotos. Las dos acciones cuelgan de un pedido y no de un id de usuario
// suelto: así nadie puede bloquear ni reportar a alguien con quien nunca cruzó
// un mandado, ni recorrer ids ajenos para ver quién existe.

import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { getParticipants } from '../services/chat'
import { notifyAdmins } from '../services/notifications'

const router = Router()

/** Reportes por usuario en 24 h. Más que eso es abuso de la herramienta. */
const MAX_REPORTES_POR_DIA = 10

const MOTIVOS = ['ACOSO', 'CONTENIDO_SEXUAL', 'VIOLENCIA', 'ESTAFA', 'SPAM', 'OTRO'] as const

const MOTIVO_LEGIBLE: Record<(typeof MOTIVOS)[number], string> = {
  ACOSO: 'Acoso o insultos',
  CONTENIDO_SEXUAL: 'Contenido sexual',
  VIOLENCIA: 'Violencia o amenazas',
  ESTAFA: 'Estafa o fraude',
  SPAM: 'Spam',
  OTRO: 'Otro motivo',
}

/**
 * La otra persona del pedido, vista desde `userId`. `null` si `userId` no es
 * parte del pedido o si todavía no hay con quién (sin repartidor).
 */
async function contraparte(orderId: string, userId: string): Promise<string | null> {
  const p = await getParticipants(orderId)
  if (!p || !p.driverId) return null
  if (p.clientId === userId) return p.driverId
  if (p.driverId === userId) return p.clientId
  return null
}

async function bloquear(blockerId: string, blockedId: string, orderId: string | null): Promise<void> {
  await query(
    `INSERT INTO user_blocks (blocker_id, blocked_id, order_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
    [blockerId, blockedId, orderId],
  )
}

const reporteSchema = z.object({
  reason: z.enum(MOTIVOS),
  details: z.string().trim().max(1000).optional(),
  // Texto que el propio teléfono descifró y el usuario decidió adjuntar.
  messageExcerpt: z.string().trim().max(4000).optional(),
  alsoBlock: z.boolean().optional(),
})

router.post('/orders/:id/report', requireAuth, async (req: Request, res: Response) => {
  try {
    const body = reporteSchema.parse(req.body)
    const orderId = String(req.params.id)
    const yo = req.user!.userId

    const otro = await contraparte(orderId, yo)
    if (!otro) {
      res.status(403).json({ error: 'No puedes reportar en este pedido.', code: 'NOT_PARTICIPANT' })
      return
    }

    const recientes = await queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM chat_reports
        WHERE reporter_id = $1 AND created_at > now() - interval '24 hours'`,
      [yo],
    )
    if ((recientes?.n ?? 0) >= MAX_REPORTES_POR_DIA) {
      res.status(429).json({
        error: 'Enviaste muchos reportes hoy. Escríbenos a soporte si es urgente.',
        code: 'RATE_LIMITED',
      })
      return
    }

    const fila = await queryOne<{ id: string }>(
      `INSERT INTO chat_reports (reporter_id, reported_id, order_id, reason, details, message_excerpt)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [yo, otro, orderId, body.reason, body.details || null, body.messageExcerpt || null],
    )

    if (body.alsoBlock) await bloquear(yo, otro, orderId)

    notifyAdmins('Nuevo reporte en el chat', MOTIVO_LEGIBLE[body.reason], {
      type: 'chat_report',
      reportId: fila!.id,
    }).catch(() => {})

    res.status(201).json({ id: fila!.id, blocked: !!body.alsoBlock })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[ChatSafety] report error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/orders/:id/block', requireAuth, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.id)
    const yo = req.user!.userId
    const otro = await contraparte(orderId, yo)
    if (!otro) {
      res.status(403).json({ error: 'No puedes bloquear en este pedido.', code: 'NOT_PARTICIPANT' })
      return
    }
    await bloquear(yo, otro, orderId)
    res.json({ ok: true, blockedUserId: otro })
  } catch (err) {
    console.error('[ChatSafety] block error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Desbloquear va por id de usuario: el pedido pudo terminar, y la lista de
// bloqueados (GET /me/blocks) ya dice a quién. Solo borra bloqueos propios.
router.delete('/users/:id/block', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = z.string().uuid().safeParse(req.params.id)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user id' })
      return
    }
    await query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [
      req.user!.userId,
      parsed.data,
    ])
    res.json({ ok: true })
  } catch (err) {
    console.error('[ChatSafety] unblock error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// A quién bloqueé yo. Quién me bloqueó no se dice: sería avisarle al que
// molesta que lo bloquearon, que es justo lo que quien bloquea quiere evitar.
router.get('/me/blocks', requireAuth, async (req: Request, res: Response) => {
  try {
    const filas = await query<{ id: string; first_name: string; last_name: string; created_at: string }>(
      `SELECT u.id, u.first_name, u.last_name, b.created_at
         FROM user_blocks b
         JOIN users u ON u.id = b.blocked_id
        WHERE b.blocker_id = $1
        ORDER BY b.created_at DESC`,
      [req.user!.userId],
    )
    res.json(
      filas.map((f) => ({
        userId: f.id,
        name: [f.first_name, f.last_name].filter(Boolean).join(' '),
        createdAt: f.created_at,
      })),
    )
  } catch (err) {
    console.error('[ChatSafety] list blocks error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Moderación ──

router.get(
  '/admin/chat-reports',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const estado = req.query.status === 'ALL' ? null : 'OPEN'
      const filas = await query<Record<string, unknown>>(
        `SELECT r.id, r.order_id, r.reason, r.details, r.message_excerpt, r.status,
                r.resolution_note, r.created_at, r.reviewed_at,
                r.reporter_id, rep.first_name AS reporter_first, rep.last_name AS reporter_last,
                rep.role AS reporter_role,
                r.reported_id, red.first_name AS reported_first, red.last_name AS reported_last,
                red.role AS reported_role, red.account_status AS reported_status,
                (SELECT count(*)::int FROM chat_reports x WHERE x.reported_id = r.reported_id) AS reported_total
           FROM chat_reports r
           JOIN users rep ON rep.id = r.reporter_id
           JOIN users red ON red.id = r.reported_id
          WHERE ($1::varchar IS NULL OR r.status = $1)
          ORDER BY (r.status = 'OPEN') DESC, r.created_at ASC
          LIMIT 200`,
        [estado],
      )
      res.json(
        filas.map((f) => ({
          id: f.id,
          orderId: f.order_id,
          reason: f.reason,
          details: f.details,
          messageExcerpt: f.message_excerpt,
          status: f.status,
          resolutionNote: f.resolution_note,
          createdAt: f.created_at,
          reviewedAt: f.reviewed_at,
          reporter: {
            id: f.reporter_id,
            name: [f.reporter_first, f.reporter_last].filter(Boolean).join(' '),
            role: f.reporter_role,
          },
          reported: {
            id: f.reported_id,
            name: [f.reported_first, f.reported_last].filter(Boolean).join(' '),
            role: f.reported_role,
            accountStatus: f.reported_status,
            totalReports: f.reported_total,
          },
        })),
      )
    } catch (err) {
      console.error('[ChatSafety] admin list error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// Cerrar un reporte. Sancionar a la persona es aparte —suspender ya existe en
// Personas (POST /admin/users/:id/suspend)— para que cerrar el reporte no
// castigue a nadie por accidente.
router.post(
  '/admin/chat-reports/:id/resolve',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          outcome: z.enum(['RESOLVED', 'DISMISSED']),
          note: z.string().trim().min(3).max(1000),
        })
        .parse(req.body)

      const fila = await queryOne<{ id: string; reported_id: string }>(
        `UPDATE chat_reports
            SET status = $2, resolution_note = $3, reviewed_by = $4, reviewed_at = now()
          WHERE id = $1 AND status = 'OPEN'
          RETURNING id, reported_id`,
        [String(req.params.id), body.outcome, body.note, req.user!.userId],
      )
      if (!fila) {
        res.status(404).json({ error: 'El reporte no existe o ya se revisó.' })
        return
      }

      await query(
        `INSERT INTO admin_audit (admin_id, action, target_type, target_id, reason, snapshot)
         VALUES ($1, 'CHAT_REPORT_REVIEWED', 'USER', $2, $3, $4)`,
        [req.user!.userId, fila.reported_id, body.note, JSON.stringify({ reportId: fila.id, outcome: body.outcome })],
      )

      res.json({ ok: true })
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[ChatSafety] admin resolve error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

export default router
