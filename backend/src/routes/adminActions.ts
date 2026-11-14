import { candidatosParaPedido } from '../services/candidatos'
import { asignarDirecto, avisarAsignacion, MENSAJE_NO_ELEGIBLE } from '../services/asignacion'
import { Router, Request, Response } from 'express'
import { z } from 'zod'
import bcrypt from 'bcrypt'
import { randomBytes } from 'crypto'
import { query, queryOne, withTransaction } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { notifyUser } from '../services/notifications'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { releaseDelivery } from '../services/orderRelease'
import { auditarAdmin } from '../services/adminAudit'
import { MAX_ORDER_RELEASES } from '../config/orderLifetime'
import {
  SUSPENSION_PRESETS,
  SUSPENSION_LABELS,
  vencimientoSuspension,
  type SuspensionPreset,
} from '../config/sanctions'
import { borrarPedidoSiNoTieneDinero } from '../services/orderRemoval'
import { reembolsarComida, reintentarReembolso, listarReembolsos } from '../services/reembolsos'
import { estadoInicial } from '../config/accounts'
import { createResetToken, INVITE_TTL_MS } from '../services/resetPassword'
import { enlaceActivacion, sendDriverInvitationEmail } from '../services/correoInvitacion'

// ============================================================
// MANDADITOS SAC - Lo que el admin puede HACER (ciclo 39)
// ============================================================
// Hasta este ciclo, `/admin` eran seis GET: un tablero de instrumentos sin
// volante. Todo lo que hacía falta arreglar —un pedido atascado, un repartidor
// bloqueado, una cuenta que hay que parar— se hacía con UPDATE a mano en
// Supabase, sin registro de quién ni por qué.
//
// Cada ruta de acá exige `reason` y deja fila en `admin_audit`. Sin excepción:
// ver D5 del plan 39.

const router = Router()

router.use('/admin', requireAuth, requireRole('PLATFORM_ADMIN'))

/** Motivo obligatorio en todas las acciones. Diez caracteres descartan el "x". */
const motivo = z.string().trim().min(10).max(500)
const codigoInsignia = z.string().regex(/^[A-Z0-9_]{2,40}$/, 'Código de insignia inválido')
const insigniaNueva = z.object({
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(2).max(280),
  reason: motivo,
})

// ── Mandados ──

/**
 * Los mandados vivos, para poder mirarlos sin entrar a la base.
 *
 * Con los datos que hacen falta para decidir si hay que intervenir: cuánto
 * llevan parados, en qué estado, quién los tiene y si alguien está en custodia
 * de un encargo.
 */
