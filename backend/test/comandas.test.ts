// ============================================================
// Pruebas de la comanda automática en Comandas (ciclo 82, parte 1)
// ============================================================
// Contra un Comandas simulado: el pedido pagado de un local emparejado sale por
// su sede una sola vez, la anulación llega aunque el pedido se borre, y un local
// cuyas comandas no salen se pausa solo hasta que vuelven a salir.

import { test, before, after, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'
process.env.PAYMENT_TOKEN_KEY = process.env.PAYMENT_TOKEN_KEY || randomBytes(32).toString('base64')
process.env.COMANDAS_TIMEOUT_MS = '2000'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const TOKEN = 'cmi_' + 'x'.repeat(48)
const SEDE = randomUUID()

/** Lo mínimo de Comandas que usa Mandaditos, con un estado que la prueba controla. */
function comandasSimulado() {
  const estado = {
    caido: false,
    impresion: 'pending' as 'pending' | 'printed' | 'failed',
    pedidos: new Map<string, any>(),
    anulados: [] as string[],
    recibidos: [] as any[],
  }
  const server = http.createServer(async (req, res) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'Token de integración inválido' })
    if (estado.caido) return json(503, { message: 'Mantenimiento' })
    let cuerpo = ''
    for await (const c of req) cuerpo += c
    const url = req.url ?? ''
    const resumen = (externalId: string) => ({
      id: estado.pedidos.get(externalId).id,
      cancelled: estado.anulados.includes(externalId),
      print: { status: estado.impresion, errors: estado.impresion === 'failed' ? ['Sin impresora activa'] : [] },
    })
    if (req.method === 'GET' && url === '/api/integrations/mandaditos/locations') {
      return json(200, { tenant: { name: 'Pollería SAC' }, locations: [{ id: SEDE, name: 'Principal' }] })
    }
    if (req.method === 'POST' && url === '/api/integrations/mandaditos/orders') {
      const p = JSON.parse(cuerpo)
      estado.recibidos.push(p)
      const nuevo = !estado.pedidos.has(p.external_id)
      if (nuevo) estado.pedidos.set(p.external_id, { id: randomUUID(), ...p })
      return json(nuevo ? 201 : 200, { ...resumen(p.external_id), duplicate: !nuevo })
    }
    const m = url.match(/^\/api\/integrations\/mandaditos\/orders\/([^/]+)(\/cancel)?$/)
    if (m && estado.pedidos.has(m[1])) {
      if (m[2]) estado.anulados.push(m[1])
      return json(200, resumen(m[1]))
    }
    return json(404, { message: 'no' })
  })
  return { server, estado }
}

