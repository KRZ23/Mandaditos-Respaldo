// ============================================================
// Desglose de cancelados del panel (2026-12-02)
// ============================================================
// Se siembra el 7 de abril de 2019 —un día que ninguna otra prueba toca— con un
// cancelado de cada clase y se comprueba que la lista coincide con la tarjeta
// del Resumen y que cada uno trae la lectura que le corresponde.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'
import { lecturaCancelacion } from '../src/services/cancelados'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const DIA = '2019-04-07'

describe('lecturaCancelacion', () => {
  const base = { responsable: 'CLIENTE', nombreMotivo: 'El cliente canceló', anunciado: true, ofertas: 0, asignado: false, segundosEspera: 75 }

  test('antes de llegar a la flota es probable prueba o error', () => {
    const l = lecturaCancelacion({ ...base, anunciado: false, segundosEspera: 7 })
    assert.equal(l.tipo, 'ANTES_DE_PUBLICAR')
    assert.match(l.texto, /7 s/)
  })
  test('con repartidor elegido', () => {
    assert.equal(lecturaCancelacion({ ...base, ofertas: 1, asignado: true }).tipo, 'TRAS_ASIGNAR')
  })
  test('con ofertas no fue falta de respuesta', () => {
    const l = lecturaCancelacion({ ...base, ofertas: 2 })
    assert.equal(l.tipo, 'CON_OFERTAS')
    assert.match(l.texto, /2 ofertas/)
  })
  test('sin ofertas dice cuánto esperó', () => {
    const l = lecturaCancelacion(base)
    assert.equal(l.tipo, 'SIN_RESPUESTA')
    assert.match(l.texto, /1 min/)
  })
  test('lo que cancela el sistema usa el nombre del motivo', () => {
    const l = lecturaCancelacion({ ...base, responsable: 'SISTEMA', nombreMotivo: 'Nadie lo tomó' })
    assert.deepEqual(l, { tipo: 'SISTEMA', texto: 'Nadie lo tomó: se cerró a los 1 min.' })
  })
})

