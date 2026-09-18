import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { notifyUser, notifyUsers } from '../services/notifications'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { releaseDelivery } from '../services/orderRelease'
import { mapOrder } from '../services/orderMapper'
import { canDriverRelease, tieneEncargoEnMano } from '../config/orderStatus'
import {
  DRIVER_RELEASE_REASONS,
  DRIVER_CANCEL_NOTES_MIN,
  DRIVER_CANCEL_NOTES_MAX,
  MAX_ORDER_RELEASES,
} from '../config/orderLifetime'
import {
  DELIVERY_CODE_TTL_MINUTES,
  generateDeliveryCode,
  hashDeliveryCode,
} from '../config/deliveryCode'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import { deliveryCodeLimiter } from '../middleware/rateLimit'
import { borrarPedidoSiNoTieneDinero } from '../services/orderRemoval'

// ============================================================
// MANDADITOS SAC - Percance del repartidor y relevo (ciclo 38)
// ============================================================
// Hasta acá, un repartidor que aceptaba un mandado no tenía ninguna forma de
// soltarlo: `PUT /orders/:id/status` responde 403 a quien no sea el cliente, y
// no existía otra ruta. Si se le pinchaba una llanta, el mandado se quedaba
// suyo para siempre y él bloqueado con él.
//
// Soltar tiene dos formas según dónde esté el encargo:
//
//   · Antes de recoger — el mandado vuelve a la bolsa y ahí acaba su parte.
//   · Después de recoger — el paquete está en su moto, así que vuelve a la
//     bolsa como RELEVO: el siguiente no va al origen (ahí ya no hay nada), va
//     a buscarlo donde él esté. Hasta que eso pase, el encargo sigue siendo su
//     responsabilidad y no puede aceptar otros mandados.

const router = Router()

const releaseSchema = z.object({
  reason: z.enum(DRIVER_RELEASE_REASONS as unknown as [string, ...string[]]),
  // Obligatorio: sin texto esto es un botón de escape sin coste, y lo que
  // queda en la auditoría no sirve para entender nada. Diez caracteres es poco,
  // pero descarta el "x".
  notes: z.string().trim().min(DRIVER_CANCEL_NOTES_MIN).max(DRIVER_CANCEL_NOTES_MAX),
  // La dirección la resuelve la app: el backend no habla con Nominatim, y quien
  // tiene el mapa delante es el repartidor.
  handoffAddress: z.string().trim().max(300).optional(),
})

