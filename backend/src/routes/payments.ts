import { Router, Request, Response } from 'express'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { createPaymentIntent, capturePaymentIntent, cancelPaymentIntent, constructWebhookEvent } from '../services/stripe'
import type { DbOrder } from '../types/db'
import express from 'express'

const router = Router()
const webhookRouter = Router()

router.post('/payments/create-intent', requireAuth, async (req: Request, res: Response) => {
  try {
    const { orderId, currency } = req.body

    const order = await queryOne<DbOrder>(
      'SELECT id, client_id, estimated_budget, delivery_fee FROM orders WHERE id = $1',
      [orderId]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const totalAmount = Number(order.estimated_budget) + Number(order.delivery_fee)

    const paymentIntent = await createPaymentIntent(
      totalAmount,
      currency ?? 'pen',
      { orderId, userId: req.user!.userId },
    )

    await query(
      `UPDATE payments SET stripe_payment_intent_id = $1, total_amount = $2
       WHERE order_id = $3`,
      [paymentIntent.id, totalAmount, orderId]
    )

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: totalAmount,
    })
  } catch (err) {
    console.error('[Payments] create-intent error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/payments/capture/:orderId', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<DbOrder>(
      'SELECT client_id FROM orders WHERE id = $1',
      [req.params.orderId]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const payment = await queryOne<{ stripe_payment_intent_id: string }>(
      'SELECT stripe_payment_intent_id FROM payments WHERE order_id = $1',
      [req.params.orderId]
    )

    if (payment?.stripe_payment_intent_id) {
      await capturePaymentIntent(payment.stripe_payment_intent_id)
    }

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

router.post('/payments/refund/:orderId', requireAuth, requireRole('PLATFORM_ADMIN'), async (req: Request, res: Response) => {
  try {
    const payment = await queryOne<{ stripe_payment_intent_id: string }>(
      'SELECT stripe_payment_intent_id FROM payments WHERE order_id = $1',
      [req.params.orderId]
    )

    if (payment?.stripe_payment_intent_id) {
      await cancelPaymentIntent(payment.stripe_payment_intent_id)
    }

    await query(
      `UPDATE payments SET status = 'REFUNDED' WHERE order_id = $1`,
      [req.params.orderId]
    )
    await query(
      `UPDATE orders SET status = 'CANCELLED' WHERE id = $1`,
      [req.params.orderId]
    )
    res.json({ success: true })
  } catch (err) {
    console.error('[Payments] refund error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

webhookRouter.post('/payments/webhook', express.raw({ type: 'application/json' }), async (req: Request, res: Response) => {
  try {
    const signature = req.headers['stripe-signature'] as string
    const event = await constructWebhookEvent(req.body, signature)

    if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object
      const orderId = pi.metadata.orderId
      if (orderId) {
        await query(
          `UPDATE payments SET status = 'CAPTURED', captured_at = now()
           WHERE stripe_payment_intent_id = $1`,
          [pi.id]
        )
        await query(
          `UPDATE orders SET status = 'COMPLETED_CONFIRMED' WHERE id = $1`,
          [orderId]
        )
      }
    }

    if (event.type === 'payment_intent.canceled') {
      const pi = event.data.object
      const orderId = pi.metadata.orderId
      if (orderId) {
        await query(
          `UPDATE payments SET status = 'REFUNDED' WHERE stripe_payment_intent_id = $1`,
          [pi.id]
        )
        await query(
          `UPDATE orders SET status = 'CANCELLED' WHERE id = $1`,
          [orderId]
        )
      }
    }

    res.json({ received: true })
  } catch (err) {
    console.error('[Payments] webhook error:', err)
    res.status(400).json({ error: 'Webhook error' })
  }
})

export { webhookRouter }
export default router
