import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('rechazo de ofertas', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let rejectBid: typeof import('../src/services/bids').rejectBid
  const clientId = randomUUID()
  const driverId = randomUUID()
  const orderId = randomUUID()

  before(async () => {
    db = await import('../src/db')
    ;({ rejectBid } = await import('../src/services/bids'))
    for (const [id, role] of [[clientId, 'CLIENT'], [driverId, 'DRIVER']]) {
      await db.query(`INSERT INTO users (id, email, password_hash, first_name, last_name, role)
        VALUES ($1, $2, 'test', 'Prueba', 'Ofertas', $3)`, [id, `${id}@prueba.local`, role])
    }
    await db.query('INSERT INTO orders (id, client_id, delivery_fee) VALUES ($1, $2, 5)', [orderId, clientId])
  })

  after(async () => {
    await db.query('DELETE FROM orders WHERE id = $1', [orderId])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[clientId, driverId]])
    await db.pool.end()
  })

  async function offer() {
    const id = randomUUID()
    await db.query(`INSERT INTO order_bids (id, order_id, driver_id, amount, published_fee, expires_at)
      VALUES ($1, $2, $3, 5, 5, now() + interval '2 minutes')`, [id, orderId, driverId])
    return id
  }

  test('rechaza una oferta viva una sola vez', async () => {
    const id = await offer()
    assert.equal(await rejectBid(orderId, id), driverId)
    assert.equal(await rejectBid(orderId, id), null)
    const row = await db.queryOne<{ status: string }>('SELECT status FROM order_bids WHERE id = $1', [id])
    assert.equal(row?.status, 'REJECTED')
  })

  test('no rechaza una oferta de otro pedido', async () => {
    const id = await offer()
    assert.equal(await rejectBid(randomUUID(), id), null)
    assert.equal(await rejectBid(orderId, id), driverId)
  })

  test('respeta la aceptación concurrente bajo el lock del repartidor', async () => {
    const id = await offer()
    const connection = await db.pool.connect()
    let pending: Promise<string | null> | undefined
    try {
      await connection.query('BEGIN')
      await connection.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [driverId])
      pending = rejectBid(orderId, id)
      assert.equal(await Promise.race([
        pending.then(() => 'finished'), delay(150).then(() => 'waiting'),
      ]), 'waiting', 'rechazar debe esperar mientras aceptar tiene el lock')
      await connection.query("UPDATE order_bids SET status = 'ACCEPTED' WHERE id = $1", [id])
      await connection.query('COMMIT')
      assert.equal(await pending, null)
      const row = await db.queryOne<{ status: string }>('SELECT status FROM order_bids WHERE id = $1', [id])
      assert.equal(row?.status, 'ACCEPTED')
    } finally {
      await connection.query('ROLLBACK')
      connection.release()
      await pending
    }
  })
})
