// ============================================================
// Plan 93, fase 2: urgencia del traspaso y asignación desde el admin
// ============================================================

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
process.env.JWT_SECRET ||= 'solo-pruebas-locales-asignacion-0123456789'

describe('urgencia y asignación del admin', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let server: http.Server
  let base = ''
  let tokAdmin = ''
  const admin = randomUUID()
  const cliente = randomUUID()
  // en línea, desconectado, ocupado, bloqueado con el cliente, y otro en línea para la carrera
  const enLinea = randomUUID()
  const desconectado = randomUUID()
  const ocupado = randomUUID()
  const bloqueado = randomUUID()
  const rival = randomUUID()
  const conductores = [enLinea, desconectado, ocupado, bloqueado, rival]
  const pedidos: string[] = []

  async function pedido(status = 'PENDING_ASSIGNMENT'): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address, delivery_address,
                           pickup_lat, pickup_lng, published_at, announced_at)
       VALUES ($1, $2, $3, 'Prueba de asignación', 7, 'Recojo', 'Entrega', -5.0892, -81.1144,
               now() - interval '1 minute', now())`,
      [id, cliente, status],
    )
    return id
  }

  const asignar = (orderId: string, driverId: string, reason = 'Coordinado por teléfono con el repartidor') =>
    fetch(`${base}/admin/orders/${orderId}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAdmin}` },
      body: JSON.stringify({ driverId, reason }),
    })

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    setIo({ to: () => ({ emit: () => true, except: () => ({ emit: () => true }) }) } as never)
    const express = (await import('express')).default
    const adminActions = (await import('../src/routes/adminActions')).default

    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
       VALUES ($1, $2, 'x', 'Admin', 'Prueba', 'PLATFORM_ADMIN'), ($3, $4, 'x', 'Cliente', 'Prueba', 'CLIENT')`,
      [admin, `${admin}@prueba.local`, cliente, `${cliente}@prueba.local`],
    )
    for (const id of conductores) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, role) VALUES ($1, $2, 'x', 'Repartidor', 'Prueba', 'DRIVER')`,
        [id, `${id}@prueba.local`],
      )
      await db.query(
        `INSERT INTO driver_gps_track (driver_id, is_online, last_lat, last_lng, updated_at)
         VALUES ($1, $2, -5.0895, -81.114, now())`,
        [id, id !== desconectado],
      )
    }
    // Ocupado: ya tiene una entrega viva.
    const suya = await pedido('ASSIGNED')
    await db.query(`INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2)`, [suya, ocupado])
    await db.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [cliente, bloqueado])

    tokAdmin = generateToken({ userId: admin, email: 'a', role: 'PLATFORM_ADMIN', tokenVersion: 0 })
    const app = express()
    app.use(express.json())
    app.use(adminActions)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query('DELETE FROM admin_audit WHERE target_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM order_suggestions WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM order_audit WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM order_bids WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM deliveries WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM user_blocks WHERE blocker_id = $1', [cliente])
    await db.query('DELETE FROM driver_gps_track WHERE driver_id = ANY($1)', [conductores])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[admin, cliente, ...conductores]])
    await db.pool.end()
  })

  test('rechaza al desconectado, al ocupado y al bloqueado, con su motivo', async () => {
    const id = await pedido()
    for (const [driver, code] of [
      [desconectado, 'driver_offline'],
      [ocupado, 'driver_busy'],
      [bloqueado, 'driver_blocked'],
    ]) {
      const r = await asignar(id, driver)
      assert.equal(r.status, 409)
      assert.equal((await r.json()).code, code)
    }
  })

  test('sin motivo suficiente no asigna', async () => {
    const id = await pedido()
    const r = await asignar(id, enLinea, 'corto')
    assert.equal(r.status, 400)
  })

  test('candidatos: solo los asignables, del más cercano al más lejano', async () => {
    const id = await pedido()
    // El rival queda unos 2 km más lejos del recojo que el que está en línea.
    await db.query(`UPDATE driver_gps_track SET last_lat = -5.07, last_lng = -81.10 WHERE driver_id = $1`, [rival])
    const r = await fetch(`${base}/admin/orders/${id}/candidates`, { headers: { Authorization: `Bearer ${tokAdmin}` } })
    assert.equal(r.status, 200)
    const lista: { driverId: string; distanceMeters: number }[] = await r.json()
    const nuestros = lista.filter((c) => conductores.includes(c.driverId)).map((c) => c.driverId)
    assert.deepEqual(nuestros, [enLinea, rival])
    await db.query(`UPDATE driver_gps_track SET last_lat = -5.0895, last_lng = -81.114 WHERE driver_id = $1`, [rival])
  })

  test('asigna a la tarifa publicada, limpia la urgencia, rechaza las ofertas vivas y audita', async () => {
    const id = await pedido()
    await db.query(`UPDATE orders SET urgent_at = now() WHERE id = $1`, [id])
    await db.query(
      `INSERT INTO order_bids (order_id, driver_id, amount, published_fee, expires_at)
       VALUES ($1, $2, 9, 7, now() + interval '2 minutes')`,
      [id, rival],
    )
    const r = await asignar(id, enLinea)
    assert.equal(r.status, 200)
    assert.equal((await r.json()).deliveryFee, 7)

    const o = await db.queryOne<{ status: string; urgent_at: Date | null }>('SELECT status, urgent_at FROM orders WHERE id = $1', [id])
    assert.equal(o?.status, 'ASSIGNED')
    assert.equal(o?.urgent_at, null)
    const d = await db.queryOne<{ driver_id: string }>('SELECT driver_id FROM deliveries WHERE order_id = $1 AND released_at IS NULL', [id])
    assert.equal(d?.driver_id, enLinea)
    const b = await db.queryOne<{ status: string }>('SELECT status FROM order_bids WHERE order_id = $1', [id])
    assert.equal(b?.status, 'REJECTED')
    const a = await db.queryOne<{ action: string }>('SELECT action FROM admin_audit WHERE target_id = $1', [id])
    assert.equal(a?.action, 'ORDER_ASSIGNED')

    // Ya tiene dueño: una segunda asignación no pasa.
    const otra = await asignar(id, rival)
    assert.equal(otra.status, 409)
    assert.equal((await otra.json()).code, 'order_gone')
  })

  test('carrera: el admin asigna mientras el cliente elige una oferta; gana uno solo', async () => {
    const { acceptBid } = await import('../src/services/bids')
    const { asignarDirecto } = await import('../src/services/asignacion')
    // Libera al de la prueba anterior para que vuelva a estar disponible.
    await db.query(`UPDATE orders SET status = 'COMPLETED_CONFIRMED' WHERE id = ANY($1) AND status = 'ASSIGNED'`, [pedidos])
    const id = await pedido()
    const bid = await db.queryOne<{ id: string }>(
      `INSERT INTO order_bids (order_id, driver_id, amount, published_fee, expires_at)
       VALUES ($1, $2, 7, 7, now() + interval '2 minutes') RETURNING id`,
      [id, rival],
    )
    const [porCliente, porAdmin] = await Promise.all([acceptBid(id, bid!.id), asignarDirecto(id, enLinea)])
    assert.equal([porCliente.ok, porAdmin.ok].filter(Boolean).length, 1)
    const vivas = await db.queryOne<{ n: number }>(
      'SELECT count(*)::int AS n FROM deliveries WHERE order_id = $1 AND released_at IS NULL',
      [id],
    )
    assert.equal(vivas?.n, 1)
  })

  test('soltar: se sugiere al más cercano libre; sin nadie libre, queda urgente', async () => {
    const { releaseDelivery } = await import('../src/services/orderRelease')
    await db.query(`UPDATE orders SET status = 'COMPLETED_CONFIRMED' WHERE id = ANY($1) AND status = 'ASSIGNED'`, [pedidos])

    const soltar = (orderId: string) =>
      releaseDelivery({
        orderId,
        reason: 'DRIVER_PERCANCE',
        notes: 'Se le malogró la moto',
        trigger: 'sweep',
        maxReleases: 3,
        reasonAlAgotar: 'DRIVER_PERCANCE',
      })

    // Hay repartidores libres cerca: se le sugiere a uno, no queda urgente. En la
    // corrida completa otras pruebas tienen repartidores en línea en la misma
    // zona, así que no se exige cuál: sí que no sea quien lo soltó ni uno de
    // los que no se pueden asignar.
    const conCandidato = await pedido('IN_TRANSIT')
    await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'IN_TRANSIT')`, [conCandidato, enLinea])
    const r1 = await soltar(conCandidato)
    assert.equal(r1.urgente, false)
    const s1 = await db.queryOne<{ driver_id: string }>(
      `SELECT driver_id FROM order_suggestions WHERE order_id = $1 AND outcome = 'PENDING'`,
      [conCandidato],
    )
    assert.ok(s1, 'debe haber una sugerencia viva')
    assert.ok(![enLinea, desconectado, bloqueado].includes(s1!.driver_id))

    // Nadie libre a menos de SUGGEST_RADIUS_KM: el recojo está en Lima, lejos de
    // todos. Urgente en el acto, y el panel lo muestra con ?urgent=1.
    const sinCandidato = await pedido('ASSIGNED')
    await db.query(`UPDATE orders SET pickup_lat = -12.0464, pickup_lng = -77.0428 WHERE id = $1`, [sinCandidato])
    await db.query(`INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2)`, [sinCandidato, enLinea])
    const r2 = await soltar(sinCandidato)
    assert.equal(r2.urgente, true)
    const o2 = await db.queryOne<{ urgent_at: Date | null }>('SELECT urgent_at FROM orders WHERE id = $1', [sinCandidato])
    assert.notEqual(o2?.urgent_at, null)

    const lista = await (await fetch(`${base}/admin/orders?urgent=1`, { headers: { Authorization: `Bearer ${tokAdmin}` } })).json()
    const ids = lista.map((o: { id: string }) => o.id)
    assert.ok(ids.includes(sinCandidato))
    assert.ok(!ids.includes(conCandidato))
  })
})
