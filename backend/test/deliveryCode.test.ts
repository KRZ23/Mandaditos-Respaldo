// ============================================================
// Pruebas del código de entrega obligatorio y límites de cliente
// ============================================================

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('código de entrega y límites de cliente', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let tokDriver = ''
  let tokCliente = ''
  const ids = {
    driver: randomUUID(),
    cliente: randomUUID(),
  }
  const ordersToClean: string[] = []

  const H = (t: string) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${t}` })
  const get = (p: string, t: string) => fetch(`${base}${p}`, { headers: H(t) })
  const post = (p: string, t: string, b?: unknown) =>
    fetch(`${base}${p}`, { method: 'POST', headers: H(t), body: JSON.stringify(b ?? {}) })
  const put = (p: string, t: string, b?: unknown) =>
    fetch(`${base}${p}`, { method: 'PUT', headers: H(t), body: JSON.stringify(b ?? {}) })

  async function crearPedido(kind: 'ERRAND' | 'MERCHANT' = 'ERRAND', status = 'IN_TRANSIT'): Promise<string> {
    const id = randomUUID()
    const merchantId = kind === 'MERCHANT' ? '44000000-0000-4000-8000-000000000001' : null
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, pickup_lat, pickup_lng, delivery_lat, delivery_lng)
       VALUES ($1, $2, $3, $4, $5, 'Test item', 5, 'Pickup Av 1', 'Delivery Av 2', -5.089, -81.114, -5.091, -81.116)`,
      [id, ids.cliente, kind, merchantId, status],
    )
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, status)
       VALUES ($1, $2, $3)`,
      [id, ids.driver, status === 'IN_TRANSIT' ? 'IN_TRANSIT' : 'ASSIGNED'],
    )
    ordersToClean.push(id)
    return id
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default
    const ordersRoutes = (await import('../src/routes/orders')).default
    const offlineRoutes = (await import('../src/routes/offline')).default

    const sufijo = randomBytes(4).toString('hex')
    for (const [id, rol, email] of [
      [ids.driver, 'DRIVER', `driver-${sufijo}@prueba.local`],
      [ids.cliente, 'CLIENT', `cliente-${sufijo}@prueba.local`],
    ]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Test', 'User', '999000222', $3)`,
        [id, email, rol],
      )
    }
    // Las pruebas de entrega ocurren en el destino, con GPS reciente para la
    // geocerca; de lo contrario se detienen antes de validar el código.
    await db.query(
      `INSERT INTO driver_gps_track (driver_id, is_online, last_lat, last_lng, updated_at)
       VALUES ($1, true, -5.091, -81.116, now())`,
      [ids.driver],
    )

    tokDriver = generateToken({ userId: ids.driver, email: 'd', role: 'DRIVER', tokenVersion: 0 })
    tokCliente = generateToken({ userId: ids.cliente, email: 'c', role: 'CLIENT', tokenVersion: 0 })

    const app = express()
    app.use(express.json())
    app.use(ordersRoutes)
    app.use(offlineRoutes)

    server = http.createServer(app)
    setIo(new Server(server) as any)
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any
        base = `http://127.0.0.1:${addr.port}`
        resolve()
      })
    })
  })

  after(async () => {
    if (ordersToClean.length > 0) {
      await db.query(`DELETE FROM deliveries WHERE order_id = ANY($1)`, [ordersToClean])
      await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [ordersToClean])
    }
    await db.query(`DELETE FROM driver_gps_track WHERE driver_id = $1`, [ids.driver])
    await db.query(`DELETE FROM users WHERE id IN ($1, $2)`, [ids.driver, ids.cliente])
    server?.close()
  })

  test('límite de mandados activos: pedidos MERCHANT no cuentan contra el límite', async () => {
    const { puedeCrearMandado } = await import('../src/services/clientLimits')
    const res1 = await puedeCrearMandado(ids.cliente)
    assert.equal(res1.ok, true)

    // Crear un pedido MERCHANT activo
    await crearPedido('MERCHANT', 'ASSIGNED')
    const res2 = await puedeCrearMandado(ids.cliente)
    assert.equal(res2.ok, true, 'Un pedido MERCHANT no debe bloquear pedir un mandado')

    // Los mandados sí ocupan hueco: hasta el tope (5 por defecto) se puede seguir pidiendo.
    const { MAX_ACTIVE_ORDERS_PER_CLIENT } = await import('../src/config/orderLifetime')
    for (let i = 1; i < MAX_ACTIVE_ORDERS_PER_CLIENT; i++) {
      await crearPedido('ERRAND', 'PENDING_ASSIGNMENT')
      assert.equal((await puedeCrearMandado(ids.cliente)).ok, true, `con ${i} mandado(s) vivo(s) todavía puede pedir`)
    }
    await crearPedido('ERRAND', 'PENDING_ASSIGNMENT')
    const res3 = await puedeCrearMandado(ids.cliente)
    assert.equal(res3.ok, false, `con ${MAX_ACTIVE_ORDERS_PER_CLIENT} mandados vivos llega al tope`)
    assert.equal(res3.motivo, 'too_many_active')
    assert.equal(res3.activos, MAX_ACTIVE_ORDERS_PER_CLIENT)
  })

  test('DELIVERED exige código de entrega verificado en cualquier pedido', async () => {
    const orderId = await crearPedido('ERRAND', 'IN_TRANSIT')

    // Intento 1: marcar DELIVERED sin haber verificado código
    const r1 = await put(`/orders/${orderId}/delivery-status`, tokDriver, { status: 'DELIVERED' })
    assert.equal(r1.status, 409)
    const err1 = (await r1.json()) as any
    assert.equal(err1.code, 'delivery_code_required')

    // Intento 2: verificar código cuando el cliente aún no lo generó
    const r2 = await post(`/orders/${orderId}/delivery-code/verify`, tokDriver, { code: '123456' })
    assert.equal(r2.status, 409)
    const err2 = (await r2.json()) as any
    assert.equal(err2.code, 'no_active_code')

    // Cliente genera el código
    const rGen = await post(`/orders/${orderId}/delivery-code`, tokCliente)
    assert.equal(rGen.status, 201)
    const { code } = (await rGen.json()) as { code: string }
    assert.match(code, /^\d{6}$/)

    // Intento 3: repartidor ingresa código incorrecto
    const rErr = await post(`/orders/${orderId}/delivery-code/verify`, tokDriver, { code: '000000' === code ? '111111' : '000000' })
    assert.equal(rErr.status, 409)
    const err3 = (await rErr.json()) as any
    assert.equal(err3.code, 'invalid_code')

    // Repartidor ingresa código correcto
    const rVer = await post(`/orders/${orderId}/delivery-code/verify`, tokDriver, { code })
    assert.equal(rVer.status, 200)

    // Ahora DELIVERED sí pasa, y desde el 2026-11-12 deja el mandado recibido:
    // el código validado es la confirmación del cliente.
    const rOk = await put(`/orders/${orderId}/delivery-status`, tokDriver, { status: 'DELIVERED' })
    assert.equal(rOk.status, 200)

    const finalOrder = await db.queryOne<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId])
    assert.equal(finalOrder?.status, 'COMPLETED_CONFIRMED')
  })

  test('offline sync descarta DELIVERED si el código no fue verificado', async () => {
    const orderId = await crearPedido('ERRAND', 'IN_TRANSIT')

    // Intento offline de marcar DELIVERED sin código verificado
    const ev = [
      {
        id: randomUUID(),
        type: 'STATUS_CHANGE',
        payload: { orderId, status: 'DELIVERED' },
        createdAt: new Date().toISOString(),
      },
    ]
    const rSync = await post('/offline/sync', tokDriver, ev)
    assert.equal(rSync.status, 200)

    // El pedido NO debe haber pasado a DELIVERED
    const orderBefore = await db.queryOne<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId])
    assert.equal(orderBefore?.status, 'IN_TRANSIT')

    // Cliente genera y repartidor verifica
    const rGen = await post(`/orders/${orderId}/delivery-code`, tokCliente)
    const { code } = (await rGen.json()) as { code: string }
    await post(`/orders/${orderId}/delivery-code/verify`, tokDriver, { code })

    // Ahora sync offline sí aplica DELIVERED
    const ev2 = [
      {
        id: randomUUID(),
        type: 'STATUS_CHANGE',
        payload: { orderId, status: 'DELIVERED' },
        createdAt: new Date().toISOString(),
      },
    ]
    const rSync2 = await post('/offline/sync', tokDriver, ev2)
    assert.equal(rSync2.status, 200)

    const orderAfter = await db.queryOne<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId])
    assert.equal(orderAfter?.status, 'COMPLETED_CONFIRMED')
  })
})
