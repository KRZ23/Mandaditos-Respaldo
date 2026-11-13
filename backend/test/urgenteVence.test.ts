// ============================================================
// Plan 93: un urgente tiene su propio plazo antes de vencer
// ============================================================
// Un mandado normal vence a los ORDER_PENDING_TTL_MINUTES (10) de publicado. Un
// traspaso urgente, a los ORDER_URGENT_TTL_MINUTES (30) de quedar urgente: el
// admin necesita ese tiempo para coordinar con un repartidor.

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('plazo de los urgentes', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  const cliente = randomUUID()
  const pedidos: string[] = []

  async function pendiente(publicadoHaceMin: number, urgenteHaceMin: number | null): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address, delivery_address,
                           published_at, announced_at, urgent_at)
       VALUES ($1, $2, 'PENDING_ASSIGNMENT', 'Prueba de plazo', 6, 'Recojo', 'Entrega',
               now() - make_interval(mins => $3), now() - make_interval(mins => $3),
               CASE WHEN $4::int IS NULL THEN NULL ELSE now() - make_interval(mins => $4::int) END)`,
      [id, cliente, publicadoHaceMin, urgenteHaceMin],
    )
    return id
  }

  const sigue = async (id: string) =>
    (await db.queryOne<{ status: string }>('SELECT status FROM orders WHERE id = $1', [id]))?.status === 'PENDING_ASSIGNMENT'

  before(async () => {
    db = await import('../src/db')
    const { setIo } = await import('../src/ws/io')
    setIo({ to: () => ({ emit: () => true, except: () => ({ emit: () => true }) }) } as never)
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, role) VALUES ($1, $2, 'x', 'Cliente', 'Plazo', 'CLIENT')`,
      [cliente, `${cliente}@prueba.local`],
    )
  })

  after(async () => {
    await db.query('DELETE FROM order_audit WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM fact_pedidos WHERE pedido_id_original = ANY($1)', [pedidos])
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM users WHERE id = $1', [cliente])
    await db.pool.end()
  })

  test('un urgente de hace 5 min no vence aunque se publicó hace 15', async () => {
    const { expirarPendientes } = await import('../src/services/orderSweep')
    const urgente = await pendiente(15, 5)
    const normal = await pendiente(15, null)
    await expirarPendientes()
    assert.equal(await sigue(urgente), true)
    assert.equal(await sigue(normal), false, 'el normal sí vence a los 10 min')
  })

  test('un urgente vence a los 30 min de quedar urgente', async () => {
    const { expirarPendientes } = await import('../src/services/orderSweep')
    const viejo = await pendiente(40, 31)
    await expirarPendientes()
    assert.equal(await sigue(viejo), false)
  })
})
