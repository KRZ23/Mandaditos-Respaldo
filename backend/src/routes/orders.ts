import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'

const router = Router()

router.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    const rows = await query<any>(
      `SELECT o.*, d.status as delivery_status, d.driver_id,
              u.first_name as driver_first_name, u.last_name as driver_last_name
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users u ON u.id = d.driver_id
       WHERE o.client_id = $1
       ORDER BY o.created_at DESC`,
      [user.userId]
    )

    res.json(rows.map(mapOrder))
  } catch (err) {
    console.error('[Orders] list error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/available', requireAuth, async (_req: Request, res: Response) => {
  try {
    const rows = await query<any>(
      `SELECT o.* FROM orders o
       WHERE o.status = 'PENDING_ASSIGNMENT'
       ORDER BY o.created_at DESC`
    )
    res.json(rows.map(mapOrder))
  } catch (err) {
    console.error('[Orders] available error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<any>(
      `SELECT o.*, d.status as delivery_status, d.driver_id,
              u.first_name as driver_first_name, u.last_name as driver_last_name
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users u ON u.id = d.driver_id
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!row) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    res.json(mapOrder(row))
  } catch (err) {
    console.error('[Orders] get error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const createSchema = z.object({
  itemDescription: z.string().min(1),
  pickupAddress: z.string().min(1),
  pickupLat: z.number().optional(),
  pickupLng: z.number().optional(),
  deliveryAddress: z.string().min(1),
  deliveryLat: z.number().optional(),
  deliveryLng: z.number().optional(),
  estimatedBudget: z.number().positive().max(100),
  deliveryFee: z.number().min(0).default(0),
})

router.post('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = createSchema.parse(req.body)

    const row = await queryOne<any>(
      `INSERT INTO orders (client_id, item_description, pickup_address, pickup_lat, pickup_lng,
        delivery_address, delivery_lat, delivery_lng, estimated_budget, delivery_fee)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [req.user!.userId, data.itemDescription, data.pickupAddress,
       data.pickupLat, data.pickupLng, data.deliveryAddress,
       data.deliveryLat, data.deliveryLng, data.estimatedBudget, data.deliveryFee]
    )

    const payment = await queryOne(
      `INSERT INTO payments (order_id, total_amount, platform_commission, driver_earnings)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [row.id, data.estimatedBudget + data.deliveryFee,
       (data.estimatedBudget + data.deliveryFee) * 0.15,
       data.deliveryFee]
    )

    res.status(201).json({ ...mapOrder(row), paymentId: payment?.id })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] create error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/orders/:id/accept', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<any>('SELECT * FROM orders WHERE id = $1', [req.params.id])
    if (!order || order.status !== 'PENDING_ASSIGNMENT') {
      res.status(400).json({ error: 'Order not available' })
      return
    }

    await query('UPDATE orders SET status = $1 WHERE id = $2', ['ASSIGNED', req.params.id])

    const delivery = await queryOne<any>(
      `INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2) RETURNING *`,
      [req.params.id, req.user!.userId]
    )

    res.json({ orderId: req.params.id, deliveryId: delivery?.id })
  } catch (err) {
    console.error('[Orders] accept error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.put('/orders/:id/delivery-status', requireAuth, async (req: Request, res: Response) => {
  try {
    const { status } = z.object({ status: z.string().min(1) }).parse(req.body)

    const statusMap: Record<string, string> = {
      ASSIGNED: 'ASSIGNED',
      ARRIVED_TO_STORE: 'PURCHASING',
      IN_TRANSIT: 'IN_TRANSIT',
      DELIVERED: 'DELIVERED',
    }

    const orderStatus = statusMap[status]
    if (!orderStatus) {
      res.status(400).json({ error: 'Invalid delivery status' })
      return
    }

    await query('UPDATE orders SET status = $1 WHERE id = $2', [orderStatus, req.params.id])
    await query('UPDATE deliveries SET status = $1 WHERE order_id = $2', [status, req.params.id])

    if (status === 'DELIVERED') {
      await query('UPDATE deliveries SET delivered_at = now() WHERE order_id = $1', [req.params.id])
    }
    if (status === 'ARRIVED_TO_STORE') {
      await query('UPDATE deliveries SET picked_up_at = now() WHERE order_id = $1', [req.params.id])
    }

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] delivery-status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.put('/orders/:id/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const { status } = z.object({ status: z.string().min(1) }).parse(req.body)

    await query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id])

    if (status === 'COMPLETED_CONFIRMED') {
      await query(
        `UPDATE payments SET status = 'CAPTURED', captured_at = now()
         WHERE order_id = $1`,
        [req.params.id]
      )
    }
    if (status === 'CANCELLED') {
      await query(
        `UPDATE payments SET status = 'REFUNDED' WHERE order_id = $1`,
        [req.params.id]
      )
    }

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/orders/:id/driver-location', requireAuth, async (req: Request, res: Response) => {
  try {
    const { latitude, longitude, timestamp } = z.object({
      latitude: z.number(), longitude: z.number(), timestamp: z.string(),
    }).parse(req.body)

    await query(
      `INSERT INTO driver_gps_history (driver_id, latitude, longitude, recorded_at)
       VALUES ($1, $2, $3, $4)`,
      [req.user!.userId, latitude, longitude, timestamp]
    )

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    res.status(500).json({ error: 'Internal server error' })
  }
})

function mapOrder(row: any) {
  return {
    id: row.id,
    clientId: row.client_id,
    status: row.status,
    itemDescription: row.item_description,
    pickupAddress: row.pickup_address,
    deliveryAddress: row.delivery_address,
    estimatedBudget: Number(row.estimated_budget),
    actualProductCost: row.actual_product_cost ? Number(row.actual_product_cost) : undefined,
    deliveryFee: Number(row.delivery_fee),
    receiptImageUrl: row.receipt_image_url,
    createdAt: row.created_at,
    paymentStatus: row.payment_status,
    driverId: row.driver_id,
    driverName: row.driver_first_name ? `${row.driver_first_name} ${row.driver_last_name}` : undefined,
  }
}

export default router
