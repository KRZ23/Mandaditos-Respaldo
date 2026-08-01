import { Router, Request, Response } from 'express'
import multer from 'multer'
import path from 'path'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { notifyUser, notifyUsers } from '../services/notifications'
import type { DbOrder, DbDelivery } from '../types/db'
import { getIo } from '../ws/io'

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

type OrderRow = DbOrder & {
  delivery_status?: string
  driver_id?: string
  driver_first_name?: string
  driver_last_name?: string
  client_first_name?: string
  client_last_name?: string
}

const ORDER_COLUMNS = `o.*, d.status as delivery_status, d.driver_id,
        u.first_name as driver_first_name, u.last_name as driver_last_name,
        cu.first_name as client_first_name, cu.last_name as client_last_name`

router.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    const rows = await query<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
       WHERE o.client_id = $1
       ORDER BY o.created_at DESC`,
      [user.userId]
    )

    res.json(rows.map((r) => mapOrder(r)))
  } catch (err) {
    console.error('[Orders] list error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/available', requireAuth, async (_req: Request, res: Response) => {
  try {
    const rows = await query<OrderRow>(
      `SELECT o.*, NULL::varchar as delivery_status, NULL::uuid as driver_id,
              NULL::varchar as driver_first_name, NULL::varchar as driver_last_name,
              NULL::varchar as client_first_name, NULL::varchar as client_last_name
       FROM orders o
       WHERE o.status = 'PENDING_ASSIGNMENT'
       ORDER BY o.created_at DESC`
    )
    res.json(rows.map((r) => mapOrder(r)))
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
    const row = await queryOne<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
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

    res.json(mapOrder(row, req.user))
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
  paymentMethod: z.enum(['YAPE', 'PLIN', 'TARJETA', 'EFECTIVO']).default('EFECTIVO'),
})

router.post('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = createSchema.parse(req.body)

    const row = await queryOne<DbOrder>(
      `INSERT INTO orders (client_id, item_description, pickup_address, pickup_lat, pickup_lng,
        delivery_address, delivery_lat, delivery_lng, estimated_budget, delivery_fee, payment_method)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [req.user!.userId, data.itemDescription, data.pickupAddress,
       data.pickupLat, data.pickupLng, data.deliveryAddress,
       data.deliveryLat, data.deliveryLng, data.estimatedBudget, data.deliveryFee, data.paymentMethod]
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
      // Trazabilidad: snapshot en la tabla de auditoría.
      const snap = await queryOne<Record<string, unknown>>(
        'SELECT * FROM orders WHERE id = $1', [req.params.id]
      )
      await query(
        `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot)
         VALUES ($1, $2, $3, 'ORDER_COMPLETED', $4::jsonb)`,
        [req.params.id, order.client_id, order.driver_id ?? null, snap]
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
      // Trazabilidad: snapshot en la auditoría ANTES de borrar.
      const snap = await queryOne<Record<string, unknown>>(
        'SELECT * FROM orders WHERE id = $1', [req.params.id]
      )
      await query(
        `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot, cancelled_by)
         VALUES ($1, $2, $3, 'ORDER_CANCELLED', $4::jsonb, $5)`,
        [req.params.id, order.client_id, order.driver_id ?? null, snap, req.user!.userId]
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
      // Avisa en vivo a clientes/repartidor conectados a la room del pedido.
      getIo().to(`order:${req.params.id}`).emit('order:deleted', { orderId: String(req.params.id) })
      // Historial solo con pedidos completados: la cancelada se borra de la BD
      // (payments y deliveries caen por CASCADE).
      await query('DELETE FROM orders WHERE id = $1', [req.params.id])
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

// Ciclo 17 — el cliente sube/baja la tarifa de envío (estilo inDrive) mientras
// el pedido espera repartidor. Broadcast en vivo a los drivers conectados.
router.put('/orders/:id/fee', requireAuth, async (req: Request, res: Response) => {
  try {
    const { deliveryFee } = z.object({ deliveryFee: z.number().min(1).max(50) }).parse(req.body)
    // Múltiplo de 0.50, como el stepper del cliente.
    const fee = Math.round(deliveryFee * 2) / 2

    const order = await queryOne<{ client_id: string; status: string; estimated_budget: number }>(
      'SELECT client_id, status, estimated_budget FROM orders WHERE id = $1',
      [req.params.id]
    )
    if (!order) { res.status(404).json({ error: 'Order not found' }); return }
    if (order.client_id !== req.user!.userId) { res.status(403).json({ error: 'Not your order' }); return }
    if (order.status !== 'PENDING_ASSIGNMENT') { res.status(409).json({ error: 'Only pending orders can change the fee' }); return }

    await query('UPDATE orders SET delivery_fee = $1 WHERE id = $2', [fee, req.params.id])
    // Mantener el registro de pago coherente con la nueva tarifa.
    await query(
      `UPDATE payments SET total_amount = $1, platform_commission = $1 * 0.15, driver_earnings = $2
       WHERE order_id = $3 AND status = 'AUTHORIZED'`,
      [Number(order.estimated_budget) + fee, fee, req.params.id]
    )

    getIo().emit('order:fee', {
      orderId: String(req.params.id),
      deliveryFee: fee,
      timestamp: new Date().toISOString(),
    })

    res.json({ success: true, deliveryFee: fee })
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0].message }); return }
    console.error('[Orders] fee error:', err)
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

function mapOrder(row: OrderRow, viewer?: { userId: string; role: string }) {
  const isAssignedDriver = viewer?.role === 'DRIVER' && viewer.userId === row.driver_id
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
    paymentMethod: row.payment_method,
    receiptImageUrl: row.receipt_image_url,
    createdAt: row.created_at,
    driverId: row.driver_id,
    driverName: row.driver_first_name ? `${row.driver_first_name} ${row.driver_last_name}` : undefined,
    // PII: solo el repartidor asignado ve el nombre del cliente.
    clientName:
      isAssignedDriver && row.client_first_name
        ? `${row.client_first_name} ${row.client_last_name}`
        : undefined,
  }
}

