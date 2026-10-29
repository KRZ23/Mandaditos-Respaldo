// ============================================================
// Finanzas del panel (ciclo 86)
// ============================================================
// Se siembra marzo de 2020 —un mes que ninguna otra prueba toca— con un caso de
// cada cosa que el panel tiene que contar bien, y se comprueban los totales
// contra la cuenta hecha a mano.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'
const MARZO = 'from=2020-03-01&to=2020-03-31'

describe('finanzas del panel', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let adminTok = ''
  let adminId = ''
  const ids = { a: randomUUID(), b: randomUUID(), cliente: randomUUID() }
  const pedidos: string[] = []

  const get = async <T>(p: string, t = adminTok): Promise<{ status: number; body: T }> => {
    const r = await fetch(`${base}${p}`, { headers: { Authorization: `Bearer ${t}` } })
    return { status: r.status, body: (await r.json()) as T }
  }

  /** Un pedido entregado por `driver` en `cuando` (UTC). */
  async function entregado(o: {
    driver: string
    fee: number
    cuando: string
    status?: 'DELIVERED' | 'COMPLETED_CONFIRMED'
    km?: number
    merchant?: boolean
  }): Promise<string> {
    const id = randomUUID()
    pedidos.push(id)
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, route_km, payment_status)
       VALUES ($1, $2, $3, $4, $5, 'Prueba finanzas', $6, 'Origen', 'Destino', $7, 'paid')`,
      [id, ids.cliente, o.merchant ? 'MERCHANT' : 'ERRAND', o.merchant ? MERCHANT : null,
       o.status ?? 'COMPLETED_CONFIRMED', o.fee, o.km ?? null],
    )
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, status, delivered_at) VALUES ($1, $2, 'DELIVERED', $3)`,
      [id, o.driver, o.cuando],
    )
    await db.query(
      `INSERT INTO payments (order_id, total_amount, platform_commission, driver_earnings)
       VALUES ($1, $2, 0, $2)`,
      [id, o.fee],
    )
    return id
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const express = (await import('express')).default
    const finanzas = (await import('../src/routes/adminFinance')).default

    const admin = await db.queryOne<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM users WHERE email = 'admin@mandaditos.pe'`,
    )
    adminId = admin!.id
    adminTok = generateToken({
      userId: admin!.id,
      email: 'admin@mandaditos.pe',
      role: 'PLATFORM_ADMIN',
      tokenVersion: admin!.token_version,
    })

    const sufijo = randomBytes(4).toString('hex')
    const roles = { a: 'DRIVER', b: 'DRIVER', cliente: 'CLIENT' } as const
    for (const k of Object.keys(ids) as (keyof typeof ids)[]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', $3, '999000444', $4)`,
        [ids[k], `fin-${k}-${sufijo}@prueba.local`, k.toUpperCase(), roles[k]],
      )
    }

    // ── Mandados de A ──
    // E1: completado, 10, con 3 km. 15:00 UTC = 10:00 de Lima del día 10.
    await entregado({ driver: ids.a, fee: 10, cuando: '2020-03-10 15:00', km: 3 })
    // E2: entregado y sin confirmar. 04:30 UTC del 11 = 23:30 de Lima del 10.
    await entregado({ driver: ids.a, fee: 6, cuando: '2020-03-11 04:30', status: 'DELIVERED' })
    // E3: relevo. B lo soltó con el encargo encima y A lo entregó.
    const e3 = await entregado({ driver: ids.a, fee: 8, cuando: '2020-03-12 18:00' })
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, status, released_at, release_reason, custody_state)
       VALUES ($1, $2, 'ASSIGNED', '2020-03-12 16:00+00', 'PERCANCE', 'HANDED_OFF')`,
      [e3, ids.b],
    )

    // ── Comida: MO1, pagada por Yape, con reembolso parcial que absorbe el local ──
    const mo1 = await entregado({ driver: ids.a, fee: 5, cuando: '2020-03-15 20:00', merchant: true })
    await db.query(
      `INSERT INTO merchant_charges (order_id, items_subtotal, discount_amount, charged_amount, commission,
                                     paid_to_merchant, method, provider, provider_ref, status, paid_at)
       VALUES ($1, 40, 5, 35, 0, 35, 'YAPE', 'MERCADOPAGO', $2, 'PAID', '2020-03-15 17:00+00')`,
      [mo1, `fin-${mo1}`],
    )
    await db.query(
      `INSERT INTO merchant_order_items (order_id, name_snapshot, unit_price_snapshot, quantity, line_total)
       VALUES ($1, 'Pollo a la brasa', 15, 2, 30), ($1, 'Gaseosa', 10, 1, 10)`,
      [mo1],
    )
    // Prometió 20 minutos y estuvo en 30.
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, created_at, ready_eta_at, ready_at)
       VALUES ($1, $2, 'PICKED_UP', 20, '2020-03-15 17:00+00', '2020-03-15 17:20+00', '2020-03-15 17:30+00')`,
      [mo1, MERCHANT],
    )
    await db.query(
      `INSERT INTO refunds (order_id, amount, kind, reason, notes, fault, borne_by, method,
                            requested_by, status, created_at)
       VALUES ($1, 10, 'PARCIAL', 'FALTANTE', 'Faltó la gaseosa', 'MERCHANT', 'MERCHANT', 'TARJETA',
               $2, 'DONE', '2020-03-16 12:00+00')`,
      [mo1, adminId],
    )

    // ── Comida: MO2, pagada por QR, cancelada por el local y devuelta: la absorbe la plataforma ──
    const mo2 = randomUUID()
    pedidos.push(mo2)
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, payment_status)
       VALUES ($1, $2, 'MERCHANT', $3, 'PENDING_ASSIGNMENT', 'Prueba finanzas', 5, 'Local', 'Casa', 'paid')`,
      [mo2, ids.cliente, MERCHANT],
    )
    await db.query(
      `INSERT INTO merchant_charges (order_id, items_subtotal, discount_amount, charged_amount, commission,
                                     paid_to_merchant, method, provider, provider_ref, status, paid_at)
       VALUES ($1, 20, 0, 20, 0, 20, 'YAPE', 'QR_MANUAL', $2, 'REFUNDED', '2020-03-17 15:00+00')`,
      [mo2, `fin-${mo2}`],
    )
    await db.query(
      `INSERT INTO refunds (order_id, amount, kind, reason, notes, fault, borne_by, method, proof_file_name,
                            requested_by, status, created_at)
       VALUES ($1, 20, 'TOTAL', 'INCIDENTE_LOCAL', 'Se quedó sin pollo', 'PLATFORM', 'PLATFORM', 'YAPE',
               'refundproof_prueba.jpg', $2, 'DONE', '2020-03-17 16:00+00')`,
      [mo2, adminId],
    )
    await db.query(
      `UPDATE orders SET status = 'CANCELLED', cancel_reason_code = 'INCIDENTE_LOCAL' WHERE id = $1`,
      [mo2],
    )
    // El trigger fecha la cancelación hoy; la prueba la lleva a marzo de 2020.
    await db.query(
      `UPDATE fact_pedidos SET fecha_actualizacion = '2020-03-17 16:00' WHERE pedido_id_original = $1`,
      [mo2],
    )

    // ── Turnos ──
    await db.query(
      `INSERT INTO driver_shift_subscriptions (driver_id, shift_type, status, paid_amount, starts_at, ends_at, created_at)
       VALUES ($1, 'BOTH', 'EXPIRED', 30, '2020-03-01', '2020-03-31', '2020-03-01 12:00+00'),
              ($2, 'MORNING', 'EXPIRED', 20, '2020-03-02', '2020-03-31', '2020-03-02 12:00+00'),
              ($2, 'NIGHT', 'CANCELLED', 20, '2020-03-03', '2020-03-31', '2020-03-03 12:00+00')`,
      [ids.a, ids.b],
    )

    const app = express()
    app.use(express.json())
    app.use(finanzas)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query(`DELETE FROM refunds WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_charges WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_order_items WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_orders WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_order_dispatch WHERE order_id = ANY($1)`, [pedidos]).catch(() => {})
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM deliveries WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM fact_pedidos WHERE pedido_id_original = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM driver_shift_subscriptions WHERE driver_id = ANY($1)`, [[ids.a, ids.b]])
    await db.query(`DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)`, [Object.values(ids)])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [Object.values(ids)])
    await db.pool?.end()
  })

  test('el resumen cuadra con la cuenta a mano, y todo llega como número', async () => {
    const { status, body: r } = await get<import('../src/services/finanzas').ResumenFinanzas>(
      `/admin/finance/summary?${MARZO}`,
    )
    assert.equal(status, 200)
    assert.deepEqual(r.periodo, { from: '2020-03-01', to: '2020-03-31' })

    // Repartidores: 10 + 6 + 8 + 5.
    assert.equal(r.repartidores.ganado, 29)
    assert.equal(r.repartidores.entregas, 4)
    assert.equal(r.repartidores.sinConfirmar, 1)
    assert.equal(r.repartidores.activos, 1)
    assert.equal(r.volumen.mandados.pedidos, 3)
    assert.equal(r.volumen.mandados.tarifas, 24)
    assert.equal(r.volumen.courier.pedidos, 1)

    // Comida: 35 por Yape + 20 por QR.
    assert.equal(r.comercios.pedidosPagados, 2)
    assert.equal(r.comercios.vendido, 60)
    assert.equal(r.comercios.descuentos, 5)
    assert.equal(r.comercios.cobrado, 55)
    // Al local le llegaron 55 y devolvió 10 de su bolsillo.
    assert.equal(r.comercios.netoComercios, 45)
    assert.equal(r.comercios.reembolsosComercio, 10)
    assert.equal(r.volumen.total, 84)

    // Plataforma: 30 + 20 en turnos, el cancelado aparte, y 20 que absorbió.
    assert.equal(r.plataforma.turnos, 50)
    assert.equal(r.plataforma.turnosVendidos, 2)
    assert.equal(r.plataforma.turnosCancelados, 20)
    assert.equal(r.plataforma.reembolsosAbsorbidos, 20)
    assert.equal(r.plataforma.neto, 30)

    const metodos = Object.fromEntries(r.porMetodo.map((m) => [m.metodo, m.monto]))
    assert.deepEqual(metodos, { YAPE: 35, QR_MANUAL: 20 })

    assert.equal(r.porDia.length, 31)
    // El de las 23:30 de Lima del 10 es del 10, no del 11.
    const dia10 = r.porDia.find((d) => d.fecha === '2020-03-10')
    assert.equal(dia10?.mandados, 2)
    assert.equal(dia10?.tarifas, 16)
    assert.equal(r.porDia.find((d) => d.fecha === '2020-03-11')?.mandados, 0)

    assert.ok(r.cancelaciones.some((c) => c.motivo === 'INCIDENTE_LOCAL' && c.total === 1))

    for (const v of [r.repartidores.ganado, r.comercios.cobrado, r.plataforma.neto, r.alertas.reembolsosFallidos]) {
      assert.equal(typeof v, 'number')
    }
  })

  test('por repartidor: el que entrega, el relevo y el que paga turno sin ganar', async () => {
    const { body } = await get<{ filas: import('../src/services/finanzas').FilaRepartidor[] }>(
      `/admin/finance/drivers?${MARZO}`,
    )
    const a = body.filas.find((f) => f.driverId === ids.a)!
    const b = body.filas.find((f) => f.driverId === ids.b)!

    assert.equal(a.entregas, 4)
    assert.equal(a.ganado, 29)
    assert.equal(a.km, 3)
    assert.deepEqual(a.mandados, { entregas: 3, ganado: 24 })
    assert.deepEqual(a.courier, { entregas: 1, ganado: 5 })
    assert.equal(a.turnoPagado, 30)
    assert.equal(a.neto, -1)
    assert.equal(a.diasActivos, 3, 'el 10, el 12 y el 15 (el de las 23:30 cuenta en el 10)')
    assert.equal(a.sinConfirmar, 1)
    assert.equal(a.relevosEntregados, 1)
    assert.equal(a.promedioPorEntrega, 7.25)

    // B soltó el mandado: no gana nada, pagó su turno y no lo devolvieron.
    assert.equal(b.entregas, 0)
    assert.equal(b.ganado, 0)
    assert.equal(b.turnoPagado, 20)
    assert.equal(b.abandonos, 1)
    assert.ok(b.alertas.includes('paga_y_no_gana'))
    assert.ok(!a.alertas.includes('paga_y_no_gana'))

    const porNeto = await get<{ filas: { driverId: string }[] }>(`/admin/finance/drivers?${MARZO}&sort=neto`)
    const ia = porNeto.body.filas.findIndex((f) => f.driverId === ids.a)
    const ib = porNeto.body.filas.findIndex((f) => f.driverId === ids.b)
    assert.ok(ia < ib, 'neto −1 va antes que −20')

    const det = await get<import('../src/services/finanzas').DetalleRepartidor>(
      `/admin/finance/drivers/${ids.a}?${MARZO}`,
    )
    assert.equal(det.status, 200)
    assert.equal(det.body.entregasDetalle.length, 4)
    assert.equal(det.body.turnos.length, 1)
    assert.deepEqual(det.body.porDia.map((d) => d.fecha), ['2020-03-10', '2020-03-12', '2020-03-15'])
  })

  test('por comercio: neto, reembolsos por bolsillo, cocina y productos', async () => {
    const { body } = await get<{ filas: import('../src/services/finanzas').FilaComercio[] }>(
      `/admin/finance/merchants?${MARZO}`,
    )
    const m = body.filas.find((f) => f.merchantId === MERCHANT)!
    assert.equal(m.pagados, 2)
    assert.equal(m.cobrado, 55)
    assert.equal(m.neto, 45)
    assert.deepEqual(m.reembolsos, { comercio: 10, plataforma: 20, fallidos: 0 })
    assert.equal(m.ticketPromedio, 27.5)
    assert.equal(m.prepPrometida, 20)
    assert.equal(m.prepReal, 30)
    assert.equal(m.pctTarde, 100)
    assert.ok(!m.alertas.includes('tarde'), 'una sola muestra no es un patrón')
    assert.equal(m.tarifasGeneradas, 5)
    assert.ok(m.cancelados.some((c) => c.motivo === 'INCIDENTE_LOCAL'))

    const grupos = await get<{ grupos: import('../src/services/finanzas').FilaGrupo[] }>(
      `/admin/finance/merchants?${MARZO}&groupBy=group`,
    )
    const g = grupos.body.grupos.find((x) => x.locales.some((l) => l.merchantId === MERCHANT))!
    assert.equal(g.cobrado, 55)

    const det = await get<import('../src/services/finanzas').DetalleComercio>(
      `/admin/finance/merchants/${MERCHANT}?${MARZO}`,
    )
    assert.deepEqual(det.body.productos, [
      { nombre: 'Pollo a la brasa', cantidad: 2, importe: 30 },
      { nombre: 'Gaseosa', cantidad: 1, importe: 10 },
    ])
    assert.equal(det.body.reembolsosDetalle.length, 2)
  })

  test('v_rendimiento_conductores ya devuelve repartidores (antes, cero filas)', async () => {
    // El hecho toma al repartidor al actualizarse el pedido; se fuerza con un
    // UPDATE que no cambia nada, como el que hace la app al confirmar.
    const [e1] = pedidos
    await db.query(`UPDATE orders SET status = status WHERE id = $1`, [e1])
    const fila = await db.queryOne<{ total_entregas: number; entregas_exitosas: number }>(
      `SELECT total_entregas, entregas_exitosas FROM v_rendimiento_conductores WHERE correo LIKE 'fin-a-%'`,
    )
    // Cuántas exactamente depende de cuándo cada trigger vio la entrega; lo que
    // se prueba es que el repartidor aparece, que antes nunca pasaba.
    assert.ok(fila, 'el repartidor aparece')
    assert.ok(fila.total_entregas >= 1)
    assert.ok(fila.entregas_exitosas >= 1)
  })

  test('períodos malos → 400; sin fechas, los últimos 30 días', async () => {
    assert.equal((await get(`/admin/finance/summary?from=2020-03-31&to=2020-03-01`)).status, 400)
    assert.equal((await get(`/admin/finance/summary?from=2019-01-01&to=2020-12-31`)).status, 400)
    assert.equal((await get(`/admin/finance/summary?from=marzo`)).status, 400)
    assert.equal((await get(`/admin/finance/summary?from=2020-02-30`)).status, 400)
    const def = await get<{ porDia: unknown[] }>(`/admin/finance/summary`)
    assert.equal(def.status, 200)
    assert.equal(def.body.porDia.length, 30)
  })

  test('solo un admin', async () => {
    const { generateToken } = await import('../src/middleware/auth')
    const tok = generateToken({ userId: ids.a, email: 'a', role: 'DRIVER', tokenVersion: 0 })
    assert.equal((await get(`/admin/finance/summary`, tok)).status, 403)
    assert.equal((await get(`/admin/finance/drivers/${randomUUID()}`)).status, 404)
  })
})
