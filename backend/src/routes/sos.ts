import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { contactosSos, regionDe, SERVICIOS_SOS } from '../config/sos'
import { notifyAdmins } from '../services/notifications'

// ============================================================
// Botón SOS (2026-11-09)
// ============================================================
// Los números salen de `config/sos.ts` según dónde está la persona. Marcar lo
// hace el teléfono; acá solo se registra y se avisa al equipo.

const router = Router()

const coordenadas = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
})

router.get('/sos/contactos', requireAuth, (req: Request, res: Response) => {
  // Sin ubicación se devuelven los nacionales: mejor eso que nada.
  const pos = coordenadas.safeParse(req.query)
  const region = pos.success ? regionDe(pos.data.lat, pos.data.lng) : null
  res.json({
    region: region ? { id: region.id, nombre: region.nombre } : null,
    contactos: contactosSos(region),
  })
})

const SERVICIOS: [string, ...string[]] = ['SOPORTE', ...SERVICIOS_SOS.map((s) => s.id)]

router.post('/orders/:id/sos', requireAuth, async (req: Request, res: Response) => {
  try {
    const body = z
      .object({
        servicio: z.enum(SERVICIOS),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .parse(req.body)

    // Solo quien está en el mandado: el cliente o el repartidor asignado.
    const pedido = await queryOne<{ client_id: string; driver_id: string | null; item_description: string | null }>(
      `SELECT o.client_id, d.driver_id, o.item_description
         FROM orders o
         LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
        WHERE o.id = $1`,
      [req.params.id],
    )
    const userId = req.user!.userId
    if (!pedido || (pedido.client_id !== userId && pedido.driver_id !== userId)) {
      res.status(404).json({ error: 'Pedido no encontrado' })
      return
    }
    const rol = pedido.driver_id === userId ? 'DRIVER' : 'CLIENT'
    const region = body.lat != null && body.lng != null ? regionDe(body.lat, body.lng) : null

    await query(
      `INSERT INTO sos_alertas (user_id, order_id, rol, servicio, region, lat, lng)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, req.params.id, rol, body.servicio, region?.id ?? null, body.lat ?? null, body.lng ?? null],
    )

    const quien = rol === 'DRIVER' ? 'Un repartidor' : 'Un cliente'
    const servicio = SERVICIOS_SOS.find((s) => s.id === body.servicio)?.etiqueta ?? 'Soporte'
    notifyAdmins(
      'SOS en un mandado',
      `${quien} llamó a ${servicio}${region ? ` en ${region.nombre}` : ''}. Revisa el mandado.`,
      { type: 'sos', orderId: req.params.id },
    ).catch(() => {})
    console.warn(`[SOS] ${rol} ${userId} → ${body.servicio} en pedido ${req.params.id}`)

    res.status(201).json({ ok: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[SOS] error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
