// ============================================================
// Promoción con plazo de pago (plan 92)
// ============================================================
// Contra la base local: un pedido de Courier con una promo de cupo limitado que
// no se paga a tiempo la pierde (precio completo, cupo devuelto), salvo que haya
// empezado a pagar dentro del plazo (gracia) o subido la captura del QR. Y un
// pago que llega tarde con el monto viejo la restaura.
//
// Las promos de prueba nacen INACTIVAS: el servicio no mira `is_active`, y así
// el catálogo del comercio demo no las muestra mientras corre la prueba.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'

describe('promo con plazo de pago', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let db: typeof import('../src/db')
  let svc: typeof import('../src/services/promoPlazo')
  const cliente = randomUUID()
  const promos: string[] = []
  const pedidos: string[] = []
  let itemA = ''
  let itemB = ''

  async function promo(o: { cupo: number | null; scope?: string; kind?: string; value?: number }) {
    const id = randomUUID()
    const scope = o.scope ?? 'ITEM'
    await db.query(
      `INSERT INTO menu_promotions (id, merchant_id, name, kind, value, scope, target_id, max_redemptions,
                                    conditions_text, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Prueba', false)`,
      [id, MERCHANT, `Prueba ${id.slice(0, 4)}`, o.kind ?? 'PORCENTAJE', o.value ?? 20, scope,
        scope === 'PEDIDO' ? null : itemA, o.cupo],
    )
    promos.push(id)
    return id
  }

  /**
   * Pedido como lo deja el checkout: A × 2 a S/10 con 20 % (S/8 c/u, línea
   * S/16) y B × 1 a S/5 sin promo. Subtotal 21. `pedidoPromo` agrega una de
   * pedido sobre eso.
   */
  async function pedido(o: {
    promoLinea: string
    deadlineMin: number
    provider?: string
    pedidoPromo?: { id: string; descuento: number }
  }) {
    const id = randomUUID()
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           payment_method, payment_status, published_at, promo_pay_deadline)
       VALUES ($1, $2, 'MERCHANT', $3, 'PREPARING', '2x A, 1x B', 5, 'YAPE', 'pending', now(),
               now() + make_interval(mins => $4))`,
      [id, cliente, MERCHANT, o.deadlineMin],
    )
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at)
       VALUES ($1, $2, 'PREPARING', 10, now() + interval '10 minutes')`,
      [id, MERCHANT],
    )
    await db.query(
      `INSERT INTO merchant_order_items (order_id, menu_item_id, name_snapshot, unit_price_snapshot, quantity,
                                         options_snapshot, promo_snapshot, line_total, requires_age_check)
       VALUES ($1, $2, 'A', 8, 2, '[]', $3, 16, false),
              ($1, $4, 'B', 5, 1, '[]', NULL, 5, false)`,
      [id, itemA, JSON.stringify({ id: o.promoLinea, name: 'P', kind: 'PORCENTAJE', discount: 4 }), itemB],
    )
    const descuento = o.pedidoPromo?.descuento ?? 0
    await db.query(
      `INSERT INTO merchant_charges (order_id, items_subtotal, discount_amount, charged_amount, commission,
                                     paid_to_merchant, method, provider, status)
       VALUES ($1, 21, $2, $3, 0, $3, 'YAPE', $4, 'PENDING')`,
      [id, descuento, 21 - descuento, o.provider ?? 'QR_MANUAL'],
    )
    await db.query(`INSERT INTO promo_redemptions (promotion_id, order_id) VALUES ($1, $2)`, [o.promoLinea, id])
    if (o.pedidoPromo) {
      await db.query(`INSERT INTO promo_redemptions (promotion_id, order_id) VALUES ($1, $2)`, [o.pedidoPromo.id, id])
    }
    pedidos.push(id)
    return id
  }

  const cargo = (id: string) =>
    db.queryOne<{ items_subtotal: string; discount_amount: string; charged_amount: string }>(
      `SELECT items_subtotal, discount_amount, charged_amount FROM merchant_charges WHERE order_id = $1`,
      [id],
    )
  const lineaA = (id: string) =>
    db.queryOne<{ unit_price_snapshot: string; line_total: string; promo_snapshot: unknown }>(
      `SELECT unit_price_snapshot, line_total, promo_snapshot FROM merchant_order_items
        WHERE order_id = $1 AND name_snapshot = 'A'`,
      [id],
    )
  const canjes = async (id: string) =>
    (await db.query<{ promotion_id: string }>(`SELECT promotion_id FROM promo_redemptions WHERE order_id = $1`, [id]))
      .map((r) => r.promotion_id)

  before(async () => {
    db = await import('../src/db')
    svc = await import('../src/services/promoPlazo')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    setIo(new Server() as any)
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
       VALUES ($1, $2, 'x', 'Prueba', 'Promo', '999000111', 'CLIENT')`,
      [cliente, `promo-${randomBytes(4).toString('hex')}@prueba.local`],
    )
    const items = await db.query<{ id: string }>(`SELECT id FROM menu_items LIMIT 2`)
    assert.ok(items.length === 2, 'hacen falta dos productos en menu_items')
    itemA = items[0].id
    itemB = items[1].id
  })

  after(async () => {
    if (!db) return
    await db.query(`DELETE FROM promo_redemptions WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_order_items WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_charges WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_orders WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM fact_pedidos WHERE pedido_id_original = ANY($1)`, [pedidos]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM menu_promotions WHERE id = ANY($1)`, [promos])
    await db.query(`DELETE FROM dim_usuarios WHERE usuario_id_original = $1`, [cliente]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = $1`, [cliente])
    await (await import('../src/db')).pool?.end?.()
  })

  test('vencida sin pagar: precio de carta, cupo devuelto, y se puede restaurar', async () => {
    const conCupo = await promo({ cupo: 5 })
    const id = await pedido({ promoLinea: conCupo, deadlineMin: -1 })

    const q = await svc.quitarPromoVencida(id)
    assert.ok(q, 'tenía que quitarla')
    assert.equal(q!.amount, 25) // 10 × 2 + 5
    const l = await lineaA(id)
    assert.equal(Number(l!.unit_price_snapshot), 10)
    assert.equal(Number(l!.line_total), 20)
    assert.equal(l!.promo_snapshot, null)
    assert.equal(Number((await cargo(id))!.charged_amount), 25)
    assert.deepEqual(await canjes(id), [])
    assert.equal(await svc.promoReservadaHasta(id), null)

    // Idempotente: una segunda pasada no hace nada.
    assert.equal(await svc.quitarPromoVencida(id), null)

    // Llega tarde un pago por el monto con promo: se restaura todo.
    assert.equal(await svc.restaurarPromo(id, 20), false, 'S/20 no cubre los S/21 de antes')
    assert.equal(await svc.restaurarPromo(id, 21), true)
    const r = await lineaA(id)
    assert.equal(Number(r!.unit_price_snapshot), 8)
    assert.equal(Number(r!.line_total), 16)
    assert.equal(Number((await cargo(id))!.charged_amount), 21)
    assert.deepEqual(await canjes(id), [conCupo])
  })

  test('empezar a pagar dentro del plazo da 5 min de gracia, una sola vez', async () => {
    const conCupo = await promo({ cupo: 5 })
    const id = await pedido({ promoLinea: conCupo, deadlineMin: 1 })

    const hasta = await svc.marcarInicioDePago(id)
    assert.ok(hasta && hasta.getTime() > Date.now() + 4 * 60_000, 'la reserva tiene que llegar a ~5 min')

    // Se pasa el plazo, pero está dentro de la gracia: no se quita.
    await db.query(`UPDATE orders SET promo_pay_deadline = now() - interval '1 minute' WHERE id = $1`, [id])
    assert.equal(await svc.quitarPromoVencida(id), null)

    // Un segundo intento no alarga la gracia.
    await db.query(`UPDATE orders SET promo_pay_started_at = now() - interval '6 minutes' WHERE id = $1`, [id])
    await svc.marcarInicioDePago(id)
    assert.ok(await svc.quitarPromoVencida(id), 'pasada la gracia, se quita')
  })

  test('empezar a pagar después del plazo no da gracia', async () => {
    const id = await pedido({ promoLinea: await promo({ cupo: 5 }), deadlineMin: -1 })
    await svc.marcarInicioDePago(id)
    const fila = await db.queryOne<{ promo_pay_started_at: Date | null }>(
      `SELECT promo_pay_started_at FROM orders WHERE id = $1`,
      [id],
    )
    assert.equal(fila!.promo_pay_started_at, null)
    assert.ok(await svc.quitarPromoVencida(id))
  })

  test('con la captura del QR subida a tiempo, la promo se queda', async () => {
    const id = await pedido({ promoLinea: await promo({ cupo: 5 }), deadlineMin: -1 })
    await db.query(`UPDATE merchant_charges SET proof_uploaded_at = now() WHERE order_id = $1`, [id])
    assert.equal(await svc.quitarPromoVencida(id), null)
    assert.equal(Number((await cargo(id))!.charged_amount), 21)
  })

  test('las promos sin tope no se quitan; la de pedido sin tope se recalcula', async () => {
    // Línea con promo SIN cupo y pedido con 10 % SIN cupo: nada que quitar.
    const sinTope = await promo({ cupo: null })
    const pedidoSinTope = await promo({ cupo: null, scope: 'PEDIDO', value: 10 })
    const a = await pedido({ promoLinea: sinTope, deadlineMin: -1, pedidoPromo: { id: pedidoSinTope, descuento: 2.1 } })
    assert.equal(await svc.quitarPromoVencida(a), null)
    assert.equal(Number((await cargo(a))!.charged_amount), 18.9)

    // Línea con promo CON cupo y pedido con 10 % sin tope: la línea vuelve a
    // carta (subtotal 25) y el 10 % se recalcula sobre eso (2.50).
    const conCupo = await promo({ cupo: 5 })
    const b = await pedido({ promoLinea: conCupo, deadlineMin: -1, pedidoPromo: { id: pedidoSinTope, descuento: 2.1 } })
    const q = await svc.quitarPromoVencida(b)
    assert.ok(q)
    const c = await cargo(b)
    assert.equal(Number(c!.items_subtotal), 25)
    assert.equal(Number(c!.discount_amount), 2.5)
    assert.equal(Number(c!.charged_amount), 22.5)
    assert.deepEqual(await canjes(b), [pedidoSinTope])
  })

  test('el barrido avisa y libera el cupo de lo vencido (QR, sin pasarela)', async () => {
    const conCupo = await promo({ cupo: 1 })
    const id = await pedido({ promoLinea: conCupo, deadlineMin: -1 })
    const n = await svc.barrerPromosVencidas()
    assert.ok(n >= 1)
    assert.deepEqual(await canjes(id), [])
    const fila = await db.queryOne<{ promo_expired_at: Date | null }>(
      `SELECT promo_expired_at FROM orders WHERE id = $1`,
      [id],
    )
    assert.ok(fila!.promo_expired_at)
  })
})
