import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { DELIVERY_TO_ORDER_STATUS, estadoPrevioValido } from '../config/deliveryStatus'
import { canTransition, type OrderStatus } from '../config/orderStatus'
import { enforceGeofence } from '../services/geofence'
import { marcarRecogido } from '../services/merchantOrders'
import { completarEntrega } from '../services/cierreEntrega'
import {
  ChatError,
  assertCanChat,
  chatSendSchema,
  deliverMessage,
  getSenderName,
  persistMessage,
  toChatMessage,
} from '../services/chat'
import type { DbGpsHistory } from '../types/db'

const router = Router()

const syncEventSchema = z.object({
  id: z.string(),
  type: z.enum(['GPS_COORDINATE', 'STATUS_CHANGE', 'RECEIPT_UPLOAD', 'CHAT_MESSAGE']),
  payload: z.record(z.unknown()),
  createdAt: z.string(),
})

router.post('/offline/sync', requireAuth, async (req: Request, res: Response) => {
  try {
    const events = z.array(syncEventSchema).parse(req.body)

    for (const event of events) {
      if (event.type === 'GPS_COORDINATE') {
        await query(
          `INSERT INTO driver_gps_history (driver_id, latitude, longitude, recorded_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [
            req.user!.userId,
            event.payload.latitude,
            event.payload.longitude,
            event.payload.timestamp || event.createdAt,
          ]
        )
      } else if (event.type === 'STATUS_CHANGE') {
        const { orderId, status } = event.payload as { orderId: string; status: string }

        const orderStatus = DELIVERY_TO_ORDER_STATUS[status]
        if (!orderStatus) continue

        // Solo el repartidor asignado puede mover el pedido. El UPDATE de
        // `deliveries` ya filtraba por `driver_id`, pero los de `orders` no:
        // un evento offline con un orderId ajeno cambiaba el pedido de otro.
        const assigned = await query<{ status: string; order_kind: string }>(
          `SELECT o.status, o.order_kind
             FROM deliveries d
             JOIN orders o ON o.id = d.order_id
            WHERE d.order_id = $1 AND d.driver_id = $2 AND d.released_at IS NULL`,
          [orderId, req.user!.userId]
        )
        if (assigned.length === 0) continue

        // Mismo orden que exige la ruta online. Acá se descarta en silencio en
        // vez de responder 409: son eventos viejos de una cola que se está
        // drenando, y el pedido pudo haber avanzado por otro lado mientras el
        // repartidor estaba sin señal. Repetir el estado actual sí pasa, así
        // que un evento ya aplicado no se queda reintentando.
        if (!canTransition(assigned[0].status, orderStatus as OrderStatus)) continue
        if (!estadoPrevioValido(status, assigned[0].status)) continue

        // Ciclo 35: la geocerca también se aplica al drenar la cola. El evento
        // offline no lleva coordenadas — se usa la última reportada y fresca;
        // si no está en el punto, el evento se descarta (la cola no puede dar
        // 409, y dejarlo reintentando tampoco lo acercaría al punto).
        const gateOrder = await queryOne<{
          pickup_lat: string | null
          pickup_lng: string | null
          delivery_lat: string | null
          delivery_lng: string | null
          delivery_code_hash: string | null
          delivery_code_expires_at: Date | null
          delivery_code_verified_at: Date | null
        }>(
          `SELECT pickup_lat, pickup_lng, delivery_lat, delivery_lng,
                  delivery_code_hash, delivery_code_expires_at, delivery_code_verified_at
             FROM orders WHERE id = $1`,
          [orderId]
        )
        if (!gateOrder) continue
        const gate = await enforceGeofence(req.user!.userId, status, gateOrder)
        if (!gate.ok) continue

        // Ciclo 35: sin código confirmado no se entrega. El evento offline de
        // DELIVERED solo se aplica cuando el cliente ya lo verificó en persona
        // — si no, se descarta y el repartidor sigue sin señal con la entrega
        // pendiente de confirmar por su pantalla.
        // Ciclo 81: el código es obligatorio en toda entrega; sin verificar, bloquea.
        if (
          status === 'DELIVERED' &&
          gateOrder.delivery_code_verified_at == null
        ) {
          continue
        }

        // Ciclo 44: recoger un pedido de comercio exige el código verificado.
        // La verificación es online (no encolable), así que si el evento de
        // recojo llegó sin ella, se descarta: el repartidor está sin señal y
        // recogió sin presentar el código, y el pedido debe seguir en el local.
        if (orderStatus === 'PICKED_UP' && assigned[0].order_kind === 'MERCHANT') {
          const pickup = await queryOne<{ pickup_code_verified_at: Date | null }>(
            `SELECT pickup_code_verified_at FROM merchant_orders WHERE order_id = $1`,
            [orderId],
          )
          if (!pickup?.pickup_code_verified_at) continue
        }

        // 2026-11-12: entregar con el código validado cierra el mandado entero,
        // igual que la ruta online.
        if (status === 'DELIVERED') {
          await completarEntrega(orderId, 'DRIVER', req.user!.userId)
          continue
        }

        await query(
          // Un IN_TRANSIT reenviado no borra que ya llegó a la entrega.
          `UPDATE deliveries SET status = $1::text
            WHERE order_id = $2 AND driver_id = $3 AND released_at IS NULL
              AND NOT (status = 'ARRIVED_TO_DROPOFF' AND $1::text = 'IN_TRANSIT')`,
          [status, orderId, req.user!.userId]
        )
        await query(`UPDATE orders SET status = $1 WHERE id = $2`, [orderStatus, orderId])

        // `arrived_at`, `picked_up_at` y `delivered_at` viven en `deliveries`,
        // no en `orders` — escribirlos en `orders` reventaba con "column does
        // not exist" y el repartidor perdía la entrega hecha sin señal.
        //
        // Llegar al punto (`arrived_at`) y salir con el encargo
        // (`picked_up_at`) son momentos distintos: entre medio está la espera a
        // que se lo entreguen. Mismo criterio que la ruta online.
        if (status === 'ARRIVED_TO_PICKUP') {
          await query(
            `UPDATE deliveries SET arrived_at = now() WHERE order_id = $1 AND driver_id = $2`,
            [orderId, req.user!.userId]
          )
          if (assigned[0].order_kind === 'MERCHANT') {
            await marcarRecogido(orderId)
          }
        } else if (status === 'IN_TRANSIT') {
          await query(
            `UPDATE deliveries SET picked_up_at = now() WHERE order_id = $1 AND driver_id = $2`,
            [orderId, req.user!.userId]
          )
        } else if (status === 'DELIVERED') {
          await query(
            `UPDATE deliveries SET delivered_at = now() WHERE order_id = $1 AND driver_id = $2`,
            [orderId, req.user!.userId]
          )
        }
      } else if (event.type === 'RECEIPT_UPLOAD') {
        // Ciclo 28: este evento ya NO escribe nada. Se acepta para drenar colas
        // de apps viejas sin que se atasquen, y se descarta.
        //
        // Escribía `receipt_image_url` con la cadena que mandara el repartidor.
        // Validar que tuviera forma de nombre de archivo no alcanza: un nombre
        // BIEN FORMADO de otro pedido también pasa, y entonces la columna es un
        // puntero libre a cualquier archivo del directorio. Quien está asignado
        // a su propio pedido puede leer lo que ese puntero señale, así que
        // apuntarlo a la foto de otro encargo es todo lo que haría falta.
        //
        // Un evento offline nunca pudo subir una foto —el archivo no viaja en
        // la cola—, así que lo único que hacía era mover el puntero. La foto se
        // registra donde se recibe: `POST /orders/:id/receipt`, con un nombre
        // que genera el servidor.
        console.warn(
          `[Offline] RECEIPT_UPLOAD descartado (usuario ${req.user!.userId}): la foto se sube por HTTP`,
        )
        continue
      } else if (event.type === 'CHAT_MESSAGE') {
        // recipient_id se resuelve en el servidor (Parte 5), nunca del payload.
        // Sin rate limit acá: es el replay legítimo de la cola offline.
        const payload = chatSendSchema.parse(event.payload)
        const ctx = await assertCanChat(payload.orderId, req.user!.userId)
        const row = await persistMessage({
          orderId: ctx.orderId,
          senderId: req.user!.userId,
          recipientId: ctx.recipientId,
          ciphertext: payload.ciphertext,
          nonce: payload.nonce,
          senderPublicKey: payload.senderPublicKey,
          clientMsgId: payload.clientMsgId,
        })
        const message = toChatMessage(row)
        await deliverMessage(message, await getSenderName(req.user!.userId))
      }
    }

    res.json({ synced: events.length })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    if (err instanceof ChatError) {
      res.status(403).json({ error: err.message, code: err.code })
      return
    }
    console.error('[Offline] sync error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
