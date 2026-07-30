import { Router, Request, Response } from 'express'
import multer from 'multer'
import path from 'path'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { notifyUser, notifyUsers } from '../services/notifications'
import type { DbOrder, DbDelivery } from '../types/db'

const router = Router()

// ── Multer config for receipt uploads ──
const storage = multer.diskStorage({
  destination: path.join(__dirname, '../../uploads'),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg'
    cb(null, `receipt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`)
  },
})
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (_req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp/
    const ext = allowed.test(path.extname(file.originalname).toLowerCase())
    const mime = allowed.test(file.mimetype)
    cb(null, ext && mime)
  },
})

router.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    const rows = await query<DbOrder & { delivery_status?: string; driver_id?: string; driver_first_name?: string; driver_last_name?: string }>(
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
    const rows = await query<DbOrder & { delivery_status?: string; driver_id?: string; driver_first_name?: string; driver_last_name?: string }>(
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

router.get('/orders/driver/earnings', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const rows = await query<{ id: string; item_description: string; delivered_at: string | null; created_at: string; driver_earnings: number | null }>(
      `SELECT o.id, o.item_description, d.delivered_at, o.created_at, p.driver_earnings
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE d.driver_id = $1 AND o.status = 'COMPLETED_CONFIRMED'
       ORDER BY d.delivered_at DESC NULLS LAST`,
      [req.user!.userId]
    )
    res.json(rows.map((r) => ({
      id: r.id,
      description: r.item_description,
      date: r.delivered_at ?? r.created_at,
      earnings: Number(r.driver_earnings ?? 0),
    })))
  } catch (err) {
    console.error('[Orders] driver earnings error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<DbOrder & { delivery_status?: string; driver_id?: string; driver_first_name?: string; driver_last_name?: string }>(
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

    // El cliente dueño lo ve siempre; el repartidor solo si lo tiene asignado
    // o si aún está sin asignar (para ver el detalle antes de aceptarlo).
    const user = req.user!
    const isOwner = row.client_id === user.userId
    const isAssignedDriver = row.driver_id === user.userId
    const isUnassigned = row.status === 'PENDING_ASSIGNMENT'
    const canView =
      user.role === 'PLATFORM_ADMIN' ||
      isOwner ||
      (user.role === 'DRIVER' && (isAssignedDriver || isUnassigned))

    if (!canView) {
      res.status(403).json({ error: 'Not your order' })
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

    const row = await queryOne<DbOrder>(
      `INSERT INTO orders (client_id, item_description, pickup_address, pickup_lat, pickup_lng,
        delivery_address, delivery_lat, delivery_lng, estimated_budget, delivery_fee)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [req.user!.userId, data.itemDescription, data.pickupAddress,
       data.pickupLat, data.pickupLng, data.deliveryAddress,
       data.deliveryLat, data.deliveryLng, data.estimatedBudget, data.deliveryFee]
    )

    if (!row) {
      res.status(500).json({ error: 'Failed to create order' })
      return
    }

    const payment = await queryOne(
      `INSERT INTO payments (order_id, total_amount, platform_commission, driver_earnings)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [row.id, data.estimatedBudget + data.deliveryFee,
       (data.estimatedBudget + data.deliveryFee) * 0.15,
       data.deliveryFee]
    )

    // Notify all online drivers of new order
    const drivers = await query<{ driver_id: string }>(
      "SELECT driver_id FROM driver_gps_track WHERE is_online = true"
    )
    if (drivers.length > 0) {
      notifyUsers(
        drivers.map((d) => d.driver_id),
        'Nueva orden disponible',
        `${data.itemDescription.slice(0, 50)} — S/. ${data.estimatedBudget}`,
        { type: 'new_order', orderId: row.id }
      ).catch(() => {})
    }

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

router.post('/orders/:id/accept', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const order = await queryOne<DbOrder>('SELECT * FROM orders WHERE id = $1', [req.params.id])
    if (!order || order.status !== 'PENDING_ASSIGNMENT') {
      res.status(400).json({ error: 'Order not available' })
      return
    }

    await query('UPDATE orders SET status = $1 WHERE id = $2', ['ASSIGNED', req.params.id])

    const delivery = await queryOne<DbDelivery>(
      `INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2) RETURNING *`,
      [req.params.id, req.user!.userId]
    )

    // Notify client that their order was accepted
    notifyUser(
      order.client_id,
      'Orden aceptada',
      `Un conductor ha aceptado tu orden #${req.params.id.slice(0, 8)}`,
      { type: 'status_change', orderId: req.params.id }
    ).catch(() => {})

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

    // Notify client of delivery status change
    const statusMessages: Record<string, string> = {
      ARRIVED_TO_STORE: 'El conductor llegó a la tienda',
      IN_TRANSIT: 'Tu pedido está en camino',
      DELIVERED: 'Tu pedido fue entregado',
    }
    const msg = statusMessages[status]
    if (msg) {
      const order = await queryOne<DbOrder>('SELECT client_id FROM orders WHERE id = $1', [req.params.id])
      if (order) {
        notifyUser(
          order.client_id,
          'Actualización de pedido',
          msg,
          { type: 'status_change', orderId: req.params.id }
        ).catch(() => {})
      }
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

    const order = await queryOne<DbOrder & { driver_id?: string }>(
      `SELECT o.client_id, d.driver_id
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    await query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id])

    if (status === 'COMPLETED_CONFIRMED') {
      await query(
        `UPDATE payments SET status = 'CAPTURED', captured_at = now()
         WHERE order_id = $1`,
        [req.params.id]
      )
      // Notify driver that payment was captured
      if (order.driver_id) {
        notifyUser(
          order.driver_id,
          'Pago capturado',
          `El cliente confirmó la entrega. Pago procesado.`,
          { type: 'payment_received', orderId: req.params.id }
        ).catch(() => {})
      }
    }
    if (status === 'CANCELLED') {
      await query(
        `UPDATE payments SET status = 'REFUNDED' WHERE order_id = $1`,
        [req.params.id]
      )
      // Notify driver of cancellation
      if (order.driver_id) {
        notifyUser(
          order.driver_id,
          'Orden cancelada',
          `La orden #${req.params.id.slice(0, 8)} fue cancelada.`,
          { type: 'order_cancelled', orderId: req.params.id }
        ).catch(() => {})
      }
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

router.post('/orders/:id/receipt', requireAuth, requireRole('DRIVER'), upload.single('receipt'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No image provided' })
      return
    }

    const order = await queryOne<DbOrder & { driver_id?: string }>(
      `SELECT o.*, d.driver_id FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    if (order.driver_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your delivery' })
      return
    }

    const receiptUrl = `/uploads/${req.file.filename}`
    const { actualProductCost } = z.object({
      actualProductCost: z.number().positive().max(200).optional(),
    }).parse(req.body)

    await query(
      `UPDATE orders SET receipt_image_url = $1,
       actual_product_cost = COALESCE($2, actual_product_cost)
       WHERE id = $3`,
      [receiptUrl, actualProductCost ?? null, req.params.id]
    )

    res.json({ receiptUrl, actualProductCost: actualProductCost ?? order.actual_product_cost })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] receipt upload error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

function mapOrder(row: DbOrder & { delivery_status?: string; driver_id?: string; driver_first_name?: string; driver_last_name?: string }) {
  return {
    id: row.id,
    clientId: row.client_id,
    status: row.status,
    itemDescription: row.item_description,
    pickupAddress: row.pickup_address,
    pickupLat: row.pickup_lat != null ? Number(row.pickup_lat) : null,
    pickupLng: row.pickup_lng != null ? Number(row.pickup_lng) : null,
    deliveryAddress: row.delivery_address,
    deliveryLat: row.delivery_lat != null ? Number(row.delivery_lat) : null,
    deliveryLng: row.delivery_lng != null ? Number(row.delivery_lng) : null,
    estimatedBudget: Number(row.estimated_budget),
    actualProductCost: row.actual_product_cost ? Number(row.actual_product_cost) : undefined,
    deliveryFee: Number(row.delivery_fee),
    paymentStatus: row.payment_status,
    receiptImageUrl: row.receipt_image_url,
    createdAt: row.created_at,
    driverId: row.driver_id,
    driverName: row.driver_first_name ? `${row.driver_first_name} ${row.driver_last_name}` : undefined,
  }
}

export default router
