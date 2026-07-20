import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'

const router = Router()

const registerSchema = z.object({
  token: z.string().min(10),
  platform: z.enum(['ios', 'android']),
})

// Register or update push token
router.post('/push/register', requireAuth, async (req: Request, res: Response) => {
  try {
    const { token, platform } = registerSchema.parse(req.body)
    const userId = req.user!.userId

    await query(
      `INSERT INTO push_tokens (user_id, token, platform, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id, token) DO UPDATE SET updated_at = now()`,
      [userId, token, platform]
    )

    // Remove stale tokens for this user (older than 30 days, different from current)
    await query(
      `DELETE FROM push_tokens
       WHERE user_id = $1 AND token != $2
       AND updated_at < now() - interval '30 days'`,
      [userId, token]
    )

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Push] register error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Remove push token (e.g. on logout)
router.post('/push/unregister', requireAuth, async (req: Request, res: Response) => {
  try {
    const { token } = z.object({ token: z.string() }).parse(req.body)
    await query('DELETE FROM push_tokens WHERE user_id = $1 AND token = $2', [
      req.user!.userId,
      token,
    ])
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