describe('comanda automática en Comandas', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let db: typeof import('../src/db')
  let comandas: typeof import('../src/services/comandas')
  let api: http.Server
  let base = ''
  let sim: ReturnType<typeof comandasSimulado>
  let simUrl = ''
  const ids = { dueno: randomUUID(), cliente: randomUUID() }
  const tok = { dueno: '' }
  let local = ''
  let groupId = ''
  const pedidos: string[] = []

  const pedir = (method: string, p: string, b?: unknown) =>
    fetch(`${base}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.dueno}` },
      body: b === undefined ? undefined : JSON.stringify(b),
    })

  async function pedidoPagado(): Promise<string> {
    const id = randomUUID()
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee,
                           pickup_address, delivery_address, delivery_lat, delivery_lng, payment_status)
       VALUES ($1, $2, 'MERCHANT', $3, 'PREPARING', '2x Pollo', 5, 'Local', 'Jr. Secreto 123', -5.08, -81.1, 'paid')`,
      [id, ids.cliente, local],
    )
    pedidos.push(id)
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at)
       VALUES ($1, $2, 'PREPARING', 25, now() + interval '25 minutes')`,
      [id, local],
    )
    await db.query(
      `INSERT INTO merchant_order_items (order_id, name_snapshot, unit_price_snapshot, quantity, options_snapshot, line_total, note)
       VALUES ($1, 'Pollo entero', 58, 2, '[{"grupo":"Cremas","opcion":"Ají","delta":0}]', 116, 'Sin ensalada'),
              ($1, 'Chicha 1L', 8, 1, NULL, 8, NULL)`,
      [id],
    )
    return id
  }

  const cola = (orderId: string) =>
    db.query<any>('SELECT kind, status, print_status, attempts, last_error FROM merchant_order_dispatch WHERE order_id = $1 ORDER BY kind DESC', [orderId])

  before(async () => {
    db = await import('../src/db')
    comandas = await import('../src/services/comandas')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default

    sim = comandasSimulado()
    await new Promise<void>((r) => sim.server.listen(0, '127.0.0.1', r))
    simUrl = `http://127.0.0.1:${(sim.server.address() as { port: number }).port}`

    const sufijo = randomBytes(4).toString('hex')
    for (const [k, rol] of [['dueno', 'MERCHANT'], ['cliente', 'CLIENT']] as const) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Comandas', '999000555', $3)`,
        [ids[k], `${k}-${sufijo}@prueba.local`, rol],
      )
    }
    tok.dueno = generateToken({ userId: ids.dueno, email: 'dueno', role: 'MERCHANT' as never, tokenVersion: 0 })
    const m = await db.queryOne<{ id: string; group_id: string }>(
      `INSERT INTO merchants (name, address, lat, lng, status, is_open)
       VALUES ($1, 'Av. Prueba 2', -5.0892, -81.1144, 'ACTIVE', true) RETURNING id, group_id`,
      [`Pollería ${sufijo}`],
    )
    local = m!.id
    groupId = m!.group_id
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [local, ids.dueno])

    const app = express()
    app.use(express.json())
    for (const r of ['merchantGroups', 'comandas']) app.use((await import(`../src/routes/${r}`)).default)
    api = http.createServer(app)
    setIo(new Server(api) as never)
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(api.address() as { port: number }).port}`
  })

  beforeEach(() => {
    sim.estado.caido = false
    sim.estado.impresion = 'pending'
  })

  after(async () => {
    api?.close()
    sim?.server.close()
    if (!db) return
    await db.query('DELETE FROM merchant_order_dispatch WHERE merchant_id = $1 OR order_id = ANY($2)', [local, pedidos])
    await db.query(
      `DELETE FROM fact_pedidos f USING dim_usuarios d WHERE f.usuario_key = d.usuario_key AND d.usuario_id = ANY($1)`,
      [Object.values(ids)],
    )
    await db.query('DELETE FROM orders WHERE id = ANY($1)', [pedidos])
    await db.query('DELETE FROM dim_merchant WHERE merchant_id = $1', [local])
    await db.query('DELETE FROM merchants WHERE id = $1', [local])
    await db.query('DELETE FROM merchant_groups WHERE id = $1', [groupId])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [Object.values(ids)])
    await db.query('DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)', [Object.values(ids)])
    await db.pool?.end()
  })

  test('sin conectar, un pedido pagado no entra a la cola', async () => {
    const id = await pedidoPagado()
    assert.equal(await comandas.encolarComanda(id), false)
    assert.equal((await cola(id)).length, 0)
  })

  test('un token mal pegado no queda como conectado', async () => {
    const r = await pedir('PUT', `/merchant/${local}/group/comandas`, { baseUrl: simUrl, token: 'cmi_' + 'y'.repeat(48) })
    assert.equal(r.status, 400)
    assert.equal(((await r.json()) as any).code, 'token_invalido')
    assert.equal((await db.query('SELECT 1 FROM group_integrations WHERE group_id = $1', [groupId])).length, 0)
  })

  test('conectar: con un local y una sede se emparejan solos, y el token se guarda cifrado', async () => {
    const r = await pedir('PUT', `/merchant/${local}/group/comandas`, { baseUrl: simUrl, token: TOKEN })
    assert.equal(r.status, 200)
    const g = await db.queryOne<any>('SELECT token_sealed FROM group_integrations WHERE group_id = $1', [groupId])
    assert.ok(!g.token_sealed.includes(TOKEN))
    const estado = (await (await pedir('GET', `/merchant/${local}/group/comandas`)).json()) as any
    assert.equal(estado.connected, true)
    assert.equal(estado.locals[0].locationId, SEDE)
  })

  test('el pedido pagado sale una vez, sin datos del cliente, y se sabe cuándo se imprimió', async () => {
    const id = await pedidoPagado()
    assert.equal(await comandas.encolarComanda(id), true)
    assert.equal(await comandas.encolarComanda(id), false) // webhook y conciliación: una sola fila
    await comandas.barrerComandas()

    const enviado = sim.estado.recibidos.find((p) => p.external_id === id)
    assert.equal(enviado.location_id, SEDE)
    assert.equal(enviado.code, id.slice(-4).toUpperCase(), 'mismo código que el tablero')
    assert.equal(enviado.prep_minutes, 25)
    assert.deepEqual(
      enviado.items.map((i: any) => [i.name, i.quantity, i.unit_price, i.modifiers]),
      [['Chicha 1L', 1, 8, []], ['Pollo entero', 2, 58, ['Ají']]],
    )
    assert.ok(!JSON.stringify(enviado).includes('Secreto'), 'la dirección del cliente no viaja')
    assert.equal((await cola(id))[0].status, 'SENT', JSON.stringify(await cola(id)))

    sim.estado.impresion = 'printed'
    await comandas.barrerComandas()
    assert.equal((await cola(id))[0].print_status, 'printed')
    const tablero = (await (await pedir('GET', `/merchant/${local}/comandas`)).json()) as any
    assert.equal(tablero.orders.find((o: any) => o.orderId === id).state, 'printed')
  })

  test('cancelar o borrar el pedido manda el ANULADO; si no había salido, no manda nada', async () => {
    const enviado = await pedidoPagado()
    await comandas.encolarComanda(enviado)
    await comandas.barrerComandas()
    await db.query(`UPDATE orders SET status = 'CANCELLED' WHERE id = $1`, [enviado])
    await comandas.barrerComandas()
    assert.ok(sim.estado.anulados.includes(enviado))

    // Comandas caído: la comanda no sale, y el pedido se borra antes de que vuelva
    sim.estado.caido = true
    const pendiente = await pedidoPagado()
    await comandas.encolarComanda(pendiente)
    await db.query('DELETE FROM merchant_orders WHERE order_id = $1', [pendiente])
    await db.query('DELETE FROM merchant_order_items WHERE order_id = $1', [pendiente])
    await db.query('DELETE FROM orders WHERE id = $1', [pendiente])
    sim.estado.caido = false
    await db.query(`UPDATE merchant_order_dispatch SET next_attempt_at = now() WHERE order_id = $1`, [pendiente])
    await comandas.barrerComandas()
    // Según quién llegue primero (el barrido que dispara el encolado o el borrado), la anulación
    // llega a encolarse o no; en los dos casos nada queda pendiente y nada se imprime
    const filas = await cola(pendiente)
    assert.ok(filas.length >= 1 && filas.every((f: any) => f.status === 'SKIPPED'), JSON.stringify(filas))
    assert.ok(!sim.estado.anulados.includes(pendiente))
  })

  test('si las comandas no salen, el local se pausa solo; al volver a imprimir se despausa', async () => {
    sim.estado.impresion = 'failed'
    for (let i = 0; i < 2; i++) {
      await comandas.encolarComanda(await pedidoPagado())
      await comandas.barrerComandas()
    }
    await comandas.barrerComandas()
    const pausado = await db.queryOne<any>('SELECT paused_until FROM merchants WHERE id = $1', [local])
    assert.ok(pausado.paused_until && new Date(pausado.paused_until) > new Date(), 'quedó en pausa')

    sim.estado.impresion = 'printed'
    await comandas.encolarComanda(await pedidoPagado())
    await comandas.barrerComandas()
    await comandas.barrerComandas()
    const despues = await db.queryOne<any>('SELECT paused_until FROM merchants WHERE id = $1', [local])
    assert.equal(despues.paused_until, null)
  })

  test('Comandas caído: reintenta con espera, y desde el panel se puede reintentar lo fallido', async () => {
    sim.estado.caido = true
    const id = await pedidoPagado()
    await comandas.encolarComanda(id)
    await comandas.barrerComandas()
    let f = (await cola(id))[0]
    assert.equal(f.status, 'PENDING')
    assert.equal(f.attempts, 1)

    await db.query(`UPDATE merchant_order_dispatch SET status = 'FAILED' WHERE order_id = $1`, [id])
    sim.estado.caido = false
    const r = await pedir('POST', `/merchant/${local}/comandas/${id}/retry`)
    assert.equal(r.status, 200)
    await comandas.barrerComandas()
    f = (await cola(id))[0]
    assert.equal(f.status, 'SENT')
  })

  test('la dirección de Comandas: https en producción y nunca una interna', () => {
    const antes = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      assert.equal(comandas.urlDeComandasValida('https://comandas.codigma.pe/'), 'https://comandas.codigma.pe')
      assert.equal(comandas.urlDeComandasValida('http://comandas.codigma.pe'), null)
      assert.equal(comandas.urlDeComandasValida('https://10.0.0.5'), null)
      assert.equal(comandas.urlDeComandasValida('https://postgres.railway.internal'), null)
      assert.equal(comandas.urlDeComandasValida('https://localhost:8000'), null)
    } finally {
      process.env.NODE_ENV = antes
    }
  })

  /** Lo que mandaría Comandas: firmado con el SHA-256 del token como clave. */
  function aviso(event: string, externalId: string, minutos: number | null = null, opts: { ts?: number; token?: string } = {}) {
    const ts = String(opts.ts ?? Math.floor(Date.now() / 1000))
    const clave = createHash('sha256').update(opts.token ?? TOKEN).digest('hex')
    const firma = createHmac('sha256', clave).update(`${ts}.${event}.${externalId}.${minutos ?? ''}`).digest('hex')
    return fetch(`${base}/webhooks/comandas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Comandas-Timestamp': ts, 'X-Comandas-Signature': `sha256=${firma}` },
      body: JSON.stringify({ event, external_id: externalId, prep_minutes: minutos }),
    })
  }

  test('la vuelta: minutos, impreso y listo desde la cocina de Comandas, solo con firma válida', async () => {
    const id = await pedidoPagado()
    await comandas.encolarComanda(id)
    await comandas.barrerComandas()

    // Firma de otro token, o vieja: no entra
    assert.equal((await aviso('ready', id, null, { token: 'cmi_' + 'z'.repeat(48) })).status, 401)
    assert.equal((await aviso('ready', id, null, { ts: Math.floor(Date.now() / 1000) - 600 })).status, 401)
    const sigue = await db.queryOne<any>('SELECT status FROM merchant_orders WHERE order_id = $1', [id])
    assert.equal(sigue.status, 'PREPARING')

    assert.equal((await aviso('prep', id, 40)).status, 200)
    const prep = await db.queryOne<any>('SELECT prep_minutes FROM merchant_orders WHERE order_id = $1', [id])
    assert.equal(prep.prep_minutes, 40)

    assert.equal((await aviso('printed', id)).status, 200)
    assert.equal((await cola(id))[0].print_status, 'printed')

    assert.equal((await aviso('ready', id)).status, 200)
    const listo = await db.queryOne<any>('SELECT status FROM merchant_orders WHERE order_id = $1', [id])
    assert.equal(listo.status, 'READY')
    // Repetido: no rompe nada
    assert.equal((await aviso('ready', id)).status, 200)

    // Un pedido que ya no existe: 200 para que Comandas no reintente
    assert.equal((await aviso('ready', randomUUID())).status, 200)
  })
})