router.post(
  '/orders/:id/release',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const datos = releaseSchema.parse(req.body)
      const driverId = req.user!.userId
      const orderId = String(req.params.id)

      const actual = await queryOne<{ status: string; client_id: string }>(
        `SELECT o.status, o.client_id
           FROM orders o
           JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
          WHERE o.id = $1 AND d.driver_id = $2`,
        [orderId, driverId],
      )
      if (!actual) {
        res.status(404).json({ error: 'Este mandado no es tuyo o ya no está activo' })
        return
      }
      if (!canDriverRelease(actual.status)) {
        res.status(409).json({ error: `No puedes soltar un mandado en ${actual.status}` })
        return
      }

      const conEncargo = tieneEncargoEnMano(actual.status)

      const resultado = await releaseDelivery({
        orderId,
        driverId,
        reason: 'DRIVER_PERCANCE',
        notes: `${datos.reason}: ${datos.notes}`,
        trigger: 'driver',
        maxReleases: MAX_ORDER_RELEASES,
        reasonAlAgotar: 'DRIVER_PERCANCE',
      })

      if (!resultado.ok || !resultado.order) {
        // Un 409 mudo dejaba al repartidor reintentando sin saber qué pasaba.
        // Cada rechazo tiene su motivo y se dice cuál es.
        const porQue: Record<string, string> = {
          no_merchant:
            'Un pedido de comercio no se puede soltar: la comida ya se pagó. Avisa al local o al soporte.',
          not_yours: 'Este mandado ya no es tuyo.',
          not_found: 'Este mandado ya no está activo.',
        }
        const codigo = 'error' in resultado ? String(resultado.error) : ''
        res.status(409).json({
          error: porQue[codigo] ?? 'No se pudo soltar el mandado',
          code: codigo || undefined,
        })
        return
      }

      // La dirección del punto de traspaso, que solo la app sabe resolver.
      if (conEncargo && datos.handoffAddress) {
        await query('UPDATE orders SET handoff_address = $2 WHERE id = $1', [
          orderId,
          datos.handoffAddress,
        ])
      }

      if (resultado.agotado) {
        // Ya rebotó demasiado: se canceló en vez de volver a la bolsa.
        notifyUser(
          actual.client_id,
          'Tu mandado se canceló',
          'Probamos con varios repartidores y ninguno pudo completarlo.',
          { type: 'order_cancelled', orderId: orderId },
        ).catch(() => {})
        getIo()
          .to(`order:${orderId}`)
          .emit('order:cancelled', { orderId, reason: 'DRIVER_PERCANCE' })
        getIo().to(`order:${orderId}`).emit('order:deleted', { orderId })
        getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId })
        await borrarPedidoSiNoTieneDinero(orderId)
        res.json({ success: true, cancelled: true })
        return
      }

      // Al cliente: su mandado sigue vivo, buscando a otro.
      //
      // El texto que escribió el repartidor NO se le muestra (D8): va a la
      // auditoría y al DW. Nadie debería tener que elegir entre explicarse bien
      // y quedar bien delante del cliente.
      getIo().to(`order:${orderId}`).emit('order:released', {
        orderId,
        reason: 'DRIVER_PERCANCE',
        isHandoff: conEncargo,
        releasedCount: resultado.order.released_count ?? 0,
      })
      notifyUser(
        actual.client_id,
        conEncargo ? 'Tu repartidor tuvo un percance' : 'Buscando otro repartidor',
        conEncargo
          ? 'Estamos buscando a otro para que recoja tu encargo. Tu mandado sigue en pie.'
          : 'Tu repartidor no pudo hacer el mandado. Ya lo estamos ofreciendo a los demás.',
        { type: 'order_released', orderId: orderId },
      ).catch(() => {})

      // Y a la flota, que vuelve a tenerlo disponible. Sin `viewer`: el punto de
      // traspaso sale difuminado hasta que alguien lo acepte.
      const publicado = await queryOne(`SELECT * FROM orders WHERE id = $1`, [orderId])
      if (publicado) {
        await query('UPDATE orders SET announced_at = now() WHERE id = $1', [orderId])
        getIo().to(DRIVERS_ROOM).emit('order:new', mapOrder(publicado as never))
        const enLinea = await query<{ driver_id: string }>(
          `SELECT driver_id FROM driver_gps_track
            WHERE is_online = true
              AND driver_id <> $1
              AND updated_at > now() - ($2 || ' minutes')::interval`,
          [driverId, String(DRIVER_STALE_MINUTES)],
        )
        if (enLinea.length > 0) {
          notifyUsers(
            enLinea.map((d) => d.driver_id),
            conEncargo ? 'Relevo disponible' : 'Mandado disponible otra vez',
            conEncargo
              ? 'Un encargo ya recogido necesita quien lo lleve. Toca para ver dónde está.'
              : 'Un mandado volvió a estar libre.',
            { type: 'new_order', orderId: orderId },
          ).catch(() => {})
        }
      }

      res.json({ success: true, isHandoff: conEncargo })
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[Handoff] release error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

/**
 * El encargo que este repartidor tiene en custodia, si tiene alguno.
 *
 * Sin esto, quien suelta un mandado y cierra la app no tendría cómo volver a la
 * pantalla que le recuerda que sigue con un paquete ajeno: su `activeOrder`
 * está vacío —el mandado ya no es suyo— pero el encargo no se movió de su moto.
 */
