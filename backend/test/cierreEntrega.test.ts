// ============================================================
// 2026-11-12: el código de entrega validado cierra el mandado
// ============================================================
// Terminar la entrega la da por recibida de una vez (ya no queda en DELIVERED
// esperando que el cliente toque "Confirmar"), y si el repartidor no desliza,
// el barrido la cierra a los DELIVERY_AUTO_CLOSE_MINUTES. Sin código, nunca.

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Server } from 'socket.io'
import { createServer } from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('cierre de la entrega', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let cierre: typeof import('../src/services/cierreEntrega')
  const io = new Server(createServer())
  const cliente = randomUUID()
  const driver = randomUUID()
  const otro = randomUUID()
  const pedidos: string[] = []

  before(async () => {
    db = await import('../src/db')
    cierre = await import('../src/services/cierreEntrega')
    ;(await import('../src/ws/io')).setIo(io)
    for (const [id, role] of [[cliente, 'CLIENT'], [driver, 'DRIVER'], [otro, 'DRIVER']]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Cierre', $3)`,
        [id, `${id}@prueba.local`, role],
      )
    }
  })

  after(async () => {
    if (!db) return
    await db.query('DELETE FROM order_audit WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM payments WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM deliveries WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[cliente, driver, otro]])
    io.close()
    await db.pool.end()
  })

  /** Un mandado en camino; `validadoHace` en minutos, o null sin código validado. */
  async function enCamino(validadoHace: number | null): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address, delivery_address,
                           delivery_code_hash, delivery_code_expires_at, delivery_code_verified_at)
       VALUES ($1, $2, 'IN_TRANSIT', 'Prueba', 5, 'A', 'B', 'hash', now() + interval '10 minutes',
               CASE WHEN $3::int IS NULL THEN NULL ELSE now() - ($3::int || ' minutes')::interval END)`,
      [id, cliente, validadoHace],
    )
    await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'ARRIVED_TO_DROPOFF')`, [id, driver])
    await db.query(`INSERT INTO payments (order_id, total_amount, status) VALUES ($1, 5, 'AUTHORIZED')`, [id])
    return id
  }

  const estado = (id: string) =>
    db.queryOne<{ status: string; delivery_code_hash: string | null; delivered_at: Date | null; pago: string; auditado: boolean }>(
      `SELECT o.status, o.delivery_code_hash, d.delivered_at, p.status AS pago,
              EXISTS (SELECT 1 FROM order_audit a WHERE a.order_id = o.id AND a.action = 'ORDER_COMPLETED') AS auditado
         FROM orders o JOIN deliveries d ON d.order_id = o.id JOIN payments p ON p.order_id = o.id
        WHERE o.id = $1`,
      [id],
    )

  test('con el código validado, terminar la deja recibida de una vez', async () => {
    const id = await enCamino(0)
    const r = await cierre.completarEntrega(id, 'DRIVER', driver)
    assert.equal(r?.driverId, driver)
    const e = await estado(id)
    assert.equal(e?.status, 'COMPLETED_CONFIRMED')
    assert.equal(e?.delivery_code_hash, null)
    assert.ok(e?.delivered_at)
    assert.equal(e?.pago, 'PAID')
    assert.equal(e?.auditado, true)
  })

  test('sin código validado no se cierra', async () => {
    const id = await enCamino(null)
    assert.equal(await cierre.completarEntrega(id, 'DRIVER', driver), null)
    assert.equal((await estado(id))?.status, 'IN_TRANSIT')
  })

  test('otro repartidor no puede cerrarla', async () => {
    const id = await enCamino(0)
    assert.equal(await cierre.completarEntrega(id, 'DRIVER', otro), null)
    assert.equal((await estado(id))?.status, 'IN_TRANSIT')
  })

  test('cerrar dos veces no duplica nada', async () => {
    const id = await enCamino(0)
    assert.ok(await cierre.completarEntrega(id, 'DRIVER', driver))
    assert.equal(await cierre.completarEntrega(id, 'AUTO'), null)
    const n = await db.queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM order_audit WHERE order_id = $1 AND action = 'ORDER_COMPLETED'`,
      [id],
    )
    assert.equal(n?.n, 1)
  })

  test('el barrido solo toma las que llevan el plazo con el código validado', async () => {
    const vieja = await enCamino(6)
    const reciente = await enCamino(1)
    const sinCodigo = await enCamino(null)
    const ids = await cierre.entregasPorCerrar(5)
    assert.ok(ids.includes(vieja))
    assert.ok(!ids.includes(reciente))
    assert.ok(!ids.includes(sinCodigo))
    assert.ok(await cierre.completarEntrega(vieja, 'AUTO'))
    assert.equal((await estado(vieja))?.status, 'COMPLETED_CONFIRMED')
  })
})
