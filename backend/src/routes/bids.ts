import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { bidLimiter } from '../middleware/rateLimit'
import { notifyUser } from '../services/notifications'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { hayBloqueo } from '../services/blocks'
import {
  puedeOfertar,
  mensajeDeBloqueoDriver,
  registrarSancion,
} from '../services/driverLimits'
import {
  acceptBid,
  getBid,
  listBids,
  listMyBids,
  placeBid,
  withdrawBid,
  rejectBid,
  type PlaceBidError,
} from '../services/bids'

// ============================================================
// MANDADITOS SAC - Ofertas (ciclo 27)
// ============================================================
// Reemplaza a `POST /orders/:id/accept`, que asignaba en el acto al primero que
// tocaba el botón. Ahora el repartidor ofrece un precio y el cliente elige.
//
// Aceptar una oferta es el ÚNICO punto de asignación del sistema: el camino que
// no existe no se puede saltar.

const router = Router()

/** Mensajes de rechazo al ofertar. El repartidor tiene que saber qué arreglar. */
const PLACE_BID_MESSAGES: Record<PlaceBidError, { status: number; error: string }> = {
  order_gone: { status: 409, error: 'Este mandado ya no está disponible' },
  own_order: { status: 403, error: 'No puedes ofertar por un mandado tuyo' },
  driver_offline: { status: 409, error: 'Actívate y espera a que tomemos tu ubicación para ofertar' },
  driver_busy: { status: 409, error: 'Termina tu entrega en curso antes de ofertar por otra' },
  amount_low: { status: 400, error: 'La oferta está por debajo del mínimo' },
  amount_high: { status: 400, error: 'La oferta está muy por encima de lo que pide el cliente' },
  duplicate: { status: 409, error: 'Ya tienes una oferta en este mandado' },
}

