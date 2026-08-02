import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'
import { DELIVERY_TO_ORDER_STATUS } from '../config/deliveryStatus'
import { canTransition, type OrderStatus } from '../config/orderStatus'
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
        const assigned = await query<{ status: string }>(
          `SELECT o.status
             FROM deliveries d
             JOIN orders o ON o.id = d.order_id
            WHERE d.order_id = $1 AND d.driver_id = $2`,
          [orderId, req.user!.userId]
        )
        if (assigned.length === 0) continue

        // Mismo orden que exige la ruta online. Acá se descarta en silencio en
        // vez de responder 409: son eventos viejos de una cola que se está
        // drenando, y el pedido pudo haber avanzado por otro lado mientras el
        // repartidor estaba sin señal. Repetir el estado actual sí pasa, así
        // que un evento ya aplicado no se queda reintentando.
        if (!canTransition(assigned[0].status, orderStatus as OrderStatus)) continue

        await query(
          `UPDATE deliveries SET status = $1 WHERE order_id = $2 AND driver_id = $3`,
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
        // Ciclo 19: sin compra no hay costo de producto que rendir. El evento
        // se conserva solo para drenar colas de apps viejas; la app nueva ya no
        // lo encola. Mismo IDOR que el bloque de arriba: había que validar la
        // asignación antes de tocar el pedido.
        const { orderId, receiptImageUrl } = event.payload as {
          orderId: string
          receiptImageUrl: string
        }
        const assigned = await query(
          `SELECT 1 FROM deliveries WHERE order_id = $1 AND driver_id = $2`,
          [orderId, req.user!.userId]
        )
        if (assigned.length === 0) continue

        await query(
          `UPDATE orders SET receipt_image_url = $1 WHERE id = $2`,
          [receiptImageUrl, orderId]
        )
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
