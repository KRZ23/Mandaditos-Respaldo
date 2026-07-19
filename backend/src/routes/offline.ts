import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'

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