// ── Contacto (Parte 1) ──
// Un solo punto de control: la contraparte del pedido (nombre + teléfono), solo
// en estados activos y solo para el cliente dueño o el repartidor asignado.
router.get('/orders/:id/contact', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<{
      client_id: string
      status: string
      driver_id: string | null
      client_first_name: string
      client_last_name: string
      client_phone: string
      driver_first_name: string | null
      driver_last_name: string | null
      driver_phone: string | null
    }>(
      `SELECT o.client_id, o.status, d.driver_id,
              cu.first_name AS client_first_name, cu.last_name AS client_last_name, cu.phone AS client_phone,
              du.first_name AS driver_first_name, du.last_name AS driver_last_name, du.phone AS driver_phone
       FROM orders o
       JOIN users cu ON cu.id = o.client_id
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users du ON du.id = d.driver_id
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!row) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    const user = req.user!
    const isOwner = row.client_id === user.userId
    const isAssignedDriver = !!row.driver_id && row.driver_id === user.userId
    const isTerminal = row.status === 'COMPLETED_CONFIRMED' || row.status === 'CANCELLED'

    if (user.role === 'PLATFORM_ADMIN' || isTerminal || (!isOwner && !isAssignedDriver)) {
      res.status(403).json({ error: 'Not allowed' })
      return
    }

    // Teléfono del repartidor sin pedido asignado: no existe contraparte.
    if (isOwner && !row.driver_id) {
      res.status(403).json({ error: 'No driver assigned' })
      return
    }

    const counterpart = isOwner
      ? {
          counterpartRole: 'DRIVER' as const,
          counterpartId: row.driver_id!,
          name: [row.driver_first_name, row.driver_last_name].filter(Boolean).join(' '),
          phone: row.driver_phone ?? '',
        }
      : {
          counterpartRole: 'CLIENT' as const,
          counterpartId: row.client_id,
          name: `${row.client_first_name} ${row.client_last_name}`,
          phone: row.client_phone,
        }

    // Nunca loguear phone en estos handlers.
    res.json({ ...counterpart, canCall: counterpart.phone.length > 0 })
  } catch (err) {
    console.error('[Orders] contact error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Fase 8: orden activa del repartidor ──
// El badge de mensajes del driver necesita saber su conversación activa sin
// recorrer la lista de available. Devuelve la asignada no terminal, si existe.
router.get('/orders/driver/active', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const row = await queryOne<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
       WHERE d.driver_id = $1
         AND o.status IN ('ASSIGNED', 'PURCHASING', 'IN_TRANSIT')
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [req.user!.userId]
    )

    res.json(row ? mapOrder(row, req.user) : null)
  } catch (err) {
    console.error('[Orders] driver active error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