router.get(
  '/orders/custody',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const fila = await queryOne<{
        order_id: string
        item_description: string | null
        handoff_lat: string | null
        handoff_lng: string | null
        handoff_address: string | null
        released_at: string
        tiene_relevo: boolean
        relevo_nombre: string | null
      }>(
        `SELECT o.id AS order_id, o.item_description,
                o.handoff_lat, o.handoff_lng, o.handoff_address,
                d.released_at,
                nueva.driver_id IS NOT NULL AS tiene_relevo,
                u.first_name AS relevo_nombre
           FROM deliveries d
           JOIN orders o ON o.id = d.order_id
           LEFT JOIN deliveries nueva
                  ON nueva.order_id = o.id AND nueva.released_at IS NULL
           LEFT JOIN users u ON u.id = nueva.driver_id
          WHERE d.driver_id = $1 AND d.custody_state = 'PENDING_HANDOFF'
          LIMIT 1`,
        [req.user!.userId],
      )

      if (!fila) {
        res.json({ custody: null })
        return
      }

      res.json({
        custody: {
          orderId: fila.order_id,
          itemDescription: fila.item_description,
          // Acá el punto va exacto: es donde él mismo dijo estar.
          handoffLat: fila.handoff_lat != null ? Number(fila.handoff_lat) : null,
          handoffLng: fila.handoff_lng != null ? Number(fila.handoff_lng) : null,
          handoffAddress: fila.handoff_address,
          releasedAt: fila.released_at,
          /** Ya hay alguien en camino a recogerlo: toca generar el código. */
          hasRelief: fila.tiene_relevo,
          reliefName: fila.relevo_nombre,
        },
      })
    } catch (err) {
      console.error('[Handoff] custody error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// ── Corregir dónde está el encargo (D9) ──
//
// El punto se congela al soltar, con la última posición reportada. Pero una
// avería termina en un taller, no en la esquina donde ocurrió, así que quien
// tiene el paquete puede moverlo. Seguirlo por GPS en vivo sería peor: alguien
// que ya soltó el mandado seguiría emitiendo su posición exacta a un
// desconocido, justo lo que el ciclo 37 evita.

const puntoSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().trim().max(300).optional(),
})

