// ============================================================
// Pruebas de la carta sincronizada con Comandas (ciclo 82, parte 2)
// ============================================================
// Vincular no pierde datos (precio distinto → precio delivery, foto de
// seguridad, bitácora), cada campo tiene un dueño, y lo que cambia en Comandas
// llega por aviso o por reconciliación sin pisar con versiones viejas.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'
process.env.PAYMENT_TOKEN_KEY = process.env.PAYMENT_TOKEN_KEY || randomBytes(32).toString('base64')
process.env.COMANDAS_TIMEOUT_MS = '2000'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const TOKEN = 'cmi_' + 'c'.repeat(48)
const SEDE = randomUUID()

interface Prod {
  id: string
  plu: string
  name: string
  price: number
  category: 'food' | 'drink'
  version: number
  variants: { id: string; name: string; price: number }[]
  available: boolean
  sellable: boolean
}

function comandasSimulado() {
  const productos = new Map<string, Prod>()
  const nuevo = (name: string, price: number, extra: Partial<Prod> = {}): Prod => {
    const p: Prod = { id: randomUUID(), plu: randomBytes(4).toString('hex').toUpperCase(), name, price, category: 'food', version: 1, variants: [], available: true, sellable: true, ...extra }
    productos.set(p.id, p)
    return p
  }
  const presentar = (p: Prod) => ({
    id: p.id, plu: p.plu, name: p.name, price: p.price, category: p.category, subcategory: null, description: null,
    image_url: null, version: p.version, owner_location_id: null, variants: p.variants,
    locations: [{ location_id: SEDE, sellable: p.sellable, available: p.available, price: p.price, variants: p.variants.map((v) => ({ id: v.id, available: true })) }],
  })
  const server = http.createServer(async (req, res) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'no' })
    let cuerpo = ''
    for await (const c of req) cuerpo += c
    const url = req.url ?? ''
    if (url === '/api/integrations/mandaditos/locations') return json(200, { tenant: { name: 'Pollería SAC' }, locations: [{ id: SEDE, name: 'Principal' }] })
    if (req.method === 'GET' && url === '/api/integrations/mandaditos/menu') return json(200, { products: [...productos.values()].map(presentar) })
    const m = url.match(/^\/api\/integrations\/mandaditos\/menu\/products\/([^/]+)$/)
    if (req.method === 'GET' && m) return productos.has(m[1]) ? json(200, presentar(productos.get(m[1])!)) : json(404, { message: 'no' })
    if (req.method === 'POST' && url === '/api/integrations/mandaditos/menu/products') {
      const b = JSON.parse(cuerpo)
      return json(201, presentar(nuevo(b.name, b.price, { category: b.category })))
    }
    return json(404, { message: 'no' })
  })
  return { server, productos, nuevo }
}

