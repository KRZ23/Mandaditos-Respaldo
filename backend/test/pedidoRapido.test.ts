// Estas pruebas no dependen de que haya repartidores en línea en la base local.
process.env.QUICK_ORDER_REQUIRE_DRIVER ??= 'false'

// ============================================================
// Plan 93, fase 1: pedido rápido en comercios sin cocina
// ============================================================
// Una farmacia no prepara nada. Desde el checkout sin destino (2026-11-11) su
// cliente esperaba a que alguien tocara "Listo" para recién poner la dirección.
// Ahora, al confirmarse el pago, el pedido queda LISTO solo y el cliente sigue.
// Un restaurante no cambia: su cocina sigue marcando LISTO a mano.

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Server } from 'socket.io'
import { createServer } from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')


describe('pedido rápido', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let kitchen: typeof import('../src/services/merchantOrders')
  let confirm: typeof import('../src/services/courierDestination').confirmCourierDestination
  const io = new Server(createServer())
  const client = randomUUID()
  const merchants: string[] = []
  const groups: string[] = []
  const lists: string[] = []
  const orders: string[] = []
  const destino = { deliveryAddress: 'Destino de prueba, Paita', deliveryLat: -5.09, deliveryLng: -81.115, deliveryFee: 4.5 }

  /** Un comercio de prueba con un producto, abierto todo el día y con cobro por QR. */
  async function comercio(kind: string, sinCocina: boolean) {
    const id = randomUUID()
    const item = randomUUID()
    const category = randomUUID()
    merchants.push(id)
    await db.query(
      `INSERT INTO merchants (id, name, kind, address, lat, lng, status, is_open, default_prep_minutes,
                              close_margin_minutes, delivery_radius_km, payment_mode, payment_qr_file_name, immediate_dispatch)
       VALUES ($1, $2, $3, 'Recojo de prueba', -5.088, -81.114, 'ACTIVE', true, 1, 0, 5, 'QR_MANUAL', 'demo.png', $4)`,
      [id, `Prueba rápido ${kind}`, kind, sinCocina],
    )
    const group = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id = $1', [id]))!.group_id
    const list = (await db.queryOne<{ list_id: string }>('SELECT list_id FROM merchant_menu_lists WHERE merchant_id = $1', [id]))!.list_id
    groups.push(group)
    lists.push(list)
    await db.query(
      // Abierto hasta el último microsegundo del día ('24:00' no sirve: Postgres
      // lo vuelve 00:00 al restarle el tiempo de preparación). Con 1 min de
      // preparación, el mínimo que acepta la base, el corte queda a las 23:59:
      // ese último minuto lo cubre la espera de `test/setup.ts`.
      `INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
       SELECT $1, d, '00:00', '23:59:59.999999' FROM generate_series(0, 6) d`,
      [id],
    )
    await db.query(`INSERT INTO menu_categories (id, merchant_id, list_id, name) VALUES ($1, $2, $3, 'Productos')`, [category, id, list])
    await db.query(`INSERT INTO menu_items (id, merchant_id, group_id, name, price) VALUES ($1, $2, $3, 'Producto', 12)`, [item, id, group])
    await db.query('INSERT INTO menu_list_items (list_id, item_id, category_id) VALUES ($1, $2, $3)', [list, item, category])
    return { id, item }
  }

  /** Compra, y el pago se confirma como lo confirman Mercado Pago y el QR manual. */
  async function compraPagada(m: { id: string; item: string }) {
    const v = await db.queryOne<{ menu_version: number }>('SELECT menu_version FROM merchants WHERE id = $1', [m.id])
    const r = await kitchen.checkoutMerchant(
      { merchantId: m.id, paymentMethod: 'YAPE', menuVersion: v!.menu_version, items: [{ itemId: m.item, quantity: 1 }] },
      client,
    )
    const orderId = r.order.id
    orders.push(orderId)
    await db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [orderId])
    await db.query(`UPDATE merchant_charges SET status = 'PAID', paid_at = now() WHERE order_id = $1`, [orderId])
    await kitchen.anunciarPedidoPagado(orderId)
    return orderId
  }

  const cocina = (orderId: string) =>
    db.queryOne<{ status: string; ready_auto: boolean }>(
      'SELECT status, ready_auto FROM merchant_orders WHERE order_id = $1',
      [orderId],
    )

  before(async () => {
    db = await import('../src/db')
    kitchen = await import('../src/services/merchantOrders')
    confirm = (await import('../src/services/courierDestination')).confirmCourierDestination
    ;(await import('../src/ws/io')).setIo(io)
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
       VALUES ($1, $2, 'test', 'Prueba', 'Rapido', 'CLIENT')`,
      [client, `${client}@prueba.local`],
    )
  })

  after(async () => {
    if (!db) return
    for (const id of orders) {
      await db.query('DELETE FROM merchant_charges WHERE order_id = $1', [id])
      await db.query('DELETE FROM payments WHERE order_id = $1', [id])
      await db.query('DELETE FROM orders WHERE id = $1', [id])
    }
    for (const list of lists) await db.query('DELETE FROM menu_list_items WHERE list_id = $1', [list])
    for (const id of merchants) await db.query('DELETE FROM merchants WHERE id = $1', [id])
    for (const g of groups) await db.query('DELETE FROM merchant_groups WHERE id = $1', [g])
    await db.query('DELETE FROM users WHERE id = $1', [client])
    io.close()
    await db.pool.end()
  })

  test('farmacia: al pagarse queda LISTO solo y el cliente pone la dirección sin esperar', async () => {
    const farmacia = await comercio('FARMACIA', true)
    const orderId = await compraPagada(farmacia)
    assert.deepEqual(await cocina(orderId), { status: 'READY', ready_auto: true })
    // Antes esto respondía `no_listo` hasta que el local tocara "Listo".
    await confirm(orderId, client, destino)
    const o = await db.queryOne<{ status: string; courier_delivery_pending: boolean }>(
      'SELECT status, courier_delivery_pending FROM orders WHERE id = $1',
      [orderId],
    )
    assert.equal(o?.status, 'PENDING_ASSIGNMENT')
    assert.equal(o?.courier_delivery_pending, false)
  })

  test('restaurante: sigue esperando a que su cocina marque LISTO', async () => {
    const restaurante = await comercio('RESTAURANTE', false)
    const orderId = await compraPagada(restaurante)
    assert.deepEqual(await cocina(orderId), { status: 'PREPARING', ready_auto: false })
    await assert.rejects(confirm(orderId, client, destino), { codigo: 'no_listo' })
  })

  test('anunciar dos veces no hace nada raro (el webhook y la conciliación pueden coincidir)', async () => {
    const farmacia = await comercio('FARMACIA', true)
    const orderId = await compraPagada(farmacia)
    await kitchen.anunciarPedidoPagado(orderId)
    assert.deepEqual(await cocina(orderId), { status: 'READY', ready_auto: true })
  })

  test('el pedido muestra quickOrder para que la app no diga "preparando"', async () => {
    const { mapOrder } = await import('../src/services/orderMapper')
    const farmacia = await comercio('FARMACIA', true)
    const orderId = await compraPagada(farmacia)
    const row = await db.queryOne<any>(
      `SELECT o.*, m.immediate_dispatch AS merchant_immediate_dispatch
         FROM orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.id = $1`,
      [orderId],
    )
    assert.equal(mapOrder(row).quickOrder, true)
  })
})