router.put(
  '/orders/:id/handoff-point',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const punto = puntoSchema.parse(req.body)
      const orderId = String(req.params.id)

      const custodia = await queryOne<{ id: string }>(
        `SELECT d.id
           FROM deliveries d
          WHERE d.order_id = $1 AND d.driver_id = $2 AND d.custody_state = 'PENDING_HANDOFF'`,
        [orderId, req.user!.userId],
      )
      if (!custodia) {
        res.status(403).json({ error: 'No tienes este encargo en custodia' })
        return
      }

      await query(
        `UPDATE orders
            SET handoff_lat = $2, handoff_lng = $3,
                handoff_address = COALESCE($4, handoff_address),
                handoff_updated_at = now()
          WHERE id = $1`,
        [orderId, punto.latitude, punto.longitude, punto.address ?? null],
      )

      // Solo a quien ya aceptó el relevo y va en camino. A la flota no: el punto
      // exacto sigue siendo de quien lo aceptó, y para la lista se difumina.
      const asignado = await queryOne<{ driver_id: string }>(
        `SELECT driver_id FROM deliveries WHERE order_id = $1 AND released_at IS NULL`,
        [orderId],
      )
      if (asignado) {
        getIo().to(`user:${asignado.driver_id}`).emit('order:handoff-moved', {
          orderId,
          latitude: punto.latitude,
          longitude: punto.longitude,
          address: punto.address ?? null,
        })
      }

      res.json({ success: true })
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[Handoff] point error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// ── El traspaso, con código (D10) ──
//
// Mismo mecanismo que el código de entrega del ciclo 28: quien tiene el paquete
// genera seis dígitos, se los dicta al que llega, y este los ingresa. Sin eso,
// "se lo di a otro repartidor" es la palabra de uno contra la de otro el día
// que un paquete desaparezca.

router.post(
  '/orders/:id/handoff-code',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const orderId = String(req.params.id)
      const custodia = await queryOne<{ id: string }>(
        `SELECT id FROM deliveries
          WHERE order_id = $1 AND driver_id = $2 AND custody_state = 'PENDING_HANDOFF'`,
        [orderId, req.user!.userId],
      )
      if (!custodia) {
        res.status(403).json({ error: 'No tienes este encargo en custodia' })
        return
      }

      const code = generateDeliveryCode()
      await query(
        `UPDATE deliveries
            SET handoff_code_hash = $2,
                handoff_code_expires_at = now() + ($3 || ' minutes')::interval
          WHERE id = $1`,
        [custodia.id, hashDeliveryCode(orderId, code), String(DELIVERY_CODE_TTL_MINUTES)],
      )

      // El código en plano se devuelve UNA vez y no se guarda en ningún sitio.
      res.json({ code, expiresInMinutes: DELIVERY_CODE_TTL_MINUTES })
    } catch (err) {
      console.error('[Handoff] code error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

router.post(
  '/orders/:id/handoff-verify',
  requireAuth,
  requireRole('DRIVER'),
  deliveryCodeLimiter,
  async (req: Request, res: Response) => {
    try {
      const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body)
      const orderId = String(req.params.id)

      // Quien verifica es el repartidor NUEVO: el que aceptó el relevo.
      const mio = await queryOne<{ id: string }>(
        `SELECT id FROM deliveries
          WHERE order_id = $1 AND driver_id = $2 AND released_at IS NULL`,
        [orderId, req.user!.userId],
      )
      if (!mio) {
        res.status(403).json({ error: 'Este mandado no es tuyo' })
        return
      }

      const custodia = await queryOne<{
        id: string
        driver_id: string
        handoff_code_hash: string | null
        vencido: boolean
      }>(
        `SELECT id, driver_id, handoff_code_hash,
                (handoff_code_expires_at IS NULL OR handoff_code_expires_at < now()) AS vencido
           FROM deliveries
          WHERE order_id = $1 AND custody_state = 'PENDING_HANDOFF'`,
        [orderId],
      )
      if (!custodia || !custodia.handoff_code_hash) {
        res.status(409).json({ error: 'El repartidor anterior todavía no generó el código' })
        return
      }
      if (custodia.vencido) {
        res.status(409).json({ error: 'El código venció. Pídele uno nuevo.' })
        return
      }
      if (custodia.handoff_code_hash !== hashDeliveryCode(orderId, code)) {
        res.status(400).json({ error: 'Código incorrecto' })
        return
      }

      // El encargo cambió de manos: el anterior queda libre y el mandado sigue
      // su curso. Se marca `picked_up_at` en la entrega nueva porque para este
      // repartidor el recojo acaba de ocurrir — acá.
      await query(
        `UPDATE deliveries
            SET custody_state = 'HANDED_OFF',
                handoff_confirmed_at = now(),
                handoff_code_hash = NULL,
                handoff_code_expires_at = NULL
          WHERE id = $1`,
        [custodia.id],
      )
      await query(
        `UPDATE deliveries SET status = 'PICKED_UP', picked_up_at = now() WHERE id = $1`,
        [mio.id],
      )
      await query(`UPDATE orders SET status = 'PICKED_UP' WHERE id = $1`, [orderId])

      const orden = await queryOne<{ client_id: string }>(
        'SELECT client_id FROM orders WHERE id = $1',
        [orderId],
      )

      await query(
        `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot, reason_code)
         SELECT $1, o.client_id, $2, 'HANDOFF_CONFIRMED', to_jsonb(o), 'DRIVER_PERCANCE'
           FROM orders o WHERE o.id = $1`,
        [orderId, req.user!.userId],
      )

      notifyUser(
        custodia.driver_id,
        'Encargo entregado al relevo',
        'Ya no tienes el encargo. Puedes aceptar mandados otra vez.',
        { type: 'handoff_done', orderId: orderId },
      ).catch(() => {})
      if (orden) {
        notifyUser(
          orden.client_id,
          'Tu encargo ya va en camino',
          'El nuevo repartidor recogió tu encargo y va hacia el destino.',
          { type: 'order_status', orderId: orderId },
        ).catch(() => {})
      }
      getIo().to(`order:${orderId}`).emit('order:status', {
        orderId,
        status: 'PICKED_UP',
        timestamp: new Date().toISOString(),
      })

      res.json({ success: true })
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: 'El código son 6 dígitos' })
        return
      }
      console.error('[Handoff] verify error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

export default router
