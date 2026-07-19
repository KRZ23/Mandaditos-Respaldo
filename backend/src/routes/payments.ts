import { Router, Request, Response } from 'express'
import { query } from '../db'
import { requireAuth } from '../middleware/auth'
import type { DbOrder, DbPayment } from '../types/db'

const router = Router()

router.post('/payments/create-intent', requireAuth, async (req: Request, res: Response) => {
  try {
    const { orderId, amount, currency } = req.body

    res.json({
      clientSecret: `pi_mock_${Date.now()}_secret_${Math.random().toString(36).slice(2)}`,
      paymentIntentId: `pi_mock_${Date.now()}`,
      amount,
    })
  } catch (err) {
    console.error('[Payments] create-intent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/payments/capture/:orderId', requireAuth, async (req: Request, res: Response) => {
  try {
    await query(
      `UPDATE payments SET status = 'CAPTURED', captured_at = now()
       WHERE order_id = $1`,
      [req.params.orderId]
    )
    await query(
      `UPDATE orders SET status = 'COMPLETED_CONFIRMED' WHERE id = $1`,
      [req.params.orderId]
    )
    res.json({ success: true })
  } catch (err) {
    console.error('[Payments] capture error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