describe('GET /admin/reports/cancelados', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let adminTok = ''
  const ids = { cliente: randomUUID(), driver: randomUUID() }
  const pedidos: string[] = []

  const get = async <T>(p: string): Promise<{ status: number; body: T }> => {
    const r = await fetch(`${base}${p}`, { headers: { Authorization: `Bearer ${adminTok}` } })
    return { status: r.status, body: (await r.json()) as T }
  }

  /** Un mandado creado a `hora` (UTC) del día de prueba y cancelado `seg` segundos después. */
  async function cancelado(o: {
    hora: string
    seg: number
    anunciado: boolean
    ofertas?: boolean
    asignado?: boolean
    motivo?: string
    notas?: string
  }): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    const creado = `${DIA} ${o.hora}`
    await db.query(
      `INSERT INTO orders (id, client_id, status, item_description, delivery_fee, pickup_address,
                           delivery_address, route_km, created_at, published_at, announced_at)
       VALUES ($1, $2, 'PENDING_ASSIGNMENT', 'Llaves', 5, 'Origen', 'Destino', 1.5, $3::timestamp,
               $3::timestamp + interval '10 seconds',
               CASE WHEN $4 THEN $3::timestamptz + interval '12 seconds' END)`,
      [id, ids.cliente, creado, o.anunciado],
    )
    if (o.ofertas) {
      await db.query(
        `INSERT INTO order_bids (order_id, driver_id, amount, published_fee, status, created_at, expires_at)
         VALUES ($1, $2, 5, 5, $3, now(), now() + interval '2 minutes')`,
        [id, ids.driver, o.asignado ? 'ACCEPTED' : 'REJECTED'],
      )
    }
    if (o.asignado) {
      await db.query(`INSERT INTO deliveries (order_id, driver_id, status) VALUES ($1, $2, 'ASSIGNED')`, [id, ids.driver])
    }
    const motivo = o.motivo ?? 'CLIENTE_DESISTIO'
    await db.query(
      `UPDATE orders SET status = 'CANCELLED', cancel_reason_code = $2, cancel_notes = $3 WHERE id = $1`,
      [id, motivo, o.notas ?? null],
    )
    const snap = await db.queryOne<{ s: unknown }>(`SELECT to_jsonb(o) AS s FROM orders o WHERE id = $1`, [id])
    await db.query(
      `INSERT INTO order_audit (order_id, client_id, action, snapshot, cancelled_by, created_at, reason_code)
       VALUES ($1, $2, 'ORDER_CANCELLED', $3, $4, $5::timestamp + make_interval(secs => $6), $7)`,
      [id, ids.cliente, snap!.s, motivo === 'CLIENTE_DESISTIO' ? ids.cliente : null, creado, o.seg, motivo],
    )
    return id
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const express = (await import('express')).default
    const admin = (await import('../src/routes/admin')).default

    const a = await db.queryOne<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM users WHERE email = 'admin@mandaditos.pe'`,
    )
    adminTok = generateToken({ userId: a!.id, email: 'admin@mandaditos.pe', role: 'PLATFORM_ADMIN', tokenVersion: a!.token_version })

    const sufijo = randomBytes(4).toString('hex')
    // El cliente se registra minutos antes de pedir: cuenta nueva.
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at)
       VALUES ($1, $2, 'x', 'Rosa', 'Prueba', '999000555', 'CLIENT', $3::timestamp)`,
      [ids.cliente, `canc-cli-${sufijo}@prueba.local`, `${DIA} 13:55`],
    )
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, is_driver)
       VALUES ($1, $2, 'x', 'Pedro', 'Ruta', '999000556', 'DRIVER', true)`,
      [ids.driver, `canc-drv-${sufijo}@prueba.local`],
    )

    await cancelado({ hora: '14:00', seg: 7, anunciado: false })
    await cancelado({ hora: '14:10', seg: 40, anunciado: true, ofertas: true })
    await cancelado({ hora: '14:20', seg: 70, anunciado: true, ofertas: true, asignado: true, notas: 'Me equivoqué en los datos' })
    await cancelado({ hora: '14:30', seg: 90, anunciado: true })

    const app = express()
    app.use(express.json())
    app.use(admin)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query(`DELETE FROM order_audit WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM order_bids WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM deliveries WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM fact_pedidos WHERE pedido_id_original = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)`, [Object.values(ids)])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [Object.values(ids)])
    await db.pool?.end()
  })

  test('valida la fecha', async () => {
    assert.equal((await get('/admin/reports/cancelados?fecha=ayer')).status, 400)
  })

  test('lista los del día, uno por uno, con su lectura', async () => {
    const r = await get<Array<Record<string, any>>>(`/admin/reports/cancelados?fecha=${DIA}`)
    assert.equal(r.status, 200)
    const mios = r.body.filter((c) => pedidos.includes(c.id))
    assert.deepEqual(
      mios.map((c) => c.lectura.tipo),
      ['ANTES_DE_PUBLICAR', 'CON_OFERTAS', 'TRAS_ASIGNAR', 'SIN_RESPUESTA'],
    )
    const [antes, conOfertas, asignado, sinRespuesta] = mios
    assert.equal(antes.anunciado, false)
    assert.equal(Math.round(antes.segundosEspera), 7)
    assert.equal(conOfertas.ofertas, 1)
    assert.equal(asignado.repartidor, 'Pedro R.')
    assert.equal(asignado.notas, 'Me equivoqué en los datos')
    assert.equal(Math.round(sinRespuesta.segundosEspera), 90)
    assert.equal(antes.descripcion, 'Llaves')
    assert.equal(antes.tarifa, 5)
    assert.equal(antes.cliente.nombre, 'Rosa Prueba')
    assert.equal(antes.cliente.cuentaNueva, true)
    assert.equal(antes.cliente.completados, 0)
    assert.equal(antes.cliente.cancelados, 4)
    assert.equal(antes.creadoEn, `${DIA}T14:00:00.000Z`)
  })

  test('coinciden con el número de la tarjeta del Resumen', async () => {
    const r = await get<Array<unknown>>(`/admin/reports/cancelados?fecha=${DIA}`)
    const fila = await db.queryOne<{ n: number }>(
      `SELECT pedidos_cancelados AS n FROM v_resumen_diario WHERE fecha_completa = $1::date`,
      [DIA],
    )
    assert.equal(r.body.length, fila!.n)
  })
})
