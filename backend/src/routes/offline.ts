import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'
import type { DbGpsHistory } from '../types/db'

const router = Router()

const syncEventSchema = z.object({
  id: z.string(),
  type: z.enum(['GPS_COORDINATE', 'STATUS_CHANGE', 'RECEIPT_UPLOAD']),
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
        await query(
          `UPDATE deliveries SET status = $1 WHERE order_id = $2 AND driver_id = $3`,
          [status, orderId, req.user!.userId]
        )
        if (status === 'ARRIVED_TO_STORE') {
          await query(`UPDATE orders SET status = 'PURCHASING' WHERE id = $1`, [orderId])
        } else if (status === 'IN_TRANSIT') {
          await query(`UPDATE orders SET status = 'IN_TRANSIT' WHERE id = $1`, [orderId])
        } else if (status === 'DELIVERED') {
          await query(
            `UPDATE orders SET status = 'DELIVERED', delivered_at = now() WHERE id = $1`,
            [orderId]
          )
        }
      } else if (event.type === 'RECEIPT_UPLOAD') {
        const { orderId, receiptImageUrl, actualProductCost } = event.payload as {
          orderId: string
          receiptImageUrl: string
          actualProductCost?: number
        }
        await query(
          `UPDATE orders SET receipt_image_url = $1, actual_product_cost = $2 WHERE id = $3`,
          [receiptImageUrl, actualProductCost ?? null, orderId]
        )
      }
    }

    res.json({ synced: events.length })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Offline] sync error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