describe('carta sincronizada con Comandas', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let db: typeof import('../src/db')
  let carta: typeof import('../src/services/cartaComandas')
  let catalogo: typeof import('../src/services/catalogo')
  let api: http.Server
  let base = ''
  let sim: ReturnType<typeof comandasSimulado>
  const dueno = randomUUID()
  let tok = ''
  let local = ''
  let groupId = ''
  const items: Record<string, string> = {}
  const prods: Record<string, Prod> = {}

  const pedir = (method: string, p: string, b?: unknown) =>
    fetch(`${base}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: b === undefined ? undefined : JSON.stringify(b),
    })
  const json = async (r: Response) => ({ status: r.status, body: (await r.json()) as any })

  function aviso(productId: string, version: number) {
    const ts = String(Math.floor(Date.now() / 1000))
    const clave = createHash('sha256').update(TOKEN).digest('hex')
    const firma = createHmac('sha256', clave).update(`${ts}.product.${productId}.${version}`).digest('hex')
    return fetch(`${base}/webhooks/comandas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Comandas-Timestamp': ts, 'X-Comandas-Signature': `sha256=${firma}` },
      body: JSON.stringify({ event: 'product', product_id: productId, version }),
    })
  }

  const fila = (id: string) => db.queryOne<any>('SELECT name, price::float8 AS price, delivery_price::float8 AS delivery_price, comandas_product_id, is_archived FROM menu_items WHERE id = $1', [id])
  const enLaCarta = async () => new Map((await catalogo.cartaDelLocal(local)).map((i) => [i.item_id, i]))

  before(async () => {
    db = await import('../src/db')
    carta = await import('../src/services/cartaComandas')
    catalogo = await import('../src/services/catalogo')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default

    sim = comandasSimulado()
    await new Promise<void>((r) => sim.server.listen(0, '127.0.0.1', r))
    prods.pollo = sim.nuevo('Pollo Entero', 60)
    prods.chicha = sim.nuevo('Chicha Morada 1 L', 8, { category: 'drink' })
    prods.papas = sim.nuevo('Papas fritas', 9)
    prods.anticucho = sim.nuevo('Anticucho', 10, { variants: [{ id: randomUUID(), name: 'Chico', price: 10 }, { id: randomUUID(), name: 'Grande', price: 15 }] })

    const sufijo = randomBytes(4).toString('hex')
    await db.query(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role) VALUES ($1, $2, 'x', 'Prueba', 'Carta', '999000666', 'MERCHANT')`,
      [dueno, `dueno-${sufijo}@prueba.local`],
    )
    tok = generateToken({ userId: dueno, email: 'dueno', role: 'MERCHANT' as never, tokenVersion: 0 })
    const m = await db.queryOne<{ id: string; group_id: string }>(
      `INSERT INTO merchants (name, address, lat, lng, status, is_open) VALUES ($1, 'Av. Carta 3', -5.0892, -81.1144, 'ACTIVE', true) RETURNING id, group_id`,
      [`Brasas ${sufijo}`],
    )
    local = m!.id
    groupId = m!.group_id
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [local, dueno])

    const app = express()
    app.use(express.json())
    for (const r of ['merchantGroups', 'menu', 'comandas']) app.use((await import(`../src/routes/${r}`)).default)
    api = http.createServer(app)
    setIo(new Server(api) as never)
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(api.address() as { port: number }).port}`

    const cat = (await json(await pedir('POST', `/merchant/${local}/categories`, { name: 'Brasas' }))).body.id
    for (const [k, nombre, precio] of [['pollo', 'Pollo entero', 58], ['chicha', 'Chicha morada 1L', 8], ['inca', 'Inca Kola 500 ml', 5]] as const) {
      items[k] = (await json(await pedir('POST', `/merchant/${local}/items`, { name: nombre, price: precio, categoryId: cat }))).body.id
    }
    const simUrl = `http://127.0.0.1:${(sim.server.address() as { port: number }).port}`
    assert.equal((await pedir('PUT', `/merchant/${local}/group/comandas`, { baseUrl: simUrl, token: TOKEN })).status, 200)
  })

  after(async () => {
    api?.close()
    sim?.server.close()
    if (!db) return
    await db.query('DELETE FROM dim_menu_item WHERE merchant_id = $1', [local])
    await db.query('DELETE FROM menu_items WHERE group_id = $1', [groupId])
    await db.query('DELETE FROM dim_merchant WHERE merchant_id = $1', [local])
    await db.query('DELETE FROM merchants WHERE id = $1', [local])
    await db.query('DELETE FROM merchant_groups WHERE id = $1', [groupId])
    await db.query('DELETE FROM users WHERE id = $1', [dueno])
    await db.query('DELETE FROM dim_usuarios WHERE usuario_id = $1', [dueno])
    await db.pool?.end()
  })

  test('nombres: sin tildes ni mayúsculas, y el parecido separa lo dudoso de lo distinto', () => {
    assert.equal(carta.normalizar('  Pollo  a la Brasa ¼ '), 'pollo a la brasa 1/4')
    assert.ok(carta.parecido(carta.normalizar('Chicha morada 1L'), carta.normalizar('Chicha Morada 1 L')) >= 0.75)
    assert.ok(carta.parecido('ceviche', 'pizza americana') < 0.5)
    assert.equal(carta.categoriaSugerida('Inca Kola 500 ml', null), 'drink')
    assert.equal(carta.categoriaSugerida('Lomo saltado', 'Platos'), 'food')
  })

  test('la propuesta: seguras, dudosas y lo que está de un solo lado', async () => {
    const r = await json(await pedir('GET', `/merchant/${local}/group/comandas/menu/proposal`))
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.seguras.map((p: any) => [p.itemName, p.productName]), [['Pollo entero', 'Pollo Entero']])
    assert.deepEqual(r.body.dudosas.map((p: any) => p.productName), ['Chicha Morada 1 L'])
    assert.deepEqual(r.body.soloComandas.map((p: any) => p.name).sort(), ['Anticucho', 'Papas fritas'])
    assert.deepEqual(r.body.soloMandaditos.map((p: any) => [p.name, p.suggestedCategory]), [['Inca Kola 500 ml', 'drink']])
  })

  test('aplicar: no se pierde ningún precio, se guarda la foto y queda la bitácora', async () => {
    const r = await json(await pedir('POST', `/merchant/${local}/group/comandas/menu/apply`, {
      vincular: [{ itemId: items.pollo, productId: prods.pollo.id }, { itemId: items.chicha, productId: prods.chicha.id }],
      importar: [prods.anticucho.id],
      exportar: [{ itemId: items.inca, category: 'drink' }],
    }))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.vinculados, 2) // pollo y chicha; la Inca Kola cuenta como creada
    assert.equal(r.body.exportados, 1)
    assert.equal(r.body.importados, 1)

    const pollo = await fila(items.pollo)
    assert.equal(pollo.name, 'Pollo Entero')
    assert.equal(pollo.price, 60)
    assert.equal(pollo.delivery_price, 58, 'el precio de aquí pasa a precio delivery')
    assert.equal((await enLaCarta()).get(items.pollo)!.price, '58.00', 'el cliente sigue pagando lo mismo')

    const inca = await fila(items.inca)
    assert.ok(inca.comandas_product_id, 'creado en Comandas y vinculado')
    assert.equal([...sim.productos.values()].find((p) => p.id === inca.comandas_product_id)?.category, 'drink')

    const anticucho = await db.queryOne<any>(
      `SELECT i.id, (SELECT count(*)::int FROM menu_list_items li WHERE li.item_id = i.id) AS cartas,
              (SELECT count(*)::int FROM menu_variant_links vl JOIN menu_options o ON o.id = vl.option_id
                 JOIN menu_option_groups g ON g.id = o.group_id WHERE g.item_id = i.id) AS tamanos
         FROM menu_items i WHERE i.group_id = $1 AND i.comandas_product_id = $2`,
      [groupId, prods.anticucho.id],
    )
    assert.equal(anticucho.cartas, 0, 'lo importado entra oculto')
    assert.equal(anticucho.tamanos, 2)

    assert.equal((await db.query('SELECT 1 FROM menu_sync_snapshots WHERE group_id = $1', [groupId])).length, 1)
    const log = await db.query<any>(`SELECT field, before_value, after_value FROM menu_sync_log WHERE item_id = $1 ORDER BY id`, [items.pollo])
    assert.ok(log.some((l) => l.field === 'name' && l.before_value === 'Pollo entero' && l.after_value === 'Pollo Entero'))
    assert.ok(log.some((l) => l.field === 'delivery_price' && l.after_value === '58.00'))
  })

  test('cada campo tiene un dueño: nombre y agotado en Comandas, precio delivery aquí', async () => {
    const nombre = await json(await pedir('PUT', `/merchant/${local}/items/${items.pollo}`, { name: 'Otro' }))
    assert.equal(nombre.status, 409)
    assert.equal(nombre.body.code, 'se_edita_en_comandas')
    assert.equal((await pedir('PUT', `/merchant/${local}/items/${items.pollo}/availability`, { isAvailable: false })).status, 409)
    assert.equal((await pedir('DELETE', `/merchant/${local}/items/${items.pollo}`)).status, 409)
    assert.equal((await pedir('PUT', `/merchant/${local}/items/${items.pollo}`, { deliveryPrice: 59, description: 'Con papas' })).status, 200)
    assert.equal((await fila(items.pollo)).delivery_price, 59)

    const panel = await json(await pedir('GET', `/merchant/${local}/menu`))
    const p = panel.body.items.find((i: any) => i.id === items.pollo)
    assert.equal(p.linked, true)
    assert.equal(p.comandasPrice, 60)
    assert.equal(panel.body.permissions.comandasLocal, true)
  })

  test('aviso de Comandas: se aplica la versión nueva, una vieja no pisa, y el agotado llega al local', async () => {
    prods.pollo.name = 'Pollo entero a la brasa'
    prods.pollo.price = 62
    prods.pollo.available = false
    prods.pollo.version = 5
    assert.equal(((await json(await aviso(prods.pollo.id, 5))).body).result, 'aplicado')
    const pollo = await fila(items.pollo)
    assert.equal(pollo.name, 'Pollo entero a la brasa')
    assert.equal(pollo.price, 62)
    assert.equal((await enLaCarta()).get(items.pollo)!.is_available, false)

    // Un aviso que llega tarde con una versión vieja
    prods.pollo.version = 4
    prods.pollo.name = 'Nombre viejo'
    assert.equal(((await json(await aviso(prods.pollo.id, 4))).body).result, 'igual')
    assert.equal((await fila(items.pollo)).name, 'Pollo entero a la brasa')

    // Firma de otro token: no entra
    const r = await fetch(`${base}/webhooks/comandas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Comandas-Timestamp': String(Math.floor(Date.now() / 1000)), 'X-Comandas-Signature': 'sha256=' + 'a'.repeat(64) },
      body: JSON.stringify({ event: 'product', product_id: prods.pollo.id, version: 9 }),
    })
    assert.equal(r.status, 401)
  })

  test('lo que desaparece de Comandas se archiva; lo nuevo se trae oculto en la reconciliación', async () => {
    sim.productos.delete(prods.papas.id)
    sim.productos.delete(prods.chicha.id)
    assert.equal(((await json(await aviso(prods.chicha.id, 2))).body).result, 'archivado')
    assert.equal((await fila(items.chicha)).is_archived, true)
    assert.equal((await enLaCarta()).has(items.chicha), false)

    sim.nuevo('Arroz chaufa', 22)
    const r = await json(await pedir('POST', `/merchant/${local}/group/comandas/menu/reconcile`))
    assert.equal(r.status, 200)
    assert.equal(r.body.importados, 1)
    assert.ok(await db.queryOne(`SELECT 1 FROM menu_items WHERE group_id = $1 AND name = 'Arroz chaufa'`, [groupId]))
  })

  test('desconectar: la carta se queda con la última copia y vuelve a ser editable', async () => {
    assert.equal((await pedir('DELETE', `/merchant/${local}/group/comandas`)).status, 200)
    const pollo = await fila(items.pollo)
    assert.equal(pollo.comandas_product_id, null)
    assert.equal(pollo.name, 'Pollo entero a la brasa')
    assert.equal((await pedir('PUT', `/merchant/${local}/items/${items.pollo}`, { name: 'Pollo de la casa' })).status, 200)
  })
})
