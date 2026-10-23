// ============================================================
// Pruebas del código de recojo de Courier
// ============================================================
// El repartidor asignado pide su código y se lo muestra al local; el local lo
// ingresa en su panel y con eso le entrega la comida: el pedido pasa a
// PICKED_UP sin que el repartidor marque nada.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'

describe('código de recojo', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  const ids = { driver: randomUUID(), otro: randomUUID(), cliente: randomUUID(), owner: randomUUID() }
  const tok: Record<keyof typeof ids, string> = { driver: '', otro: '', cliente: '', owner: '' }
  const pedidos: string[] = []

  const post = (p: string, t: string, b?: unknown) =>
    fetch(`${base}${p}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: JSON.stringify(b ?? {}),
    })

  async function crearPedido(orderStatus = 'ASSIGNED', moStatus = 'READY'): Promise<string> {
    const id = randomUUID()
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, payment_status)
       VALUES ($1, $2, 'MERCHANT', $3, $4, '1x Prueba', 5, 'Local', 'Casa', 'paid')`,
      [id, ids.cliente, MERCHANT, orderStatus],
    )
    pedidos.push(id)
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at, ready_at)
       VALUES ($1, $2, $3::varchar, 10, now(), CASE WHEN $3::varchar = 'READY' THEN now() END)`,
      [id, MERCHANT, moStatus],
    )
    await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'ASSIGNED')`, [
      id,
      ids.driver,
    ])
    return id
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default
    const merchantOrders = (await import('../src/routes/merchantOrders')).default

    const sufijo = randomBytes(4).toString('hex')
    const roles: Record<keyof typeof ids, string> = {
      driver: 'DRIVER',
      otro: 'DRIVER',
      cliente: 'CLIENT',
      owner: 'MERCHANT',
    }
    for (const k of Object.keys(ids) as (keyof typeof ids)[]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Recojo', '999000333', $3)`,
        [ids[k], `${k}-${sufijo}@prueba.local`, roles[k]],
      )
      tok[k] = generateToken({ userId: ids[k], email: k, role: roles[k] as never, tokenVersion: 0 })
    }
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [
      MERCHANT,
      ids.owner,
    ])

    const app = express()
    app.use(express.json())
    app.use(merchantOrders)
    server = http.createServer(app)
    setIo(new Server(server) as never)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query(`DELETE FROM deliveries WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_orders WHERE order_id = ANY($1)`, [pedidos])
    await db.query(
      `DELETE FROM fact_pedidos f USING dim_usuarios d
        WHERE f.usuario_key = d.usuario_key AND d.usuario_id = ANY($1)`,
      [Object.values(ids)],
    )
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_users WHERE user_id = $1`, [ids.owner])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [Object.values(ids)])
    await db.query(`DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)`, [Object.values(ids)])
    await db.pool?.end()
  })

  test('solo el repartidor asignado pide el código', async () => {
    const orderId = await crearPedido()
    const ajeno = await post(`/orders/${orderId}/pickup-code`, tok.otro)
    assert.equal(ajeno.status, 403)

    const r = await post(`/orders/${orderId}/pickup-code`, tok.driver)
    assert.equal(r.status, 201)
    const { code } = (await r.json()) as { code: string }
    assert.match(code, /^\d{6}$/)
  })

  test('el local lo ingresa: errado no pasa; correcto entrega y deja el pedido recogido', async () => {
    const orderId = await crearPedido()

    const sinCodigo = await post(`/merchant/${MERCHANT}/orders/${orderId}/pickup-code/verify`, tok.owner, {
      code: '123456',
    })
    assert.equal(sinCodigo.status, 409)
    assert.equal(((await sinCodigo.json()) as { code: string }).code, 'sin_codigo')

    const { code } = (await (await post(`/orders/${orderId}/pickup-code`, tok.driver)).json()) as { code: string }

    const errado = await post(`/merchant/${MERCHANT}/orders/${orderId}/pickup-code/verify`, tok.owner, {
      code: code === '000000' ? '111111' : '000000',
    })
    assert.equal(errado.status, 409)
    assert.equal(((await errado.json()) as { code: string }).code, 'incorrecto')

    const ok = await post(`/merchant/${MERCHANT}/orders/${orderId}/pickup-code/verify`, tok.owner, { code })
    assert.equal(ok.status, 200)

    const fila = await db.queryOne<{ status: string; mo_status: string; verificado: boolean; delivery: string }>(
      `SELECT o.status, mo.status AS mo_status, (mo.pickup_code_verified_at IS NOT NULL) AS verificado,
              d.status AS delivery
         FROM orders o JOIN merchant_orders mo ON mo.order_id = o.id
         JOIN deliveries d ON d.order_id = o.id
        WHERE o.id = $1`,
      [orderId],
    )
    assert.equal(fila?.status, 'PICKED_UP')
    assert.equal(fila?.mo_status, 'PICKED_UP')
    assert.equal(fila?.verificado, true)
    assert.equal(fila?.delivery, 'ARRIVED_TO_PICKUP')

    // Ya entregado: no hay otro código que pedir.
    const otra = await post(`/orders/${orderId}/pickup-code`, tok.driver)
    assert.equal(otra.status, 409)
  })

  test('sin repartidor asignado no hay código', async () => {
    const orderId = await crearPedido('PENDING_ASSIGNMENT')
    const r = await post(`/merchant/${MERCHANT}/orders/${orderId}/pickup-code/verify`, tok.owner, {
      code: '123456',
    })
    assert.equal(r.status, 409)
    assert.equal(((await r.json()) as { code: string }).code, 'mal_estado')
  })
})