router.post('/orders/:id/bids', requireAuth, requireRole('DRIVER'), bidLimiter, async (req: Request, res: Response) => {
  try {
    // `.finite()` no es cosmético: `z.number()` acepta `Infinity`, y aunque el
    // rango lo rechazaría después, un `Infinity` llegaría a `roundFee` y a la
    // consulta como `NaN`.
    const { amount } = z.object({ amount: z.number().finite().positive() }).parse(req.body)

    // El cooldown por abandonos va ANTES de `placeBid` y no dentro: `placeBid`
    // decide sobre este mandado —si sigue vivo, si el importe cabe—, y esto es
    // sobre la persona. Mezclarlos haría que el motivo del rechazo dependiera
    // del mandado que casualmente estuviera mirando.
    const limite = await puedeOfertar(req.user!.userId)
    if (!limite.ok) {
      // 429 y `code`, igual que el freno del cliente en `POST /orders`: la app
      // ya sabe leer `retryAfterMinutes` de esa forma.
      await registrarSancion({
        userId: req.user!.userId,
        kind: 'ABANDON_COOLDOWN',
        waitMinutes: limite.esperaMinutos ?? 0,
        strikes: limite.peso,
        detail: `Intentó ofertar en el mandado ${req.params.id}`,
      })
      res.status(429).json({
        error: mensajeDeBloqueoDriver(limite),
        code: limite.motivo,
        retryAfterMinutes: limite.esperaMinutos,
      })
      return
    }

    // Ciclo 79: con un bloqueo de por medio no se ofertan. La lista ya no se
    // lo muestra, pero un anuncio viejo o una notificación todavía podían
    // traerlo hasta acá.
    const orden = await queryOne<{ client_id: string }>(
      'SELECT client_id FROM orders WHERE id = $1',
      [String(req.params.id)],
    )
    if (orden && (await hayBloqueo(req.user!.userId, orden.client_id))) {
      res.status(403).json({ error: 'No puedes ofertar en este mandado.', code: 'BLOCKED' })
      return
    }

    const result = await placeBid(String(req.params.id), req.user!.userId, amount)
    if (!result.ok) {
      const { status, error } = PLACE_BID_MESSAGES[result.error]
      res.status(status).json({ error, code: result.error })
      return
    }

    // A la room del pedido: mientras no tiene dueño, ahí solo está el cliente.
    // Va la oferta entera y no solo su id para que la lista no tenga que pedirla.
    getIo().to(`order:${req.params.id}`).emit('bid:new', { bid: result.bid })

    // La push importa: el cliente puede tener la app en segundo plano mientras
    // espera, y el socket no le llega ahí.
    const order = await queryOne<{ client_id: string; order_kind: string }>(
      'SELECT client_id, order_kind FROM orders WHERE id = $1',
      [req.params.id],
    )
    if (order) {
      // "pedido" y no "mandado" cuando viene de un comercio: el cliente de
      // Courier pidió comida, y llamarlo mandado le suena a otra cosa.
      const queEs = order.order_kind === 'MERCHANT' ? 'tu pedido' : 'tu mandado'
      notifyUser(
        order.client_id,
        'Tienes una oferta',
        `${result.bid.driverName} ofrece llevar ${queEs} por S/ ${result.bid.amount.toFixed(2)}`,
        // `orderKind` viaja para que al tocar la notificación la app sepa a
        // qué seguimiento ir: el de Courier y el de mandados son pantallas
        // distintas, en ramas distintas del navegador.
        { type: 'new_bid', orderId: req.params.id, orderKind: order.order_kind },
      ).catch(() => {})
    }

    res.status(201).json(result.bid)
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Bids] place error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.delete('/orders/:id/bids/mine', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const bidId = await withdrawBid(String(req.params.id), req.user!.userId)
    if (!bidId) {
      res.status(404).json({ error: 'No tienes una oferta activa en este mandado' })
      return
    }

    getIo().to(`order:${req.params.id}`).emit('bid:gone', {
      orderId: String(req.params.id),
      bidId,
      reason: 'withdrawn',
    })

    res.json({ success: true })
  } catch (err) {
    console.error('[Bids] withdraw error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Las ofertas vivas del repartidor: la lista de disponibles las pinta al abrir. */
router.get('/bids/mine', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    res.json(await listMyBids(req.user!.userId))
  } catch (err) {
    console.error('[Bids] mine error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/:id/bids', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{ client_id: string }>(
      'SELECT client_id FROM orders WHERE id = $1',
      [req.params.id],
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    // Solo el dueño. Las ofertas de un pedido ajeno son lo que cobran otros
    // repartidores por un trabajo que no es tuyo.
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    res.json(await listBids(String(req.params.id)))
  } catch (err) {
    console.error('[Bids] list error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const ACCEPT_MESSAGES = {
  bid_gone: 'Esa oferta ya no está disponible',
  driver_busy: 'Ese repartidor acaba de tomar otro mandado',
  order_taken: 'Este mandado ya tiene repartidor',
} as const

// 2026-11-09: el cliente rechaza una oferta. Al repartidor le llega en el
// acto (`bid:rejected` con `client_rejected`) en vez de esperar a que venza.
router.post('/orders/:id/bids/:bidId/reject', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{ client_id: string }>('SELECT client_id FROM orders WHERE id = $1', [req.params.id])
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }
    const orderId = String(req.params.id)
    const bidId = String(req.params.bidId)
    const driverId = await rejectBid(orderId, bidId)
    // Ya no estaba viva (venció, la retiró, la eligieron): no es un error.
    if (!driverId) {
      res.json({ ok: true, already: true })
      return
    }
    getIo().to(`user:${driverId}`).emit('bid:rejected', { orderId, bidId, reason: 'client_rejected' })
    getIo().to(`order:${orderId}`).emit('bid:gone', { orderId, bidId, reason: 'rejected' })
    // Y por push: con la app cerrada o en otra app, el socket no llega.
    notifyUser(
      driverId,
      'El cliente rechazó tu oferta',
      'Puedes ofrecer otro precio o pasar a otro mandado.',
      { type: 'bid_rejected', orderId },
    ).catch(() => {})
    res.json({ ok: true })
  } catch (err) {
    console.error('[Bids] reject error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/orders/:id/bids/:bidId/accept', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{ client_id: string; order_kind: string; merchant_id: string | null; merchant_name: string | null }>(
      `SELECT o.client_id, o.order_kind, o.merchant_id, m.name AS merchant_name
         FROM orders o LEFT JOIN merchants m ON m.id = o.merchant_id
        WHERE o.id = $1`,
      [req.params.id],
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    // Se lee ANTES de aceptar: después de aceptar, la oferta ya no está en la
    // lista de vivas y el nombre haría falta una consulta más.
    const bid = await getBid(String(req.params.bidId))

    const result = await acceptBid(String(req.params.id), String(req.params.bidId))
    if (!result.ok) {
      res.status(409).json({ error: ACCEPT_MESSAGES[result.error], code: result.error })
      return
    }

    const timestamp = new Date().toISOString()
    const orderId = String(req.params.id)

    // Al cliente (y a él mismo en otro dispositivo): el mandado ya tiene dueño.
    getIo().to(`order:${orderId}`).emit('order:status', {
      orderId,
      status: 'ASSIGNED',
      timestamp,
    })
    // Y a los repartidores, para que salga de su lista de disponibles.
    getIo().to(DRIVERS_ROOM).emit('order:taken', { orderId })

    // Al ganador, por su room de usuario: no está en la del pedido hasta ahora.
    getIo().to(`user:${result.driverId}`).emit('bid:accepted', {
      orderId,
      bidId: String(req.params.bidId),
      amount: result.amount,
      deliveryId: result.deliveryId,
      merchantName: order.merchant_name,
    })

    // Ciclo 5 — al comercio: quién va a recoger. Solo para pedidos MERCHANT.
    if (order.order_kind === 'MERCHANT' && order.merchant_id) {
      const driver = await queryOne<{ first_name: string; last_name: string; vehicle_plate: string | null }>(
        `SELECT first_name, last_name, vehicle_plate FROM users WHERE id = $1`,
        [result.driverId],
      )
      if (driver) {
        // ETA aproximado: distancia del comercio al punto de recojo a 30 km/h.
        // La consulta del comercio ya la tenemos en el order; si pickup_lat/lng
        // están, usamos Haversine simplificado.
        const pickupRow = await queryOne<{ pickup_lat: string | null; pickup_lng: string | null }>(
          `SELECT pickup_lat, pickup_lng FROM orders WHERE id = $1`,
          [orderId],
        )
        let etaMinutes: number | null = null
        if (pickupRow?.pickup_lat && pickupRow?.pickup_lng) {
          const merchantRow = await queryOne<{ lat: string; lng: string }>(
            `SELECT lat, lng FROM merchants WHERE id = $1`,
            [order.merchant_id],
          )
          if (merchantRow) {
            const dlat = (Number(pickupRow.pickup_lat) - Number(merchantRow.lat)) * Math.PI / 180
            const dlng = (Number(pickupRow.pickup_lng) - Number(merchantRow.lng)) * Math.PI / 180
            const a = Math.sin(dlat / 2) ** 2 +
              Math.cos(Number(merchantRow.lat) * Math.PI / 180) *
              Math.cos(Number(pickupRow.pickup_lat) * Math.PI / 180) *
              Math.sin(dlng / 2) ** 2
            const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
            etaMinutes = Math.max(1, Math.round((distKm / 30) * 60))
          }
        }
        getIo().to(`merchant:${order.merchant_id}`).emit('merchant:order:driver', {
          orderId,
          merchantId: order.merchant_id,
          driverName: `${driver.first_name} ${driver.last_name.charAt(0)}.`,
          driverPlate: driver.vehicle_plate,
          etaMinutes,
        })
      }
    }
    notifyUser(
      result.driverId,
      'Te eligieron',
      order.merchant_name
        ? `El cliente aceptó tu oferta de S/ ${result.amount.toFixed(2)}. Recoge en ${order.merchant_name}.`
        : `El cliente aceptó tu oferta de S/ ${result.amount.toFixed(2)}`,
      { type: 'bid_accepted', orderId },
    ).catch(() => {})

    // A los que perdieron. Sin push: enterarse por una notificación de que no te
    // eligieron es peor que verlo en la app cuando la abras.
    for (const loser of result.rejected) {
      getIo().to(`user:${loser.driverId}`).emit('bid:rejected', {
        orderId,
        bidId: loser.bidId,
        reason: 'other_driver',
      })
      // Y a la room del pedido, para que la fila salga de la lista del cliente
      // sin esperar a que la vuelva a pedir.
      getIo().to(`order:${orderId}`).emit('bid:gone', {
        orderId,
        bidId: loser.bidId,
        reason: 'rejected',
      })
    }

    // Y a los clientes de los mandados donde el ganador tenía ofertas vivas: esa
    // fila desaparece de su lista porque el repartidor ya está ocupado.
    for (const gone of result.withdrawn) {
      getIo().to(`order:${gone.orderId}`).emit('bid:gone', {
        orderId: gone.orderId,
        bidId: gone.bidId,
        reason: 'withdrawn',
      })
      // Al propio ganador también: su lista de disponibles seguiría mostrando
      // esas ofertas como vivas, con el cronómetro corriendo, hasta que volviera
      // a la pantalla y las recargara.
      getIo().to(`user:${result.driverId}`).emit('bid:rejected', {
        orderId: gone.orderId,
        bidId: gone.bidId,
        reason: 'busy',
      })
    }

    res.json({
      orderId,
      deliveryId: result.deliveryId,
      driverName: bid?.driverName ?? null,
      deliveryFee: result.amount,
    })
  } catch (err) {
    console.error('[Bids] accept error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
