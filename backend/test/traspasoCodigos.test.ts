// ============================================================
// Plan 93, fase 0: qué pasa con los códigos cuando un repartidor suelta
// ============================================================
// El código de recojo es del pedido, no de quien lo pidió: si no se anula al
// soltar, el que se fue podía mostrarlo en el local y llevarse la comida de un
// mandado que ya no es suyo. El de entrega vive en `orders` y es del cliente:
// un relevo no lo toca.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'

describe('códigos al soltar un mandado', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let db: typeof import('../src/db')
  let releaseDelivery: typeof import('../src/services/orderRelease').releaseDelivery
  const cliente = randomUUID()
  const driver = randomUUID()
  const pedidos: string[] = []

  before(async () => {
    db = await import('../src/db')
    ;({ releaseDelivery } = await import('../src/services/orderRelease'))
    for (const [id, role] of [[cliente, 'CLIENT'], [driver, 'DRIVER']]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Codigos', $3)`,
        [id, `${id}@prueba.local`, role],
      )
    }
  })

  after(async () => {
    await db.query('DELETE FROM order_audit WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM deliveries WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM merchant_orders WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[cliente, driver]])
    await db.pool.end()
  })

  async function pedidoConCodigos(orderStatus: string, recojoVerificado: boolean): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, payment_status,
                           delivery_code_hash, delivery_code_expires_at)
       VALUES ($1, $2, 'MERCHANT', $3, $4, '1x Prueba', 5, 'Local', 'Casa', 'paid',
               'hash-de-entrega', now() + interval '10 minutes')`,
      [id, cliente, MERCHANT, orderStatus],
    )
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at, ready_at,
                                    pickup_code_hash, pickup_code_expires_at, pickup_code_verified_at)
       VALUES ($1, $2, $3, 10, now(), now(), 'hash-de-recojo', now() + interval '10 minutes',
               CASE WHEN $4 THEN now() END)`,
      [id, MERCHANT, recojoVerificado ? 'PICKED_UP' : 'READY', recojoVerificado],
    )
    await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'ASSIGNED')`, [id, driver])
    return id
  }

  const soltar = (orderId: string) =>
    releaseDelivery({
      orderId,
      driverId: driver,
      reason: 'DRIVER_PERCANCE',
      notes: 'Se pinchó la llanta camino al local',
      trigger: 'driver',
      maxReleases: 3,
      reasonAlAgotar: 'DRIVER_PERCANCE',
    })

  test('sin recoger: el código de recojo se anula y el de entrega sigue', async () => {
    const id = await pedidoConCodigos('ASSIGNED', false)
    const r = await soltar(id)
    assert.ok(r.ok)

    const mo = await db.queryOne<{ pickup_code_hash: string | null; pickup_code_expires_at: Date | null }>(
      'SELECT pickup_code_hash, pickup_code_expires_at FROM merchant_orders WHERE order_id = $1',
      [id],
    )
    assert.equal(mo?.pickup_code_hash, null)
    assert.equal(mo?.pickup_code_expires_at, null)

    const o = await db.queryOne<{ delivery_code_hash: string | null; status: string }>(
      'SELECT delivery_code_hash, status FROM orders WHERE id = $1',
      [id],
    )
    assert.equal(o?.delivery_code_hash, 'hash-de-entrega')
    assert.equal(o?.status, 'PENDING_ASSIGNMENT')
  })

  test('ya recogido: el recojo verificado no se toca', async () => {
    const id = await pedidoConCodigos('PICKED_UP', true)
    const r = await soltar(id)
    assert.ok(r.ok)
    const mo = await db.queryOne<{ pickup_code_hash: string | null }>(
      'SELECT pickup_code_hash FROM merchant_orders WHERE order_id = $1',
      [id],
    )
    assert.equal(mo?.pickup_code_hash, 'hash-de-recojo')
  })
})