router.get('/admin/orders', async (req: Request, res: Response) => {
  try {
    const { status, urgent } = z
      .object({ status: z.string().optional(), urgent: z.enum(['1', 'true']).optional() })
      .parse(req.query)

    const rows = await query(
      `SELECT o.id, o.status, o.item_description, o.delivery_fee, o.created_at,
              o.released_count,
              o.handoff_from_driver_id IS NOT NULL AS es_relevo,
              o.urgent_at, o.pickup_address, o.delivery_address,
              round(extract(epoch FROM (now() - o.created_at)) / 60) AS minutos_de_vida,
              cu.first_name || ' ' || cu.last_name AS cliente,
              du.first_name || ' ' || du.last_name AS repartidor,
              d.custody_state,
              (SELECT count(*) FROM order_bids b WHERE b.order_id = o.id) AS ofertas
         FROM orders o
         JOIN users cu ON cu.id = o.client_id
         LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
         LEFT JOIN users du ON du.id = d.driver_id
        -- Sin filtro, solo los vivos (2026-11-12): los completados salían con
        -- "Reasignar" y "Cancelar", y la lista crecía para siempre.
        WHERE (($1::text IS NULL AND o.status NOT IN ('COMPLETED_CONFIRMED', 'CANCELLED')) OR o.status = $1)
          -- Plan 93: ?urgent=1 deja solo los traspasos que esperan repartidor.
          AND (NOT $2 OR (o.urgent_at IS NOT NULL AND o.status = 'PENDING_ASSIGNMENT'))
        -- Los urgentes arriba: son los que el equipo tiene que mirar primero.
        ORDER BY (o.urgent_at IS NULL OR o.status <> 'PENDING_ASSIGNMENT'), o.urgent_at ASC, o.created_at DESC
        LIMIT 200`,
      [status ?? null, !!urgent],
    )
    res.json(rows)
  } catch (err) {
    console.error('[Admin] orders error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Plan 93: a quién se le puede asignar este mandado ahora mismo, del más
 * cercano al punto de recojo (o de traspaso) al más lejano. Es la lista que ve
 * el admin al asignar; solo aparecen los que la asignación aceptaría.
 */
router.get('/admin/orders/:id/candidates', async (req: Request, res: Response) => {
  try {
    // 2026-11-12: si ya no espera repartidor (lo tomó alguien, se canceló),
    // decirlo. Antes devolvía una lista vacía y el panel mostraba "Nadie
    // disponible", que era falso.
    const pedido = await queryOne<{ status: string; repartidor: string | null }>(
      `SELECT o.status, du.first_name || ' ' || du.last_name AS repartidor
         FROM orders o
         LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
         LEFT JOIN users du ON du.id = d.driver_id
        WHERE o.id = $1`,
      [String(req.params.id)],
    )
    if (!pedido) {
      res.status(404).json({ error: 'El mandado ya no existe.', code: 'order_gone' })
      return
    }
    if (pedido.status !== 'PENDING_ASSIGNMENT') {
      res.status(409).json({
        error: pedido.repartidor
          ? `Este mandado ya tiene repartidor: ${pedido.repartidor}.`
          : 'Este mandado ya no está esperando repartidor.',
        code: 'order_gone',
        status: pedido.status,
      })
      return
    }
    const filas = await candidatosParaPedido(String(req.params.id))
    res.json(
      filas.map((f) => ({
        driverId: f.driver_id,
        name: `${f.first_name} ${f.last_name}`.trim(),
        vehiclePlate: f.vehicle_plate,
        distanceMeters: f.distancia_m,
      })),
    )
  } catch (err) {
    console.error('[Admin] candidates error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Plan 93: asignar un mandado a un repartidor desde el panel.
 *
 * Para los traspasos que nadie tomó: el equipo coordina con un repartidor fuera
 * de la app (lo llama, le pregunta si puede) y recién entonces se lo asigna acá.
 * Se asigna a la tarifa publicada, con las mismas comprobaciones que una oferta
 * —en línea, sin otra entrega, sin bloqueo con el cliente— y por la misma
 * función que usa el cliente al elegir, así que no puede haber dos asignaciones.
 * Como todo lo que escribe el admin, exige motivo y queda en `admin_audit`.
 */
router.post('/admin/orders/:id/assign', async (req: Request, res: Response) => {
  try {
    const { driverId, reason } = z
      .object({ driverId: z.string().uuid('Elige un repartidor de la lista'), reason: motivo })
      .parse(req.body)
    const orderId = String(req.params.id)

    const r = await asignarDirecto(orderId, driverId)
    if (!r.ok) {
      const code = r.error === 'order_taken' || r.error === 'bid_gone' ? 'order_gone' : r.error
      res.status(409).json({ error: MENSAJE_NO_ELEGIBLE[code as keyof typeof MENSAJE_NO_ELEGIBLE] ?? 'No se pudo asignar', code })
      return
    }

    const snapshot = await queryOne('SELECT * FROM orders WHERE id = $1', [orderId])
    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'ORDER_ASSIGNED',
      targetType: 'ORDER',
      targetId: orderId,
      reason,
      snapshot: { ...(snapshot as object), assigned_driver_id: driverId },
    })
    await avisarAsignacion(orderId, r, 'ADMIN')

    res.json({ success: true, orderId, driverId, deliveryId: r.deliveryId, deliveryFee: r.amount })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] assign error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Cancelar un mandado desde el panel.
 *
 * Motivo `ADMIN`, que ya existe en `dim_motivos_cancelacion` desde el ciclo 38.
 * Se salta la máquina de estados a propósito: esto es justamente la salida de
 * emergencia para lo que la máquina no contempla.
 */
router.post('/admin/orders/:id/cancel', async (req: Request, res: Response) => {
  try {
    const { reason, fault } = z
      .object({
        reason: motivo,
        // Ciclo 81: de quién fue la culpa, si el pedido era de comercio y estaba
        // pagado. Decide quién absorbe el reembolso (`refunds.borne_by`).
        fault: z.enum(['MERCHANT', 'DRIVER', 'PLATFORM', 'CLIENT']).default('PLATFORM'),
      })
      .parse(req.body)
    const orderId = String(req.params.id)

    const orden = await queryOne<{ client_id: string; driver_id: string | null; pagado: boolean; order_kind: string | null }>(
      `SELECT o.client_id, d.driver_id, o.order_kind,
              (o.order_kind = 'MERCHANT' AND o.payment_status = 'paid') AS pagado
         FROM orders o
         LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
        WHERE o.id = $1`,
      [orderId],
    )
    if (!orden) {
      res.status(404).json({ error: 'Ese mandado ya no existe' })
      return
    }

    // El UPDATE con motivo va primero para que el trigger del DW lo vea; el
    // borrado, después. Mismo orden que en el ciclo 38.
    await query(
      `UPDATE orders SET status = 'CANCELLED', cancel_reason_code = 'ADMIN', cancel_notes = $2
        WHERE id = $1`,
      [orderId, reason],
    )

    const snapshot = await queryOne('SELECT * FROM orders WHERE id = $1', [orderId])
    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'ORDER_CANCELLED',
      targetType: 'ORDER',
      targetId: orderId,
      reason,
      snapshot,
    })

    notifyUser(
      orden.client_id,
      'Tu mandado fue cancelado',
      'Lo canceló el equipo de la plataforma. Escríbenos si necesitas saber más.',
      { type: 'order_cancelled', orderId, orderKind: orden.order_kind ?? 'ERRAND' },
    ).catch(() => {})
    if (orden.driver_id) {
      notifyUser(
        orden.driver_id,
        'Mandado cancelado',
        'El equipo canceló un mandado que tenías asignado.',
        { type: 'order_cancelled', orderId, orderKind: orden.order_kind ?? 'ERRAND' },
      ).catch(() => {})
    }

    getIo().to(`order:${orderId}`).emit('order:cancelled', { orderId, reason: 'ADMIN' })
    getIo().to(`order:${orderId}`).emit('order:deleted', { orderId })
    getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId })
    await borrarPedidoSiNoTieneDinero(orderId)

    // Ciclo 81: cancelar comida pagada la devuelve. Si el reembolso falla queda
    // FAILED en `refunds` y se reintenta desde /admin/refunds.
    let reembolso: Awaited<ReturnType<typeof reembolsarComida>> | null = null
    if (orden.pagado) {
      reembolso = await reembolsarComida({
        orderId,
        kind: 'TOTAL',
        reason: 'ADMIN',
        notes: reason,
        fault,
        requestedBy: req.user!.userId,
      })
    }

    res.json({ success: true, refund: reembolso?.ok ? reembolso.reembolso : null })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] cancel error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Quitarle el mandado a un repartidor sin cancelarlo.
 *
 * Reusa `releaseDelivery` entera —con su advisory lock y su auditoría— porque
 * es exactamente lo mismo que hace el barrido cuando alguien deja de reportar.
 * La diferencia es quién lo decide.
 */
router.post('/admin/orders/:id/release', async (req: Request, res: Response) => {
  try {
    const { reason } = z.object({ reason: motivo }).parse(req.body)
    const orderId = String(req.params.id)

    const resultado = await releaseDelivery({
      orderId,
      reason: 'ADMIN',
      notes: reason,
      trigger: 'sweep',
      maxReleases: MAX_ORDER_RELEASES,
      reasonAlAgotar: 'ADMIN',
    })
    if (!resultado.ok) {
      res.status(409).json({ error: 'Ese mandado no tiene repartidor asignado' })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'ORDER_RELEASED',
      targetType: 'ORDER',
      targetId: orderId,
      reason,
      snapshot: resultado.order,
    })

    if (resultado.clientId) {
      notifyUser(
        resultado.clientId,
        'Buscando otro repartidor',
        'Reasignamos tu mandado. Sigue en pie.',
        { type: 'order_released', orderId },
      ).catch(() => {})
    }
    if (resultado.driverId) {
      notifyUser(
        resultado.driverId,
        'Se te retiró un mandado',
        'El equipo lo reasignó. Ya puedes tomar otros.',
        { type: 'order_released', orderId },
      ).catch(() => {})
    }
    getIo().to(`order:${orderId}`).emit('order:released', {
      orderId,
      reason: 'ADMIN',
      isHandoff: Boolean(resultado.esRelevo),
      releasedCount: resultado.order?.released_count ?? 0,
    })

    res.json({ success: true, agotado: resultado.agotado ?? false })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] release error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Personas ──

router.get('/admin/users', async (req: Request, res: Response) => {
  try {
    const { role, status, q } = z
      .object({ role: z.string().optional(), status: z.string().optional(), q: z.string().trim().max(100).optional() })
      .parse(req.query)

    const rows = await query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.role, u.is_driver,
              u.account_status, u.suspended_reason, u.suspended_at, u.suspended_until,
              u.created_at, u.vehicle_plate,
              -- Ciclo 85: con invited_at y sin activated_at, la invitación
              -- está pendiente y el panel puede mandar un enlace nuevo.
              u.invited_at, u.activated_at,
              COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                      'code', bc.code, 'title', bc.title, 'description', bc.description)
                                      ORDER BY ub.granted_at)
                          FROM user_badges ub
                          JOIN badge_catalog bc ON bc.id = ub.badge_id
                         WHERE ub.user_id = u.id AND ub.revoked_at IS NULL), '[]'::jsonb) AS badges,
              -- El peso de abandonos de las últimas 24 h, que es lo que decide
              -- si puede ofertar. Sin esto, el panel muestra el total histórico
              -- —que solo crece— y no dice nada sobre cómo va hoy.
              COALESCE((SELECT ab.peso FROM v_abandonos_por_repartidor ab
                         WHERE ab.driver_id = u.id), 0) AS peso_abandonos,
              (SELECT count(*) FROM deliveries d
                 JOIN orders o ON o.id = d.order_id
                WHERE d.driver_id = u.id AND o.status = 'COMPLETED_CONFIRMED'
                  AND d.released_at IS NULL) AS entregas,
              (SELECT count(*) FROM deliveries d
                WHERE d.driver_id = u.id AND d.release_reason IS NOT NULL) AS abandonos,
              (SELECT round(avg(r.rating), 1) FROM driver_reviews r WHERE r.driver_id = u.id) AS calificacion
         FROM users u
        -- Ciclo 89: "repartidores" es quien ES repartidor (is_driver), esté
        -- en el modo que esté; si no, desaparece del filtro mientras pide algo.
        -- Y "clientes" son los que no lo son.
        WHERE ($1::text IS NULL
               OR ($1 = 'DRIVER' AND u.is_driver)
               OR ($1 = 'CLIENT' AND u.role = 'CLIENT' AND NOT u.is_driver)
               OR ($1 NOT IN ('DRIVER', 'CLIENT') AND u.role = $1))
          AND ($2::text IS NULL OR u.account_status = $2)
          AND ($3::text IS NULL OR position(lower($3) in lower(concat_ws(' ', u.first_name, u.last_name, u.email))) > 0)
        ORDER BY u.created_at DESC
        LIMIT 200`,
      [role ?? null, status ?? null, q || null],
    )
    res.json(rows)
  } catch (err) {
    console.error('[Admin] users error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Insignias que el admin puede configurar y otorgar. */
router.get('/admin/badges', async (_req: Request, res: Response) => {
  try {
    const badges = await query(
      `SELECT id, code, title, description, created_at
         FROM badge_catalog
        ORDER BY created_at, title`,
    )
    res.json(badges)
  } catch (err) {
    console.error('[Admin] badge catalog error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Crear una insignia configurable; el código se deriva del nombre. */
router.post('/admin/badges', async (req: Request, res: Response) => {
  try {
    const { title, description, reason } = insigniaNueva.parse(req.body)
    const code = title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40)
    if (code.length < 2) {
      res.status(400).json({ error: 'El nombre debe tener al menos dos letras o números.' })
      return
    }

    const creada = await withTransaction(async (client) => {
      const insertada = await client.query<{ id: string; code: string; title: string; description: string; created_at: Date }>(
        `INSERT INTO badge_catalog (code, title, description, created_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING
         RETURNING id, code, title, description, created_at`,
        [code, title, description, req.user!.userId],
      )
      const badge = insertada.rows[0]
      if (!badge) return null

      await auditarAdmin({
        adminId: req.user!.userId,
        action: 'BADGE_CREATED',
        targetType: 'BADGE',
        targetId: badge.id,
        reason,
        snapshot: { code, title, description },
      }, client)
      return badge
    })

    if (!creada) {
      res.status(409).json({ error: 'Ya existe una insignia con ese nombre.', code: 'badge_already_exists' })
      return
    }
    res.status(201).json(creada)
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] badge create error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Otorgar insignias. Queda la acción y su motivo en la misma transacción. */
router.post('/admin/users/:id/badges', async (req: Request, res: Response) => {
  try {
    const { badgeCode, reason } = z.object({ badgeCode: codigoInsignia, reason: motivo }).parse(req.body)
    const userId = String(req.params.id)
    const usuario = await queryOne<{ id: string }>(
      'SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL',
      [userId],
    )
    if (!usuario) {
      res.status(404).json({ error: 'Ese usuario no existe' })
      return
    }
    const badge = await queryOne<{ id: string; code: string; title: string }>(
      'SELECT id, code, title FROM badge_catalog WHERE code = $1',
      [badgeCode],
    )
    if (!badge) {
      res.status(404).json({ error: 'Esa insignia no existe.' })
      return
    }

    const otorgada = await withTransaction(async (client) => {
      const insertada = await client.query(
        `INSERT INTO user_badges (user_id, badge_id, granted_by, reason)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, badge_id) WHERE revoked_at IS NULL DO NOTHING
         RETURNING id`,
        [userId, badge.id, req.user!.userId, reason],
      )
      if (insertada.rowCount === 0) return false

      await auditarAdmin({
        adminId: req.user!.userId,
        action: 'USER_BADGE_GRANTED',
        targetType: 'USER',
        targetId: userId,
        reason,
        snapshot: { badgeCode: badge.code, title: badge.title },
      }, client)
      return true
    })

    if (!otorgada) {
      res.status(409).json({ error: 'La persona ya tiene esta insignia activa.', code: 'badge_already_granted' })
      return
    }
    res.json({ success: true, badgeCode })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] badge grant error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Revocar sin borrar el historial original ni la razón del otorgamiento. */
router.delete('/admin/users/:id/badges/:badge', async (req: Request, res: Response) => {
  try {
    const { badgeCode, reason } = z.object({ badgeCode: codigoInsignia, reason: motivo }).parse({
      badgeCode: req.params.badge,
      reason: req.body?.reason,
    })
    const userId = String(req.params.id)
    const usuario = await queryOne<{ id: string }>(
      'SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL',
      [userId],
    )
    if (!usuario) {
      res.status(404).json({ error: 'Ese usuario no existe' })
      return
    }
    const badge = await queryOne<{ id: string; code: string; title: string }>(
      'SELECT id, code, title FROM badge_catalog WHERE code = $1',
      [badgeCode],
    )
    if (!badge) {
      res.status(404).json({ error: 'Esa insignia no existe.' })
      return
    }

    const revocada = await withTransaction(async (client) => {
      const actualizada = await client.query(
        `UPDATE user_badges SET revoked_at = now(), revoked_by = $3
          WHERE user_id = $1 AND badge_id = $2 AND revoked_at IS NULL
          RETURNING id`,
        [userId, badge.id, req.user!.userId],
      )
      if (actualizada.rowCount === 0) return false

      await auditarAdmin({
        adminId: req.user!.userId,
        action: 'USER_BADGE_REVOKED',
        targetType: 'USER',
        targetId: userId,
        reason,
        snapshot: { badgeCode: badge.code, title: badge.title },
      }, client)
      return true
    })

    if (!revocada) {
      res.status(409).json({ error: 'La persona no tiene esta insignia activa.', code: 'badge_not_granted' })
      return
    }
    res.json({ success: true, badgeCode })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] badge revoke error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Suspender una cuenta.
 *
 * `token_version + 1` es lo que la corta de verdad: es el mecanismo que el
 * ciclo 31 construyó para el reseteo de contraseña, y sin él el suspendido
 * seguiría operando los siete días que dura su JWT.
 *
 * Desde el ciclo 43 hay que decir POR CUÁNTO. Antes solo existía la indefinida,
 * y siendo la única pena disponible resultaba desproporcionada para casi todo:
 * lo que pasaba en la práctica es que las faltas leves no se sancionaban.
 */
router.post('/admin/users/:id/suspend', async (req: Request, res: Response) => {
  try {
    const { reason, duration } = z
      .object({
        reason: motivo,
        // Sin valor por defecto a propósito: la pena más dura no puede ser lo
        // que sale por omitir un campo. El admin elige siempre.
        duration: z.enum(
          Object.keys(SUSPENSION_PRESETS) as [SuspensionPreset, ...SuspensionPreset[]],
        ),
      })
      .parse(req.body)
    const userId = String(req.params.id)
    const hasta = vencimientoSuspension(duration)

    if (userId === req.user!.userId) {
      res.status(409).json({ error: 'No puedes suspenderte a ti mismo' })
      return
    }

    const usuario = await queryOne<{ role: string; account_status: string }>(
      'SELECT role, account_status FROM users WHERE id = $1',
      [userId],
    )
    if (!usuario) {
      res.status(404).json({ error: 'Ese usuario no existe' })
      return
    }
    // Dejar sin admins a la plataforma es un error del que no se sale desde la
    // propia plataforma: habría que entrar a la base a mano.
    if (usuario.role === 'PLATFORM_ADMIN') {
      res.status(409).json({ error: 'No se puede suspender a otro administrador' })
      return
    }

    await query(
      `UPDATE users
          SET account_status = 'SUSPENDED',
              suspended_reason = $2,
              suspended_at = now(),
              suspended_by = $3,
              suspended_until = $4,
              token_version = token_version + 1
        WHERE id = $1`,
      [userId, reason, req.user!.userId, hasta],
    )

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'USER_SUSPENDED',
      targetType: 'USER',
      targetId: userId,
      // La duración va dentro del motivo auditado y no en una columna nueva: es
      // parte de la decisión, y `admin_audit.reason` es lo que se lee cuando hay
      // que reconstruir qué se decidió.
      reason: `[${SUSPENSION_LABELS[duration]}] ${reason}`,
      snapshot: usuario,
    })

    // Al sancionado se le dice cuánto dura, nunca el motivo que escribió el
    // admin: ese texto es una nota interna y no está redactado para él.
    notifyUser(
      userId,
      'Tu cuenta quedó suspendida',
      hasta
        ? `No podrás usar la app hasta el ${hasta.toLocaleDateString('es-PE', {
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
          })}.`
        : 'Escríbenos si crees que fue un error.',
      { type: 'account_suspended', suspendedUntil: hasta?.toISOString() ?? null },
    ).catch(() => {})

    // Si tenía un mandado en curso, hay que soltarlo: si no, queda asignado a
    // alguien que ya no puede ni abrir la app.
    const activo = await queryOne<{ order_id: string }>(
      `SELECT d.order_id FROM deliveries d
         JOIN orders o ON o.id = d.order_id
        WHERE d.driver_id = $1 AND d.released_at IS NULL
          AND o.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT')`,
      [userId],
    )
    if (activo) {
      await releaseDelivery({
        orderId: activo.order_id,
        reason: 'ADMIN',
        notes: `Cuenta suspendida: ${reason}`,
        trigger: 'sweep',
        maxReleases: MAX_ORDER_RELEASES,
        reasonAlAgotar: 'ADMIN',
      }).catch((err) => console.error('[Admin] no se pudo soltar su mandado:', err))
    }

    res.json({
      success: true,
      mandadoLiberado: Boolean(activo),
      suspendedUntil: hasta?.toISOString() ?? null,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] suspend error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/admin/users/:id/restore', async (req: Request, res: Response) => {
  try {
    const { reason } = z.object({ reason: motivo }).parse(req.body)
    const userId = String(req.params.id)

    // `suspended_until` también se limpia. No es cosmético: el CHECK
    // `users_suspension_coherente` del ciclo 43 impide que una cuenta activa
    // conserve fecha de fin, así que olvidarlo acá haría fallar la restauración
    // entera de quien tuviera una suspensión temporal.
    const filas = await query<{ id: string }>(
      `UPDATE users
          SET account_status = 'ACTIVE', suspended_reason = NULL,
              suspended_at = NULL, suspended_by = NULL, suspended_until = NULL
        WHERE id = $1
        RETURNING id`,
      [userId],
    )
    if (filas.length === 0) {
      res.status(404).json({ error: 'Ese usuario no existe' })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'USER_RESTORED',
      targetType: 'USER',
      targetId: userId,
      reason,
    })

    // No se baja `token_version`: eso reviviría sesiones viejas, incluida la que
    // motivó la suspensión. Tiene que volver a iniciar sesión.
    notifyUser(
      userId,
      'Tu cuenta está activa otra vez',
      'Vuelve a iniciar sesión para seguir trabajando.',
      { type: 'account_restored' },
    ).catch(() => {})

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] restore error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * El historial de incidentes de un repartidor.
 *
 * Es lo que da sentido al ciclo 38: desde entonces se guarda cada abandono con
 * el texto que escribió, y no había forma de mirarlo. Sin esta vista, decidir
 * si alguien abandona sistemáticamente o tuvo un mal día era imposible.
 */
router.get('/admin/drivers/:id/incidents', async (req: Request, res: Response) => {
  try {
    const driverId = String(req.params.id)

    const incidentes = await query(
      `SELECT d.release_reason, d.release_notes, d.released_at, d.custody_state,
              o.item_description
         FROM deliveries d
         LEFT JOIN orders o ON o.id = d.order_id
        WHERE d.driver_id = $1 AND d.released_at IS NOT NULL
        ORDER BY d.released_at DESC
        LIMIT 100`,
      [driverId],
    )

    // Los mandados cancelados se borran (ciclo 18), así que lo único que queda
    // de ellos es la auditoría.
    const auditoria = await query(
      `SELECT action, reason_code, reason_notes, created_at
         FROM order_audit
        WHERE driver_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [driverId],
    )

    const resumen = await queryOne(
      `SELECT
         (SELECT count(*) FROM deliveries d JOIN orders o ON o.id = d.order_id
           WHERE d.driver_id = $1 AND o.status = 'COMPLETED_CONFIRMED'
             AND d.released_at IS NULL) AS completados,
         (SELECT count(*) FROM deliveries d
           WHERE d.driver_id = $1 AND d.release_reason IS NOT NULL) AS abandonos,
         (SELECT count(*) FROM deliveries d
           WHERE d.driver_id = $1 AND d.custody_state = 'PENDING_HANDOFF') AS custodias_abiertas`,
      [driverId],
    )

    res.json({ resumen, incidentes, auditoria })
  } catch (err) {
    console.error('[Admin] incidents error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Alta de repartidores (ciclo 85) ──
//
// El registro público es solo para clientes. Un repartidor lo da de alta el
// admin, y la persona crea su contraseña con un enlace: el admin nunca la
// conoce. Ver `plan/85-alta-repartidores.md`.

const altaRepartidorSchema = z.object({
  firstName: z.string().trim().min(1, 'Falta el nombre').max(100),
  lastName: z.string().trim().min(1, 'Falta el apellido').max(100),
  email: z.string().trim().toLowerCase().pipe(z.string().email('Ese correo no es válido').max(255)),
  phone: z.string().trim().min(6, 'Falta el teléfono').max(20),
  vehiclePlate: z.string().trim().max(20).optional(),
  reason: motivo,
})

/** Base de los enlaces: `APP_URL`, o el host por el que entró el admin. */
function baseEnlaces(req: Request): string {
  return process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`
}

/**
 * Crea el enlace de invitación y manda el correo.
 *
 * El token es una credencial: va al correo y a la respuesta del panel —para
 * compartirlo por otro medio—, nunca a la auditoría. `createResetToken` borra
 * los enlaces sin usar de la cuenta, así que uno nuevo mata el anterior.
 */
async function emitirInvitacion(
  req: Request,
  u: { id: string; email: string; first_name: string },
): Promise<{ link: string; expiresAt: string; emailSent: boolean }> {
  const { token, expiresAt } = await createResetToken(u.id, INVITE_TTL_MS)
  const link = enlaceActivacion(baseEnlaces(req), token)
  const emailSent = await sendDriverInvitationEmail({
    to: u.email,
    firstName: u.first_name,
    link,
    expiresAt,
  })
  return { link, expiresAt: expiresAt.toISOString(), emailSent }
}

/**
 * Dar de alta un repartidor.
 *
 * Nace con una contraseña que nadie conoce (bcrypt de 32 bytes al azar), así
 * que no puede entrar hasta usar el enlace. `terms_version` queda vacío: la
 * compuerta del ciclo 72 le pide aceptar sus términos al primer ingreso. Y con
 * la revisión encendida nace en `PENDING_REVIEW`, como cualquier repartidor.
 */
router.post('/admin/drivers', async (req: Request, res: Response) => {
  const parsed = altaRepartidorSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }
  const data = parsed.data

  try {
    // Al admin no hay nada que ocultarle: decir que el correo existe no es
    // enumeración.
    const existente = await queryOne<{ id: string; role: string; is_driver: boolean; nombre: string }>(
      `SELECT id, role, is_driver, first_name || ' ' || last_name AS nombre
         FROM users WHERE lower(email) = $1 AND deleted_at IS NULL`,
      [data.email],
    )
    // Ciclo 89: si es un cliente, no hace falta otra cuenta: el panel ofrece
    // habilitarlo con la suya (POST /admin/users/:id/enable-driver).
    if (existente && existente.role === 'CLIENT' && !existente.is_driver) {
      res.status(409).json({
        error: `Ese correo es de un cliente (${existente.nombre}). Puedes habilitarlo como repartidor con su misma cuenta.`,
        code: 'cuenta_cliente',
        userId: existente.id,
        nombre: existente.nombre,
      })
      return
    }
    if (existente) {
      res.status(409).json({ error: 'Ya hay una cuenta con ese correo', code: 'email_taken' })
      return
    }

    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12)
    const accountStatus = estadoInicial('DRIVER')

    const creado = await withTransaction(async (client) => {
      const fila = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, role, is_driver,
                            vehicle_plate, account_status, invited_by, invited_at)
         VALUES ($1, $2, $3, $4, $5, 'DRIVER', true, $6, $7, $8, now())
         RETURNING id`,
        [data.email, passwordHash, data.firstName, data.lastName, data.phone,
         data.vehiclePlate || null, accountStatus, req.user!.userId],
      )
      const id = fila.rows[0].id
      await auditarAdmin(
        {
          adminId: req.user!.userId,
          action: 'DRIVER_CREATED',
          targetType: 'USER',
          targetId: id,
          reason: data.reason,
          snapshot: {
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone,
            vehiclePlate: data.vehiclePlate ?? null,
            accountStatus,
          },
        },
        client,
      )
      return id
    })

    const invitation = await emitirInvitacion(req, {
      id: creado,
      email: data.email,
      first_name: data.firstName,
    })
    res.status(201).json({ userId: creado, accountStatus, invitation })
  } catch (err) {
    // Dos altas del mismo correo a la vez: la segunda choca con el UNIQUE.
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Ya hay una cuenta con ese correo', code: 'email_taken' })
      return
    }
    console.error('[Admin] alta de repartidor error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Un enlace nuevo para una invitación pendiente.
 *
 * SOLO pendiente: si el panel pudiera pedirlo siempre, cualquier admin podría
 * fijar la contraseña de un repartidor activo y entrar como él. Ya activa, la
 * cuenta se recupera con "olvidé mi contraseña", que va a su propio correo.
 */
router.post('/admin/drivers/:id/invitation', async (req: Request, res: Response) => {
  const parsed = z.object({ reason: motivo }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }

  try {
    const u = await queryOne<{
      id: string
      email: string
      first_name: string
      invited_at: Date | null
      activated_at: Date | null
    }>(
      `SELECT id, email, first_name, invited_at, activated_at
         FROM users
        WHERE id = $1 AND is_driver AND deleted_at IS NULL`,
      [String(req.params.id)],
    )
    if (!u) {
      res.status(404).json({ error: 'Repartidor no encontrado' })
      return
    }
    if (!u.invited_at) {
      res.status(409).json({
        error: 'Esta cuenta no la creó el panel: se recupera con "¿Olvidaste tu contraseña?"',
        code: 'not_invited',
      })
      return
    }
    if (u.activated_at) {
      res.status(409).json({
        error: 'Ya creó su contraseña. Si la olvidó, que use "¿Olvidaste tu contraseña?" en la app',
        code: 'already_active',
      })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'DRIVER_INVITE_RENEWED',
      targetType: 'USER',
      targetId: u.id,
      reason: parsed.data.reason,
    })
    res.json({ invitation: await emitirInvitacion(req, u) })
  } catch (err) {
    console.error('[Admin] renovar invitación error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Habilitar como repartidor a un cliente que ya tiene cuenta (ciclo 89).
 *
 * Conserva su contraseña, su historial y sus datos: no hay invitación porque
 * ya sabe entrar. Sigue en modo cliente; pasa a repartir con el botón de su
 * perfil (`POST /auth/switch-role`). Con la revisión encendida queda en
 * `PENDING_REVIEW`, que en modo cliente no le cambia nada: solo le impide
 * ponerse en línea hasta que se aprueben sus documentos, como a cualquier
 * repartidor nuevo.
 */
const habilitarSchema = z.object({
  reason: motivo,
  vehiclePlate: z.string().trim().max(20).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
})

router.post('/admin/users/:id/enable-driver', async (req: Request, res: Response) => {
  const parsed = habilitarSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }
  const data = parsed.data
  const userId = String(req.params.id)

  try {
    const habilitado = await withTransaction(async (client) => {
      const { rows } = await client.query<{
        role: string
        is_driver: boolean
        account_status: string
        first_name: string
        email: string
      }>(
        `SELECT role, is_driver, account_status, first_name, email
           FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [userId],
      )
      const u = rows[0]
      if (!u) return { status: 404, body: { error: 'Usuario no encontrado' } }
      if (u.is_driver) {
        return { status: 409, body: { error: 'Ya es repartidor', code: 'already_driver' } }
      }
      if (u.role !== 'CLIENT') {
        return { status: 409, body: { error: 'Solo una cuenta de cliente se puede habilitar como repartidor', code: 'not_client' } }
      }

      // Una suspensión no se levanta por habilitarlo: se respeta tal cual.
      const estado = u.account_status === 'SUSPENDED' ? 'SUSPENDED' : estadoInicial('DRIVER')
      await client.query(
        `UPDATE users
            SET is_driver = true,
                vehicle_plate = COALESCE($2, vehicle_plate),
                phone = COALESCE($3, phone),
                account_status = $4
          WHERE id = $1`,
        [userId, data.vehiclePlate || null, data.phone || null, estado],
      )
      await auditarAdmin(
        {
          adminId: req.user!.userId,
          action: 'DRIVER_ENABLED',
          targetType: 'USER',
          targetId: userId,
          reason: data.reason,
          snapshot: { email: u.email, vehiclePlate: data.vehiclePlate ?? null, accountStatus: estado },
        },
        client,
      )
      return { status: 200, body: { userId, accountStatus: estado }, nombre: u.first_name }
    })

    if (habilitado.status === 200) {
      notifyUser(
        userId,
        'Ya puedes repartir',
        'Tu cuenta quedó habilitada como repartidor. Cambia a modo repartidor desde tu perfil.',
        { type: 'driver_enabled' },
      ).catch(() => {})
    }
    res.status(habilitado.status).json(habilitado.body)
  } catch (err) {
    console.error('[Admin] habilitar repartidor error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ============================================================
// Reembolsos de comida (ciclo 81)
// ============================================================
// Cancelar un pedido pagado ya reembolsa solo. Esto es para lo demás: ver los
// que fallaron y reintentarlos, y devolver una PARTE (faltó un producto, llegó
// otro). Todo con motivo y en `admin_audit`, como el resto del panel.

router.get('/admin/refunds', async (req: Request, res: Response) => {
  try {
    const estado = z.enum(['PENDING', 'SENT', 'DONE', 'FAILED']).optional().parse(req.query.status)
    res.json({ refunds: await listarReembolsos(estado) })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Estado inválido' })
      return
    }
    console.error('[Admin] refunds:', err)
    res.status(500).json({ error: 'No se pudieron listar los reembolsos' })
  }
})

router.post('/admin/refunds/:id/retry', async (req: Request, res: Response) => {
  try {
    const { reason } = z.object({ reason: motivo }).parse(req.body)
    const fila = await reintentarReembolso(String(req.params.id), req.user!.userId)
    if (!fila) {
      res.status(409).json({ error: 'Ese reembolso no está fallido' })
      return
    }
    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'REFUND_RETRIED',
      targetType: 'ORDER',
      targetId: fila.order_id,
      reason,
      snapshot: fila,
    })
    res.json({ refund: fila })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] retry refund:', err)
    res.status(500).json({ error: 'No se pudo reintentar' })
  }
})

router.post('/admin/orders/:id/refunds', async (req: Request, res: Response) => {
  try {
    const datos = z
      .object({
        kind: z.enum(['TOTAL', 'PARCIAL']),
        amount: z.number().positive().max(100_000).optional(),
        // Un parcial por motivo (índice único de `refunds`).
        motive: z.enum(['FALTANTE', 'PRODUCTO_EQUIVOCADO', 'CALIDAD', 'OTRO']).default('OTRO'),
        fault: z.enum(['MERCHANT', 'DRIVER', 'PLATFORM', 'CLIENT']),
        reason: motivo,
      })
      .refine((d) => d.kind === 'TOTAL' || d.amount !== undefined, {
        message: 'Un reembolso parcial necesita el monto',
      })
      .parse(req.body)
    const orderId = String(req.params.id)

    const r = await reembolsarComida({
      orderId,
      kind: datos.kind,
      amount: datos.amount,
      reason: datos.kind === 'TOTAL' ? 'ADMIN' : datos.motive,
      notes: datos.reason,
      fault: datos.fault,
      requestedBy: req.user!.userId,
    })
    if (!r.ok) {
      const textos = {
        sin_cobro: 'Ese pedido no tiene un cobro de Mercado Pago que devolver.',
        monto_invalido: 'El monto supera lo que queda por devolver.',
        ya_reembolsado: 'Ya hay un reembolso así para este pedido.',
      }
      res.status(409).json({ error: textos[r.motivo], code: r.motivo })
      return
    }
    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'REFUND_REQUESTED',
      targetType: 'ORDER',
      targetId: orderId,
      reason: datos.reason,
      snapshot: r.reembolso,
    })
    res.status(201).json({ refund: r.reembolso })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Admin] refund:', err)
    res.status(500).json({ error: 'No se pudo registrar el reembolso' })
  }
})

export default router
