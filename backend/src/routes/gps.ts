import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import type { DbGpsTrack } from '../types/db'

const router = Router()

router.post('/gps/online', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const { isOnline, latitude, longitude } = z.object({
      isOnline: z.boolean(),
      latitude: z.number(),
      longitude: z.number(),
    }).parse(req.body)

    await query(
      `INSERT INTO driver_gps_track (driver_id, last_lat, last_lng, is_online, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (driver_id)
       DO UPDATE SET last_lat = $2, last_lng = $3, is_online = $4, updated_at = now()`,
      [req.user!.userId, latitude, longitude, isOnline]
    )

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[GPS] online error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/gps/drivers', requireAuth, async (_req: Request, res: Response) => {
  try {
    const rows = await query<DbGpsTrack & { first_name: string; last_name: string }>(
      `SELECT g.driver_id, g.last_lat, g.last_lng, g.is_online, g.updated_at,
              u.first_name, u.last_name
       FROM driver_gps_track g
       JOIN users u ON u.id = g.driver_id
       WHERE g.is_online = true
       ORDER BY g.updated_at DESC`
    )

    res.json(rows.map((r: DbGpsTrack & { first_name: string; last_name: string }) => ({
      driverId: r.driver_id,
      latitude: Number(r.last_lat),
      longitude: Number(r.last_lng),
      isOnline: r.is_online,
      updatedAt: r.updated_at,
      firstName: r.first_name,
      lastName: r.last_name,
    })))
  } catch (err) {
    console.error('[GPS] drivers error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/gps/track/:driverId', requireAuth, async (req: Request, res: Response) => {
  try {
    const track = await queryOne<DbGpsTrack>(
      'SELECT driver_id, last_lat, last_lng, is_online, updated_at FROM driver_gps_track WHERE driver_id = $1',
      [req.params.driverId]
    )

    if (!track) {
      res.status(404).json({ error: 'Driver not found' })
      return
    }

    res.json({
      driverId: track.driver_id,
      latitude: Number(track.last_lat),
      longitude: Number(track.last_lng),
      isOnline: track.is_online,
      updatedAt: track.updated_at,
    })
  } catch (err) {
    console.error('[GPS] track error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
