// ============================================================
// 2026-12-05: sin GPS, cuenta regresiva de 5 min con recordatorios
// ============================================================
// A los ASSIGNED_OFFLINE_WARN_MINUTES (2) sin posición se avisa "te quedan
// 5 min"; a los 3 y a 1 min se le recuerda; al terminar, el mandado vuelve a la
// lista. Antes, con el plazo de llegada vencido, se lo quitaban en el mismo
// momento del aviso.

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('plazo sin GPS con recordatorios', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let sweep: typeof import('../src/services/orderSweep')
  const cliente = randomUUID()
  const repartidor = randomUUID()
  const pedido = randomUUID()

  const sinGpsDesde = (min: number) =>
    db.query(`UPDATE driver_gps_track SET updated_at = now() - make_interval(secs => $2::float8 * 60) WHERE driver_id = $1`, [repartidor, min])

  const entrega = () =>
    db.queryOne<{ stale_warned_at: Date | null; stale_reason: string | null; stale_reminded_min: number | null; released_at: Date | null }>(
      `SELECT stale_warned_at, stale_reason, stale_reminded_min, released_at FROM deliveries WHERE order_id = $1 ORDER BY assigned_at DESC LIMIT 1`,
      [pedido],
    )

  before(async () => {
    db = await import('../src/db')
    sweep = await import('../src/services/orderSweep')
    const { setIo } = await import('../src/ws/io')
    setIo({ to: () => ({ emit: () => true, except: () => ({ emit: () => true }) }) } as never)
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
       VALUES ($1, $2, 'x', 'Cliente', 'Plazo', 'CLIENT'), ($3, $4, 'x', 'Repartidor', 'Plazo', 'DRIVER')`,
      [cliente, `${cliente}@prueba.local`, repartidor, `${repartidor}@prueba.local`],
    )
    // Recojo en Paita; el repartidor a ~1 km, fuera del radio de llegada.
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address, delivery_address,
                           pickup_lat, pickup_lng, delivery_lat, delivery_lng)
       VALUES ($1, $2, 'ASSIGNED', 'Prueba de plazo', 6, 'Recojo', 'Entrega', -5.0892, -81.1144, -5.0950, -81.1100)`,
      [pedido, cliente],
    )
    // Asignado hace 20 min y con el plazo de llegada ya vencido: es justo el
    // caso en que antes se lo quitaban al primer aviso.
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, assigned_at, arrive_by)
       VALUES ($1, $2, (now() - interval '20 minutes') AT TIME ZONE 'UTC', now() - interval '5 minutes')`,
      [pedido, repartidor],
    )
    await db.query(
      `INSERT INTO driver_gps_track (driver_id, is_online, last_lat, last_lng, updated_at)
       VALUES ($1, true, -5.0802, -81.1144, now())`,
      [repartidor],
    )
  })

  after(async () => {
    await db.query('DELETE FROM order_bids WHERE order_id = $1', [pedido])
    await db.query('DELETE FROM deliveries WHERE order_id = $1', [pedido])
    await db.query('DELETE FROM order_audit WHERE order_id = $1', [pedido])
    await db.query('DELETE FROM fact_pedidos WHERE pedido_id_original = $1', [pedido])
    await db.query('DELETE FROM orders WHERE id = $1', [pedido])
    await db.query('DELETE FROM driver_gps_track WHERE driver_id = $1', [repartidor])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[cliente, repartidor]])
    await db.pool.end()
  })

  test('a los 2 min sin GPS avisa, pero no se lo quita aunque el plazo de llegada venció', async () => {
    await sinGpsDesde(2.2)
    await sweep.avisarAsignadosLentos()
    await sweep.liberarAsignadosMuertos()
    const e = await entrega()
    assert.ok(e?.stale_warned_at, 'tiene que haber aviso')
    assert.equal(e?.stale_reason, 'offline')
    assert.equal(e?.stale_reminded_min, null, 'con ~5 min por delante no corresponde recordatorio todavía')
    assert.equal(e?.released_at, null)
  })

  test('recuerda a los 3 min y a 1 min, una sola vez cada uno', async () => {
    await sinGpsDesde(4.2)
    assert.equal(await sweep.recordarAsignadosLentos() >= 1, true)
    assert.equal((await entrega())?.stale_reminded_min, 3)
    await sweep.recordarAsignadosLentos()
    assert.equal((await entrega())?.stale_reminded_min, 3, 'no se repite')

    await sinGpsDesde(6.2)
    await sweep.recordarAsignadosLentos()
    assert.equal((await entrega())?.stale_reminded_min, 1)
    await sweep.liberarAsignadosMuertos()
    assert.equal((await entrega())?.released_at, null, 'todavía le queda tiempo')
  })

  test('si vuelve el GPS, el aviso se retira', async () => {
    await sinGpsDesde(0)
    await sweep.retirarAvisosDeGps()
    const e = await entrega()
    assert.equal(e?.stale_warned_at, null)
    assert.equal(e?.stale_reason, null)
    assert.equal(e?.stale_reminded_min, null)
  })

  test('a los 7 min sin GPS (2 + 5) se lo quita', async () => {
    await sinGpsDesde(7.2)
    await sweep.liberarAsignadosMuertos()
    assert.ok((await entrega())?.released_at, 'la entrega tiene que quedar liberada')
  })
})
