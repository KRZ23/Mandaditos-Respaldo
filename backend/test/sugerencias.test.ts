// ============================================================
// Plan 93, fase 3: sugerir el traspaso al repartidor más cercano
// ============================================================
// Cada archivo de prueba corre en su propio proceso: la variable se fija antes
// de importar nada, porque la config se lee al cargar el módulo.
process.env.SUGGEST_MAX_CANDIDATES = '3'
process.env.SUGGEST_WINDOW_SECONDS = '60'
process.env.JWT_SECRET ||= 'solo-pruebas-locales-sugerencias-0123456789'

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('sugerencias de traspaso', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let sug: typeof import('../src/services/sugerencias')
  let releaseDelivery: typeof import('../src/services/orderRelease').releaseDelivery
  const emitidos: { sala: string; evento: string; datos: unknown }[] = []
  const cliente = randomUUID()
  const soltador = randomUUID()
  // A: a ~30 m del punto de traspaso, B: a ~300 m, C: a ~1,2 km.
  const A = randomUUID()
  const B = randomUUID()
  const C = randomUUID()
  const conductores = [soltador, A, B, C]
  const pedidos: string[] = []

  async function pedidoEnCamino(): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address, delivery_address,
                           pickup_lat, pickup_lng, published_at, announced_at)
       VALUES ($1, $2, 'IN_TRANSIT', 'Prueba de sugerencias', 6, 'Recojo', 'Entrega', -5.0892, -81.1144,
               now() - interval '10 minutes', now() - interval '10 minutes')`,
      [id, cliente],
    )
    await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'IN_TRANSIT')`, [id, soltador])
    return id
  }

  const soltar = (orderId: string) =>
    releaseDelivery({
      orderId,
      driverId: soltador,
      reason: 'DRIVER_PERCANCE',
      notes: 'Choqué y no puedo seguir',
      trigger: 'driver',
      maxReleases: 3,
      reasonAlAgotar: 'DRIVER_PERCANCE',
    })

  const pendiente = (orderId: string) =>
    db.queryOne<{ driver_id: string; rank: number }>(
      `SELECT driver_id, rank FROM order_suggestions WHERE order_id = $1 AND outcome = 'PENDING'`,
      [orderId],
    )

  const estado = (orderId: string) =>
    db.queryOne<{ status: string; urgent_at: Date | null; announced_at: Date | null }>(
      'SELECT status, urgent_at, announced_at FROM orders WHERE id = $1',
      [orderId],
    )

  before(async () => {
    db = await import('../src/db')
    const { setIo } = await import('../src/ws/io')
    const sala = (s: string) => ({
      emit: (evento: string, datos: unknown) => {
        emitidos.push({ sala: s, evento, datos })
        return true
      },
      except: () => ({ emit: () => true }),
    })
    setIo({ to: sala } as never)
    sug = await import('../src/services/sugerencias')
    ;({ releaseDelivery } = await import('../src/services/orderRelease'))

    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, role) VALUES ($1, $2, 'x', 'Cliente', 'Prueba', 'CLIENT')`,
      [cliente, `${cliente}@prueba.local`],
    )
    const posiciones: Record<string, [number, number]> = {
      [soltador]: [-5.0892, -81.1144],
      [A]: [-5.0895, -81.1144],
      [B]: [-5.092, -81.1144],
      [C]: [-5.1, -81.1144],
    }
    for (const id of conductores) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, role) VALUES ($1, $2, 'x', 'Repartidor', 'Prueba', 'DRIVER')`,
        [id, `${id}@prueba.local`],
      )
      await db.query(
        `INSERT INTO driver_gps_track (driver_id, is_online, last_lat, last_lng, updated_at) VALUES ($1, true, $2, $3, now())`,
        [id, ...posiciones[id]],
      )
    }
  })

  after(async () => {
    if (!db) return
    await db.query('DELETE FROM order_suggestions WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM order_audit WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM order_bids WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM deliveries WHERE order_id = ANY($1)', [pedidos])
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM driver_gps_track WHERE driver_id = ANY($1)', [conductores])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[cliente, ...conductores]])
    await db.pool.end()
  })

  let p1 = ''

  test('al soltar se le sugiere al más cercano (no a quien lo soltó) y se retiene para los demás', async () => {
    p1 = await pedidoEnCamino()
    const r = await soltar(p1)
    assert.ok(r.ok)
    assert.equal(r.urgente, false)
    assert.equal((await pendiente(p1))?.driver_id, A)

    // La hoja le llega solo a él. El aviso sale después del commit, en segundo
    // plano (una push lenta no puede frenar la liberación): se espera un poco.
    const llego = () => emitidos.some((e) => e.sala === `user:${A}` && e.evento === 'order:suggested')
    for (let i = 0; i < 50 && !llego(); i++) await new Promise((r) => setTimeout(r, 20))
    assert.ok(llego())
    assert.ok(!emitidos.some((e) => e.evento === 'order:suggested' && e.sala !== `user:${A}`))

    // Retenido: el barrido no lo anuncia, la bolsa de B no lo muestra y B no puede ofertar.
    const { publicarPendientes } = await import('../src/services/orderSweep')
    await publicarPendientes()
    assert.equal((await estado(p1))?.announced_at, null)
    const visibleParaB = await db.queryOne(
      `SELECT 1 FROM orders o WHERE o.id = $1 AND NOT ${sug.sqlReservadoParaOtro('o', '$2')}`,
      [p1, B],
    )
    assert.equal(visibleParaB, null)
    const { placeBid } = await import('../src/services/bids')
    assert.deepEqual(await placeBid(p1, B, 6), { ok: false, error: 'order_gone' })
  })

  test('si dice que no, pasa en el acto al siguiente más cercano', async () => {
    const r = await sug.responderSugerencia(p1, A, false)
    assert.ok(r.ok)
    assert.equal((await pendiente(p1))?.driver_id, B)
  })

  test('si no responde a tiempo, el barrido pasa al siguiente', async () => {
    await db.query(
      `UPDATE order_suggestions SET expires_at = now() - interval '1 second' WHERE order_id = $1 AND outcome = 'PENDING'`,
      [p1],
    )
    await sug.escalarSugerencias()
    assert.equal((await pendiente(p1))?.driver_id, C)
    assert.ok(emitidos.some((e) => e.sala === `user:${B}` && e.evento === 'order:suggestion-gone'))
  })

  test('aceptar lo asigna directo, a la tarifa publicada', async () => {
    const r = await sug.responderSugerencia(p1, C, true)
    assert.ok(r.ok && 'deliveryId' in r)
    const o = await db.queryOne<{ status: string; delivery_fee: string }>(
      'SELECT status, delivery_fee FROM orders WHERE id = $1',
      [p1],
    )
    assert.equal(o?.status, 'ASSIGNED')
    assert.equal(Number(o?.delivery_fee), 6)
    const d = await db.queryOne<{ driver_id: string }>(
      'SELECT driver_id FROM deliveries WHERE order_id = $1 AND released_at IS NULL',
      [p1],
    )
    assert.equal(d?.driver_id, C)
    const fila = await db.queryOne<{ outcome: string }>(
      `SELECT outcome FROM order_suggestions WHERE order_id = $1 AND driver_id = $2`,
      [p1, C],
    )
    assert.equal(fila?.outcome, 'ACCEPTED')
  })

  test('si lo asigna otro camino (el admin), la sugerencia se cierra y se le avisa', async () => {
    const p2 = await pedidoEnCamino()
    await soltar(p2)
    assert.equal((await pendiente(p2))?.driver_id, A)
    const { asignarDirecto, avisarAsignacion } = await import('../src/services/asignacion')
    const r = await asignarDirecto(p2, B)
    assert.ok(r.ok)
    if (r.ok) {
      assert.deepEqual(r.superseded, [A])
      await avisarAsignacion(p2, r, 'ADMIN')
    }
    const fila = await db.queryOne<{ outcome: string }>(
      `SELECT outcome FROM order_suggestions WHERE order_id = $1 AND driver_id = $2`,
      [p2, A],
    )
    assert.equal(fila?.outcome, 'SUPERSEDED')
    assert.ok(
      emitidos.some(
        (e) => e.sala === `user:${A}` && e.evento === 'order:suggestion-gone' && (e.datos as { orderId: string }).orderId === p2,
      ),
    )
  })

  test('aceptar tarde no vale; y sin nadie más a quién ofrecérselo, queda urgente', async () => {
    // B y C ya tienen entrega: solo queda A.
    const p3 = await pedidoEnCamino()
    await soltar(p3)
    assert.equal((await pendiente(p3))?.driver_id, A)

    await db.query(
      `UPDATE order_suggestions SET expires_at = now() - interval '1 second' WHERE order_id = $1 AND outcome = 'PENDING'`,
      [p3],
    )
    const tarde = await sug.responderSugerencia(p3, A, true)
    assert.deepEqual(tarde, { ok: false, error: 'suggestion_gone' })

    await sug.escalarSugerencias()
    assert.equal(await pendiente(p3), null)
    const o = await estado(p3)
    assert.equal(o?.status, 'PENDING_ASSIGNMENT')
    assert.notEqual(o?.urgent_at, null)
    // Ya sin retención: el barrido lo anuncia a todos, como urgente.
    const { publicarPendientes } = await import('../src/services/orderSweep')
    await publicarPendientes()
    assert.notEqual((await estado(p3))?.announced_at, null)
  })
})
