// ============================================================
// Plan 84 — la app con cartas y locales (backend)
// ============================================================
// Una franquicia de tres locales y un local con dos cartas: cada dirección
// recibe el local más cercano que la cubre, cada carta su menú y su precio, y
// el checkout cobra el precio de la carta pedida.
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'
process.env.QUICK_ORDER_REQUIRE_DRIVER = 'false'

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('cartas y locales en la app', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let pedidos: typeof import('../src/services/merchantOrders')
  let server: http.Server
  let base = ''
  let token = ''
  const cliente = randomUUID()
  const suf = randomBytes(3).toString('hex')
  const A = randomUUID(), B = randomUUID(), C = randomUUID()
  const pizza = randomUUID(), postre = randomUUID(), soloA = randomUUID()
  let grupo = '', L1 = '', L2 = ''
  // Centro (A), 3 km al este (B), 12 km al sur (C).
  const P = { lat: -5.0892, lng: -81.1144 }
  const ESTE = { lat: -5.0892, lng: -81.0874 }

  const get = async (path: string) => {
    const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } })
    return { status: r.status, body: (await r.json()) as any }
  }
  const catalogo = async (p: { lat: number; lng: number }) =>
    (await get(`/catalog?lat=${p.lat}&lng=${p.lng}&q=${suf}`)).body.cards as any[]
  const version = async (id: string) =>
    (await db.queryOne<{ menu_version: number }>('SELECT menu_version FROM merchants WHERE id=$1', [id]))!.menu_version

  before(async () => {
    db = await import('../src/db')
    pedidos = await import('../src/services/merchantOrders')
    const { generateToken } = await import('../src/middleware/auth')
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'x','Prueba','Cartas','CLIENT')`, [cliente, `${cliente}@prueba.local`])
    token = generateToken({ userId: cliente, email: 'x', role: 'CLIENT', tokenVersion: 0 })

    const alta = (id: string, nombre: string, lat: number, lng: number, radio: number, g: string | null) =>
      db.query(
        `INSERT INTO merchants (id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,close_margin_minutes,
           delivery_radius_km,payment_mode,payment_qr_file_name,group_id)
         VALUES ($1,$2,'RESTAURANTE','x',$3,$4,'ACTIVE',true,1,0,$5,'QR_MANUAL','qr.png',$6)`,
        [id, nombre, lat, lng, radio, g],
      )
    await alta(A, `Pizzas ${suf} Centro`, P.lat, P.lng, 2, null)
    grupo = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id=$1', [A]))!.group_id
    L1 = (await db.queryOne<{ list_id: string }>('SELECT list_id FROM merchant_menu_lists WHERE merchant_id=$1', [A]))!.list_id
    await db.query('UPDATE menu_lists SET name=$2 WHERE id=$1', [L1, `Pizzas ${suf}`])
    await alta(B, `Pizzas ${suf} Este`, ESTE.lat, ESTE.lng, 3, grupo)
    await alta(C, `Pizzas ${suf} Sur`, -5.2, P.lng, 1, grupo)
    L2 = (await db.queryOne<{ id: string }>(`INSERT INTO menu_lists (group_id,name,sort_order) VALUES ($1,$2,1) RETURNING id`, [grupo, `Postres ${suf}`]))!.id
    await db.query(
      `INSERT INTO merchant_menu_lists (merchant_id,list_id) VALUES ($1,$4),($2,$4),($3,$4),($1,$5) ON CONFLICT DO NOTHING`,
      [A, B, C, L1, L2],
    )
    for (const id of [A, B, C]) {
      await db.query(`INSERT INTO merchant_hours (merchant_id,weekday,opens_at,closes_at) SELECT $1,d,'00:00','23:59:59.999999' FROM generate_series(0,6) d`, [id])
    }
    await db.query(
      `INSERT INTO menu_items (id,merchant_id,group_id,name,price,owner_merchant_id) VALUES
         ($1,$4,$5,'Pizza ${suf}',30,NULL), ($2,$4,$5,'Tiramisú',12,NULL), ($3,$4,$5,'Especial del centro',9,$4)`,
      [pizza, postre, soloA, A, grupo],
    )
    await db.query(
      `INSERT INTO menu_list_items (list_id,item_id,price_override) VALUES ($1,$3,NULL), ($2,$3,25), ($2,$4,NULL)`,
      [L1, L2, pizza, postre],
    )

    const express = (await import('express')).default
    const app = express()
    app.use(express.json())
    for (const r of ['merchants', 'menu']) app.use((await import(`../src/routes/${r}`)).default)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    const locales = [A, B, C]
    await db.query('DELETE FROM dim_menu_item WHERE merchant_id = ANY($1)', [locales])
    await db.query('DELETE FROM menu_items WHERE group_id = $1', [grupo])
    await db.query('DELETE FROM merchants WHERE id = ANY($1)', [locales])
    await db.query('DELETE FROM dim_merchant WHERE merchant_id = ANY($1)', [locales])
    if (grupo) await db.query('DELETE FROM merchant_groups WHERE id = $1', [grupo])
    await db.query('DELETE FROM users WHERE id = $1', [cliente])
    await db.pool.end()
  })

  test('cada carta sale una vez, con el local más cercano que cubre la dirección', async () => {
    const centro = await catalogo(P)
    assert.deepEqual(centro.map((c) => [c.name, c.merchantId, c.outOfZone]).sort(), [
      [`Pizzas ${suf}`, A, false],
      [`Postres ${suf}`, A, false],
    ].sort())
    const este = await catalogo(ESTE)
    const pizzas = este.find((c) => c.listId === L1)
    assert.equal(pizzas.merchantId, B, 'al este atiende el local del este')
    // A queda a ~3 km y reparte a 2: los postres existen, pero no llegan.
    assert.equal(este.find((c) => c.listId === L2).outOfZone, true)
    assert.equal(este[0].listId, L1, 'lo que llega va primero')
    assert.deepEqual(await catalogo({ lat: -5.5, lng: -81.1144 }), [], 'muy lejos no sale nada')
  })

  test('resolve: cambia de local al moverse; fuera de zona responde 409', async () => {
    assert.equal((await get(`/catalog/lists/${L1}/resolve?lat=${P.lat}&lng=${P.lng}`)).body.merchantId, A)
    const este = await get(`/catalog/lists/${L1}/resolve?lat=${ESTE.lat}&lng=${ESTE.lng}`)
    assert.equal(este.body.merchantId, B)
    assert.equal(typeof este.body.menuVersion, 'number')
    const fuera = await get(`/catalog/lists/${L2}/resolve?lat=${ESTE.lat}&lng=${ESTE.lng}`)
    assert.deepEqual([fuera.status, fuera.body.code], [409, 'fuera_de_zona'])
  })

  test('el menú de una carta trae solo lo suyo y su precio', async () => {
    const precios = (b: any) =>
      new Map([...b.categories.flatMap((c: any) => c.items), ...b.uncategorized].map((i: any) => [i.id, i.price]))
    const postres = await get(`/merchants/${A}/menu?listId=${L2}`)
    assert.equal(postres.body.listName, `Postres ${suf}`)
    assert.deepEqual([...precios(postres.body)].sort(), [[pizza, 25], [postre, 12], [soloA, 9]].sort())
    const pizzas = precios((await get(`/merchants/${A}/menu?listId=${L1}`)).body)
    assert.deepEqual([...pizzas].sort(), [[pizza, 30], [soloA, 9]].sort(), 'sin los de otra carta; lo exclusivo del local sí')
    assert.equal((await get(`/merchants/${B}/menu?listId=${L2}`)).status, 404, 'carta que el local no vende')
    // La app publicada (sin listId) sigue viendo todo, como antes.
    const viejo = precios((await get(`/merchants/${A}/menu`)).body)
    assert.ok(viejo.has(postre) && viejo.has(soloA))
  })

  test('checkout con carta: cobra el precio de esa carta y rechaza lo ajeno', async () => {
    const base = { merchantId: A, paymentMethod: 'YAPE', menuVersion: await version(A) }
    const conPostres = await pedidos.previewCheckout({ ...base, menuListId: L2, items: [{ itemId: pizza, quantity: 1 }] }, cliente)
    assert.equal(conPostres.comida, 25)
    const conPizzas = await pedidos.previewCheckout({ ...base, menuListId: L1, items: [{ itemId: pizza, quantity: 1 }, { itemId: soloA, quantity: 1 }] }, cliente)
    assert.equal(conPizzas.comida, 39, 'lo exclusivo del local vale con cualquier carta')
    await assert.rejects(
      pedidos.previewCheckout({ ...base, menuListId: L1, items: [{ itemId: postre, quantity: 1 }] }, cliente),
      (e: any) => e.codigo === 'linea_no_vendible',
    )
    await assert.rejects(
      pedidos.previewCheckout({ merchantId: B, paymentMethod: 'YAPE', menuVersion: await version(B), menuListId: L2, items: [{ itemId: pizza, quantity: 1 }] }, cliente),
      (e: any) => e.codigo === 'carta_no_disponible',
    )
  })

  test('una carta despublicada sale del catálogo pero no de la app vieja', async () => {
    await db.query('UPDATE menu_lists SET is_published=false WHERE id=$1', [L2])
    try {
      assert.ok(!(await catalogo(P)).some((c) => c.listId === L2))
      assert.equal((await get(`/merchants/${A}/menu?listId=${L2}`)).status, 404)
      const viejo = (await get(`/merchants/${A}/menu`)).body
      assert.ok([...viejo.categories.flatMap((c: any) => c.items), ...viejo.uncategorized].some((i: any) => i.id === postre))
    } finally {
      await db.query('UPDATE menu_lists SET is_published=true WHERE id=$1', [L2])
    }
  })
})
