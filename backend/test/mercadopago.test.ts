// ============================================================
// Pruebas del cobro con Mercado Pago Split 1:1 (ciclo 81)
// ============================================================
// Corre contra la base LOCAL y un Mercado Pago SIMULADO (se intercepta
// `fetch`): no hace falta cuenta ni red. Nunca toca una base remota: si
// DATABASE_URL no apunta a localhost, las pruebas que usan base se saltan.
//
//   npm test            (DATABASE_URL de .env.docker)
//
// Crea sus propios usuarios y pedidos sobre el comercio demo del seed y los
// borra al terminar.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

// ── Entorno: antes de importar nada del backend (lee process.env al cargar) ──
Object.assign(process.env, {
  MP_CLIENT_ID: 'app-test',
  MP_CLIENT_SECRET: 'secret-test',
  MP_REDIRECT_URI: 'https://api.test/mercadopago/oauth/callback',
  MP_WEBHOOK_SECRET: 'whsec-test',
  MP_TEST_MODE: 'false',
  APP_URL: 'https://api.test',
  MERCHANT_PANEL_URL: '',
  PAYMENT_TOKEN_KEY: randomBytes(32).toString('base64'),
  JWT_SECRET: process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789',
})

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'

// ── Mercado Pago simulado ──
const MP = 'https://api.mercadopago.com'
const realFetch = globalThis.fetch
const sim = {
  challenge: '',
  pagos: {} as Record<string, any>,
  seq: 1000,
  reembolsos: [] as Array<{ paymentId: string; amount?: number; idem: string }>,
  tokenRevocado: false,
}
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } })

globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url)
  if (u.includes('exp.host')) return json({ data: [] }) // push: nunca a teléfonos reales
  if (!u.startsWith(MP)) return realFetch(url, init)
  const path = u.slice(MP.length)
  const body = init?.body ? JSON.parse(init.body) : {}
  const auth = String(init?.headers?.Authorization ?? '')

  if (path === '/oauth/token') {
    if (body.grant_type === 'authorization_code') {
      const ch = createHash('sha256').update(body.code_verifier ?? '').digest('base64url')
      if (ch !== sim.challenge) return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: 'APP_USR-seller-1', refresh_token: 'TG-r1', public_key: 'APP_USR-pk', user_id: 777, expires_in: 15552000, live_mode: false })
    }
    if (body.grant_type === 'refresh_token' && body.refresh_token === 'TG-r1') {
      return json({ access_token: 'APP_USR-seller-2', refresh_token: 'TG-r2', public_key: 'APP_USR-pk', user_id: 777, expires_in: 15552000, live_mode: false })
    }
    return json({ error: 'invalid_grant' }, 400)
  }
  if (!auth.startsWith('Bearer APP_USR-seller-') || sim.tokenRevocado) return json({ message: 'invalid token' }, 401)

  if (path === '/users/me') return json({ id: 777 })
  if (path === '/v1/payments' && init.method === 'POST') {
    const id = ++sim.seq
    const ok = body.token === 'yape-ok'
    const p = { id, status: ok ? 'approved' : 'rejected', status_detail: ok ? 'accredited' : 'cc_rejected_insufficient_amount', transaction_amount: body.transaction_amount, currency_id: 'PEN', external_reference: body.external_reference, collector_id: 777, payment_method_id: 'yape', date_approved: null, _notif: body.notification_url, _idem: init.headers['X-Idempotency-Key'] }
    sim.pagos[id] = p
    return json(p, 201)
  }
  if (path === '/checkout/preferences') return json({ id: 'pref-1', init_point: 'https://mp/init', sandbox_init_point: 'https://mp/sandbox' })
  if (path.startsWith('/v1/payments/search')) {
    const ref = new URLSearchParams(path.split('?')[1]).get('external_reference')
    return json({ results: Object.values(sim.pagos).filter((p: any) => p.external_reference === ref).reverse() })
  }
  const reembolso = path.match(/^\/v1\/payments\/(\d+)\/refunds$/)
  if (reembolso) {
    sim.reembolsos.push({ paymentId: reembolso[1], amount: body.amount, idem: init.headers['X-Idempotency-Key'] })
    return json({ id: 9000 + sim.reembolsos.length, payment_id: Number(reembolso[1]), amount: body.amount ?? 0, status: 'approved' }, 201)
  }
  const pago = path.match(/^\/v1\/payments\/(\d+)$/)
  if (pago) return sim.pagos[pago[1]] ? json(sim.pagos[pago[1]]) : json({}, 404)
  return json({ message: 'no simulado ' + path }, 404)
}) as typeof fetch

// ── Pruebas sin base ──

describe('piezas sueltas', () => {
  test('secretBox cifra, abre, y detecta manipulación', async () => {
    const { sellar, abrir } = await import('../src/services/secretBox')
    const s = sellar('APP_USR-secreto')
    assert.ok(s.startsWith('v1.') && !s.includes('secreto'))
    assert.equal(abrir(s), 'APP_USR-secreto')
    const partes = s.split('.')
    partes[3] = Buffer.from('otra cosa').toString('base64url')
    assert.throws(() => abrir(partes.join('.')))
  })

  test('firma del webhook según el manifiesto de Mercado Pago', async () => {
    const { firmaValida } = await import('../src/routes/payments')
    const v1 = createHmac('sha256', 'k').update('id:abc123;request-id:r-1;ts:99;').digest('hex')
    assert.equal(firmaValida(`ts=99,v1=${v1}`, 'r-1', 'ABC123', 'k'), true) // data.id en minúsculas
    assert.equal(firmaValida(`ts=99,v1=${v1}`, 'r-2', 'abc123', 'k'), false)
    assert.equal(firmaValida(`ts=99,v1=${'0'.repeat(64)}`, 'r-1', 'abc123', 'k'), false)
    assert.equal(firmaValida(undefined, 'r-1', 'abc123', 'k'), false)
  })

  test('la URL de autorización lleva PKCE S256 y el state', async () => {
    const { urlDeAutorizacion, nuevoPkce } = await import('../src/services/mercadoPago')
    const { verifier, challenge } = nuevoPkce()
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge)
    const u = new URL(urlDeAutorizacion('st-1', challenge))
    assert.equal(u.host, 'auth.mercadopago.com.pe')
    assert.equal(u.searchParams.get('state'), 'st-1')
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  })
})

// ── Flujo completo contra la base local ──

describe('flujo con base local', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let tokOwner = ''
  let respaldo: { cuentas: Record<string, unknown>[]; cobro: Record<string, string | null> | undefined } | undefined
  let tokCliente = ''
  const ids = { owner: randomUUID(), cliente: randomUUID() }
  const pedidos: string[] = []

  const H = (t: string) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${t}` })
  const get = (p: string, t: string) => realFetch(`${base}${p}`, { headers: H(t) })
  const post = (p: string, t: string, b?: unknown) =>
    realFetch(`${base}${p}`, { method: 'POST', headers: H(t), body: JSON.stringify(b ?? {}) })

  /** Un pedido de comercio sin pagar, como lo deja el checkout. */
  async function nuevoPedido(monto = 25, publicadoHaceMin = 0, provider = 'MERCADOPAGO'): Promise<string> {
    const id = randomUUID()
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description,
                           delivery_fee, payment_method, payment_status, published_at)
       VALUES ($1, $2, 'MERCHANT', $3, 'PENDING_ASSIGNMENT', '1x Prueba', 5, 'YAPE', 'pending',
               now() - make_interval(mins => $4))`,
      [id, ids.cliente, MERCHANT, publicadoHaceMin],
    )
    await db.query(
      `INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at)
       VALUES ($1, $2, 'PREPARING', 10, now() + interval '10 minutes')`,
      [id, MERCHANT],
    )
    await db.query(
      `INSERT INTO merchant_charges (order_id, items_subtotal, discount_amount, charged_amount,
                                     commission, paid_to_merchant, method, provider, status)
       VALUES ($1, $2, 0, $2, 0, $2, 'YAPE', $3, 'PENDING')`,
      [id, monto, provider],
    )
    pedidos.push(id)
    return id
  }

  const estado = (id: string) =>
    db.queryOne<any>(
      `SELECT o.status, o.payment_status, o.cancel_reason_code, mc.status AS cobro, mc.provider_ref
         FROM orders o LEFT JOIN merchant_charges mc ON mc.order_id = o.id WHERE o.id = $1`,
      [id],
    )

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default
    const payments = (await import('../src/routes/payments')).default
    const connect = (await import('../src/routes/mercadoPagoConnect')).default
    const orders = (await import('../src/routes/orders')).default
    const admin = (await import('../src/routes/adminActions')).default
    const manual = (await import('../src/routes/pagoManual')).default

    const sufijo = randomBytes(4).toString('hex')
    for (const [id, rol, email] of [
      [ids.owner, 'MERCHANT', `owner-${sufijo}@prueba.local`],
      [ids.cliente, 'CLIENT', `cliente-${sufijo}@prueba.local`],
    ]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Pagos', '999000111', $3)`,
        [id, email, rol],
      )
    }
    await db.query(
      `INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`,
      [MERCHANT, ids.owner],
    )
    // El comercio demo es el mismo que se usa a mano en el emulador: se guarda
    // su conexión con Mercado Pago y su modo de cobro para devolverlos al final.
    // Sin esto, correr las pruebas borraba la cuenta sandbox conectada por OAuth.
    respaldo = {
      cuentas: (await db.query(`SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1`, [MERCHANT])),
      cobro: (await db.query(
        `SELECT payment_mode, payment_qr_file_name, payment_qr_holder, payment_qr_phone
           FROM merchants WHERE id = $1`,
        [MERCHANT],
      ))[0],
    }
    await db.query(`DELETE FROM merchant_payment_accounts WHERE merchant_id = $1`, [MERCHANT])
    // Se suelta el QR (sin borrar el archivo): subir uno nuevo borra el anterior
    // del disco, y el anterior es el del comercio demo.
    await db.query(
      `UPDATE merchants SET payment_mode = 'MERCADOPAGO', payment_qr_file_name = NULL,
                            payment_qr_holder = NULL, payment_qr_phone = NULL WHERE id = $1`,
      [MERCHANT],
    )
    tokOwner = generateToken({ userId: ids.owner, email: 'o', role: 'MERCHANT', tokenVersion: 0 })
    tokCliente = generateToken({ userId: ids.cliente, email: 'c', role: 'CLIENT', tokenVersion: 0 })

    const app = express()
    app.use(express.json())
    app.use(payments)
    app.use(connect)
    app.use(orders)
    app.use(admin)
    app.use(manual)
    server = http.createServer(app)
    setIo(new Server(server) as any)
    await new Promise<void>((r) => server.listen(0, r))
    base = `http://127.0.0.1:${(server.address() as any).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    // Las imágenes que subieron las pruebas (capturas, comprobantes, el QR).
    const { unlink } = await import('node:fs/promises')
    const up = await import('../src/config/uploads')
    const archivos = await db.query<{ ruta: string | null }>(
      `SELECT proof_file_name AS ruta FROM merchant_charges WHERE order_id = ANY($1)
       UNION ALL SELECT proof_file_name FROM refunds WHERE order_id = ANY($1)
       UNION ALL SELECT payment_qr_file_name FROM merchants WHERE id = $2`,
      [pedidos, MERCHANT],
    )
    for (const { ruta } of archivos) {
      if (!ruta) continue
      const abs = up.resolvePayproofPath(ruta) ?? up.resolveRefundproofPath(ruta) ?? up.resolveMerchantImagePath(ruta)
      if (abs) await unlink(abs).catch(() => {})
    }
    await db.query(`DELETE FROM refunds WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_charges WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_orders WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM order_audit WHERE order_id = ANY($1)`, [pedidos])
    // El trigger del DW copió cada pedido y cada usuario de prueba: también se van.
    await db.query(
      `DELETE FROM fact_pedidos f USING dim_usuarios d
        WHERE f.usuario_key = d.usuario_key AND d.usuario_id = ANY($1)`,
      [[ids.owner, ids.cliente]],
    )
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM payment_events WHERE provider = 'MERCADOPAGO' AND created_at > now() - interval '1 hour'`)
    await db.query(`DELETE FROM admin_audit WHERE target_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM merchant_payment_accounts WHERE merchant_id = $1`, [MERCHANT])
    if (respaldo?.cuentas.length) {
      await db.query(
        `INSERT INTO merchant_payment_accounts
         SELECT * FROM json_populate_recordset(NULL::merchant_payment_accounts, $1::json)`,
        [JSON.stringify(respaldo.cuentas)],
      )
    }
    const cobro = respaldo?.cobro
    await db.query(
      `UPDATE merchants SET payment_mode = $2, payment_qr_file_name = $3,
                            payment_qr_holder = $4, payment_qr_phone = $5 WHERE id = $1`,
      [
        MERCHANT,
        cobro?.payment_mode ?? 'MERCADOPAGO',
        cobro?.payment_qr_file_name ?? null,
        cobro?.payment_qr_holder ?? null,
        cobro?.payment_qr_phone ?? null,
      ],
    )
    await db.query(`DELETE FROM mp_oauth_states WHERE user_id = $1`, [ids.owner])
    await db.query(`DELETE FROM merchant_users WHERE user_id = $1`, [ids.owner])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [[ids.owner, ids.cliente]])
    await db.query(`DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)`, [[ids.owner, ids.cliente]])
    await db.pool?.end()
  })

  test('sin cuenta: el comercio no es pedible y el checkout responde comercio_sin_cobro', async () => {
    const { comprobarDisponibilidad } = await import('../src/services/merchantAvailability')
    assert.equal((await comprobarDisponibilidad(MERCHANT)).motivo, 'sin_cobro')
    const id = await nuevoPedido()
    const r = await get(`/payments/config?orderId=${id}`, tokCliente)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'comercio_sin_cobro')
  })

  test('conectar: solo el dueño, state de un solo uso, tokens cifrados', async () => {
    assert.equal((await post(`/merchant/${MERCHANT}/payment-account/connect`, tokCliente)).status, 404)
    const r = await post(`/merchant/${MERCHANT}/payment-account/connect`, tokOwner)
    const url = new URL((await r.json()).authorizeUrl)
    sim.challenge = url.searchParams.get('code_challenge')!
    const state = url.searchParams.get('state')!
    assert.equal((await realFetch(`${base}/mercadopago/oauth/callback?code=TG&state=${state}`)).status, 200)
    assert.equal((await realFetch(`${base}/mercadopago/oauth/callback?code=TG&state=${state}`)).status, 400)
    const fila = await db.queryOne<any>(`SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1`, [MERCHANT])
    assert.ok(fila.access_token_enc.startsWith('v1.') && !fila.access_token_enc.includes('seller'))
    assert.equal(fila.mp_user_id, '777')
  })

  test('la flota no ve un pedido de comercio sin pagar', async () => {
    const { sqlVisibleParaFlota } = await import('../src/config/merchants')
    const id = await nuevoPedido()
    const visible = async () =>
      (await db.queryOne<{ ok: boolean }>(`SELECT ${sqlVisibleParaFlota('o')} AS ok FROM orders o WHERE id = $1`, [id]))!.ok
    assert.equal(await visible(), false)
    await post('/payments/checkout', tokCliente, { orderId: id, method: 'YAPE', yapeToken: 'yape-ok' })
    assert.equal(await visible(), true)
  })

  test('Yape: rechazo con motivo, luego aprobado, y no se cobra dos veces', async () => {
    const id = await nuevoPedido()
    let r = await post('/payments/checkout', tokCliente, { orderId: id, method: 'YAPE', yapeToken: 'yape-bad' })
    assert.equal(r.status, 402)
    assert.match((await r.json()).error, /saldo/)
    assert.equal((await estado(id)).payment_status, 'payment_failed')

    r = await post('/payments/checkout', tokCliente, { orderId: id, method: 'YAPE', yapeToken: 'yape-ok' })
    const j = await r.json()
    assert.equal(j.status, 'paid')
    assert.ok(sim.pagos[j.paymentId]._notif.includes(`m=${MERCHANT}`))
    const e = await estado(id)
    assert.equal(e.payment_status, 'paid')
    assert.equal(e.cobro, 'PAID')
    assert.equal(e.provider_ref, j.paymentId)
    assert.equal((await post('/payments/checkout', tokCliente, { orderId: id, method: 'YAPE', yapeToken: 'yape-ok' })).status, 409)
  })

  test('tarjeta: Checkout Pro y confirmación por conciliación, sin webhook', async () => {
    const id = await nuevoPedido(30)
    const r = await post('/payments/checkout', tokCliente, { orderId: id, method: 'TARJETA' })
    assert.equal((await r.json()).checkoutUrl, 'https://mp/init')
    const pid = ++sim.seq
    sim.pagos[pid] = { id: pid, status: 'approved', status_detail: 'accredited', transaction_amount: 30, currency_id: 'PEN', external_reference: id, collector_id: 777, payment_method_id: 'visa' }
    const s = await (await get(`/payments/${id}/status`, tokCliente)).json()
    assert.equal(s.paymentStatus, 'paid')
  })

  test('un pago por menos del importe no da el pedido por pagado', async () => {
    const id = await nuevoPedido(40)
    const pid = ++sim.seq
    sim.pagos[pid] = { id: pid, status: 'approved', status_detail: 'accredited', transaction_amount: 1, currency_id: 'PEN', external_reference: id, collector_id: 777, payment_method_id: 'visa' }
    const s = await (await get(`/payments/${id}/status`, tokCliente)).json()
    assert.notEqual(s.paymentStatus, 'paid')
  })

  test('webhook: firma inválida 401; válida se aplica leyendo el pago', async () => {
    const id = await nuevoPedido(20)
    const pid = ++sim.seq
    sim.pagos[pid] = { id: pid, status: 'approved', status_detail: 'accredited', transaction_amount: 20, currency_id: 'PEN', external_reference: id, collector_id: 777, payment_method_id: 'visa' }
    const url = `${base}/webhooks/mercadopago?m=${MERCHANT}&data.id=${pid}&type=payment`
    const cuerpo = JSON.stringify({ id: randomUUID(), type: 'payment', data: { id: String(pid) } })
    let r = await realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': 'q1', 'x-signature': `ts=1,v1=${'0'.repeat(64)}` }, body: cuerpo })
    assert.equal(r.status, 401)
    const v1 = createHmac('sha256', 'whsec-test').update(`id:${pid};request-id:q2;ts:2;`).digest('hex')
    r = await realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': 'q2', 'x-signature': `ts=2,v1=${v1}` }, body: cuerpo })
    assert.equal(r.status, 200)
    await new Promise((ok) => setTimeout(ok, 300)) // se procesa después de responder
    assert.equal((await estado(id)).payment_status, 'paid')
  })

  test('el cliente cancela un pedido sin pagar; uno pagado no', async () => {
    const id = await nuevoPedido()
    let r = await realFetch(`${base}/orders/${id}/status`, { method: 'PUT', headers: H(tokCliente), body: JSON.stringify({ status: 'CANCELLED' }) })
    assert.equal(r.status, 200)
    const e = await estado(id)
    assert.equal(e.status, 'CANCELLED')
    assert.equal(e.cancel_reason_code, 'CLIENTE_DESISTIO')

    const pagado = await nuevoPedido()
    await post('/payments/checkout', tokCliente, { orderId: pagado, method: 'YAPE', yapeToken: 'yape-ok' })
    r = await realFetch(`${base}/orders/${pagado}/status`, { method: 'PUT', headers: H(tokCliente), body: JSON.stringify({ status: 'CANCELLED' }) })
    assert.equal(r.status, 409)
  })

  test('barrido: cancela lo vencido sin pagar, pero rescata lo pagado sin aviso', async () => {
    const { barrerComerciosSinPagar, SIN_PAGO_TTL_MINUTES } = await import('../src/services/cobroComercio')
    const vencido = await nuevoPedido(10, SIN_PAGO_TTL_MINUTES + 1)
    const pagadoSinAviso = await nuevoPedido(10, SIN_PAGO_TTL_MINUTES + 1)
    const reciente = await nuevoPedido(10, 1)
    const pid = ++sim.seq
    sim.pagos[pid] = { id: pid, status: 'approved', status_detail: 'accredited', transaction_amount: 10, currency_id: 'PEN', external_reference: pagadoSinAviso, collector_id: 777, payment_method_id: 'yape' }

    await barrerComerciosSinPagar()
    assert.equal((await estado(vencido)).cancel_reason_code, 'SIN_PAGO')
    assert.equal((await estado(vencido)).cobro, 'FAILED')
    assert.equal((await estado(pagadoSinAviso)).payment_status, 'paid')
    assert.equal((await estado(reciente)).status, 'PENDING_ASSIGNMENT')
  })

  test('pago que llega después de cancelar por falta de pago se devuelve solo', async () => {
    const { barrerComerciosSinPagar, SIN_PAGO_TTL_MINUTES, aplicarPago } = await import('../src/services/cobroComercio')
    const id = await nuevoPedido(12, SIN_PAGO_TTL_MINUTES + 1)
    await barrerComerciosSinPagar()
    assert.equal((await estado(id)).status, 'CANCELLED')
    const pid = ++sim.seq
    const pago = { id: pid, status: 'approved', status_detail: 'accredited', transaction_amount: 12, currency_id: 'PEN', external_reference: id, collector_id: 777, payment_method_id: 'yape', date_approved: null }
    sim.pagos[pid] = pago
    await aplicarPago(id, pago as any, '777')
    const r = await db.queryOne<any>(`SELECT status, reason FROM refunds WHERE order_id = $1`, [id])
    assert.equal(r?.reason, 'PAGO_TARDIO')
    assert.equal(r?.status, 'DONE')
    assert.ok(sim.reembolsos.some((x) => x.paymentId === String(pid)))
  })

  test('admin: cancelar un pedido pagado lo reembolsa entero; parcial y reintento', async () => {
    const { generateToken } = await import('../src/middleware/auth')
    const admin = await db.queryOne<any>(`SELECT id, token_version FROM users WHERE role = 'PLATFORM_ADMIN' AND account_status = 'ACTIVE' LIMIT 1`)
    if (!admin) return // la base local no tiene admin: se salta esta parte
    const tokAdmin = generateToken({ userId: admin.id, email: 'a', role: 'PLATFORM_ADMIN', tokenVersion: admin.token_version })

    const parcial = await nuevoPedido(50)
    await post('/payments/checkout', tokCliente, { orderId: parcial, method: 'YAPE', yapeToken: 'yape-ok' })
    let r = await post(`/admin/orders/${parcial}/refunds`, tokAdmin, { kind: 'PARCIAL', amount: 8, motive: 'FALTANTE', fault: 'MERCHANT', reason: 'Faltó una gaseosa en el pedido' })
    assert.equal(r.status, 201)
    assert.equal((await r.json()).refund.status, 'DONE')
    r = await post(`/admin/orders/${parcial}/refunds`, tokAdmin, { kind: 'PARCIAL', amount: 100, motive: 'CALIDAD', fault: 'MERCHANT', reason: 'Monto mayor que lo cobrado' })
    assert.equal(r.status, 409)

    const total = await nuevoPedido(18)
    await post('/payments/checkout', tokCliente, { orderId: total, method: 'YAPE', yapeToken: 'yape-ok' })
    sim.tokenRevocado = true // falla el reembolso: queda FAILED
    r = await post(`/admin/orders/${total}/cancel`, tokAdmin, { reason: 'El local cerró por un corte de luz', fault: 'MERCHANT' })
    assert.equal(r.status, 200)
    const fallido = await db.queryOne<any>(`SELECT id, status FROM refunds WHERE order_id = $1 AND kind = 'TOTAL'`, [total])
    assert.equal(fallido.status, 'FAILED')
    sim.tokenRevocado = false
    r = await post(`/admin/refunds/${fallido.id}/retry`, tokAdmin, { reason: 'Reintento tras reconectar la cuenta' })
    assert.equal((await r.json()).refund.status, 'DONE')
    assert.equal((await estado(total)).cobro, 'REFUNDED')
  })

  test('ciclo 92: quien falló absorbe la tarifa de servicio al reembolsar', async () => {
    const { generateToken } = await import('../src/middleware/auth')
    const admin = await db.queryOne<any>(`SELECT id, token_version FROM users WHERE role = 'PLATFORM_ADMIN' AND account_status = 'ACTIVE' LIMIT 1`)
    if (!admin) return
    const tokAdmin = generateToken({ userId: admin.id, email: 'a', role: 'PLATFORM_ADMIN', tokenVersion: admin.token_version })

    // Comida S/20 + tarifa de servicio S/2 = S/22 cobrados.
    const conTarifa = async () => {
      const id = await nuevoPedido(20)
      await db.query(`UPDATE merchant_charges SET gateway_fee = 2, charged_amount = 22 WHERE order_id = $1`, [id])
      await post('/payments/checkout', tokCliente, { orderId: id, method: 'YAPE', yapeToken: 'yape-ok' })
      return id
    }

    // Culpa del cliente: se devuelve la comida; la tarifa ya se la quedó la pasarela.
    const cliente = await conTarifa()
    let r = await post(`/admin/orders/${cliente}/refunds`, tokAdmin, { kind: 'TOTAL', fault: 'CLIENT', reason: 'El cliente pidió por error y desistió' })
    assert.equal(r.status, 201)
    let fila = await db.queryOne<any>(`SELECT amount, borne_by, fault FROM refunds WHERE order_id = $1`, [cliente])
    assert.equal(Number(fila.amount), 20)
    assert.equal(fila.borne_by, 'CLIENT')
    assert.equal(sim.reembolsos.at(-1)?.amount, 20, 'va con monto explícito: sin él MP devolvería los S/22')

    // Culpa del comercio: se devuelve todo y la comisión perdida es suya.
    const comercio = await conTarifa()
    r = await post(`/admin/orders/${comercio}/refunds`, tokAdmin, { kind: 'TOTAL', fault: 'MERCHANT', reason: 'El local no tenía el producto' })
    assert.equal(r.status, 201)
    fila = await db.queryOne<any>(`SELECT amount, borne_by FROM refunds WHERE order_id = $1`, [comercio])
    assert.equal(Number(fila.amount), 22)
    assert.equal(fila.borne_by, 'MERCHANT')

    // Culpa del cliente, parcial: tampoco puede pasar de lo devolvible (S/20).
    const parcial = await conTarifa()
    r = await post(`/admin/orders/${parcial}/refunds`, tokAdmin, { kind: 'PARCIAL', amount: 21, motive: 'OTRO', fault: 'CLIENT', reason: 'Más que la comida sin la tarifa' })
    assert.equal(r.status, 409)
  })

  test('renovación automática y revocación verificada contra Mercado Pago', async () => {
    const { credencialesDeCobro, verificarCuentasPorAviso } = await import('../src/services/merchantPaymentAccounts')
    await db.query(`UPDATE merchant_payment_accounts SET expires_at = now() + interval '1 hour' WHERE merchant_id = $1`, [MERCHANT])
    assert.equal((await credencialesDeCobro(MERCHANT))?.accessToken, 'APP_USR-seller-2')

    assert.equal(await verificarCuentasPorAviso(['777']), 0) // token vivo: no se toca
    sim.tokenRevocado = true
    assert.equal(await verificarCuentasPorAviso(['un-id-que-no-coincide']), 1)
    sim.tokenRevocado = false
    const fila = await db.queryOne<any>(`SELECT status FROM merchant_payment_accounts WHERE merchant_id = $1`, [MERCHANT])
    assert.equal(fila.status, 'REVOKED')
  })

  // ── Cobro con el QR de Yape del comercio ──

  /** PNG de 1x1: lo mínimo que pasa la comprobación de firma. */
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  const subirCaptura = (orderId: string, t: string, buf = PNG, tipo = 'image/png') => {
    const fd = new FormData()
    fd.append('file', new Blob([buf], { type: tipo }), 'captura.png')
    return realFetch(`${base}/payments/${orderId}/manual-proof`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}` },
      body: fd,
    })
  }

  test('QR manual: sin QR no es pedible; subiendo el QR sí', async () => {
    const { comprobarDisponibilidad } = await import('../src/services/merchantAvailability')
    let r = await realFetch(`${base}/merchant/${MERCHANT}/payment-mode`, {
      method: 'PUT',
      headers: H(tokOwner),
      body: JSON.stringify({ mode: 'QR_MANUAL' }),
    })
    assert.equal(r.status, 200)
    assert.equal((await comprobarDisponibilidad(MERCHANT)).motivo, 'sin_cobro')

    const fd = new FormData()
    fd.append('file', new Blob([PNG], { type: 'image/png' }), 'qr.png')
    fd.append('holder', 'Pollería El Buen Sabor')
    fd.append('phone', '987654321')
    r = await realFetch(`${base}/merchant/${MERCHANT}/payment-qr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokOwner}` },
      body: fd,
    })
    assert.equal(r.status, 201)
    assert.match((await r.json()).qrUrl, /\/merchant-images\/merchant_/)
    assert.notEqual((await comprobarDisponibilidad(MERCHANT)).motivo, 'sin_cobro')
  })

  test('QR manual: el cliente ve el QR, no puede pagar con tarjeta y sube su captura', async () => {
    const id = await nuevoPedido(22, 0, 'QR_MANUAL')
    const cfg = await (await get(`/payments/config?orderId=${id}`, tokCliente)).json()
    assert.equal(cfg.provider, 'QR_MANUAL')
    assert.equal(cfg.amount, 22)
    assert.equal(cfg.phone, '987654321')
    assert.equal(cfg.code.length, 6)

    assert.equal((await post('/payments/checkout', tokCliente, { orderId: id, method: 'TARJETA' })).status, 409)
    assert.equal((await subirCaptura(id, tokCliente, Buffer.from('no soy una imagen'), 'image/png')).status, 400)

    const r = await subirCaptura(id, tokCliente)
    assert.equal(r.status, 201)
    assert.equal((await estado(id)).payment_status, 'awaiting_confirmation')
    // Con comprobante en revisión el cliente no cancela.
    const c = await realFetch(`${base}/orders/${id}/status`, { method: 'PUT', headers: H(tokCliente), body: JSON.stringify({ status: 'CANCELLED' }) })
    assert.equal(c.status, 409)
    // Y la flota sigue sin verlo.
    const { sqlVisibleParaFlota } = await import('../src/config/merchants')
    const v = await db.queryOne<{ ok: boolean }>(`SELECT ${sqlVisibleParaFlota('o')} AS ok FROM orders o WHERE id = $1`, [id])
    assert.equal(v!.ok, false)

    // El comercio lo ve, ve la captura y confirma.
    const lista = await (await get(`/merchant/${MERCHANT}/manual-payments`, tokOwner)).json()
    assert.ok(lista.payments.some((p: any) => p.orderId === id && p.amount === 22))
    const img = await get(`/merchant/${MERCHANT}/manual-payments/${id}/proof`, tokOwner)
    assert.equal(img.status, 200)
    assert.equal((await post(`/merchant/${MERCHANT}/manual-payments/${id}/confirm`, tokCliente)).status, 404)
    assert.equal((await post(`/merchant/${MERCHANT}/manual-payments/${id}/confirm`, tokOwner)).status, 200)
    const e = await estado(id)
    assert.equal(e.payment_status, 'paid')
    assert.equal(e.cobro, 'PAID')
  })

  test('QR manual: el comercio rechaza un pago que no le llegó', async () => {
    const id = await nuevoPedido(15, 0, 'QR_MANUAL')
    await subirCaptura(id, tokCliente)
    const r = await post(`/merchant/${MERCHANT}/manual-payments/${id}/reject`, tokOwner, { reason: 'No aparece en mi Yape' })
    assert.equal(r.status, 200)
    const e = await estado(id)
    assert.equal(e.status, 'CANCELLED')
    assert.equal(e.cancel_reason_code, 'PAGO_NO_RECIBIDO')
  })

  test('QR manual: sin confirmar en 20 min se cancela, y el barrido de SIN_PAGO no lo toca antes', async () => {
    const { barrerComerciosSinPagar, SIN_PAGO_TTL_MINUTES } = await import('../src/services/cobroComercio')
    const { barrerPagosSinConfirmar } = await import('../src/services/pagoManual')
    const id = await nuevoPedido(15, SIN_PAGO_TTL_MINUTES + 1, 'QR_MANUAL')
    await subirCaptura(id, tokCliente)
    await barrerComerciosSinPagar()
    assert.equal((await estado(id)).status, 'PENDING_ASSIGNMENT')

    await db.query(`UPDATE merchant_charges SET confirm_deadline_at = now() - interval '1 minute' WHERE order_id = $1`, [id])
    await barrerPagosSinConfirmar()
    assert.equal((await estado(id)).cancel_reason_code, 'PAGO_SIN_CONFIRMAR')
  })

  test('QR manual: cancelar un pedido pagado pide la devolución al comercio, que sube el comprobante', async () => {
    const { generateToken } = await import('../src/middleware/auth')
    const admin = await db.queryOne<any>(`SELECT id, token_version FROM users WHERE role = 'PLATFORM_ADMIN' AND account_status = 'ACTIVE' LIMIT 1`)
    if (!admin) return
    const tokAdmin = generateToken({ userId: admin.id, email: 'a', role: 'PLATFORM_ADMIN', tokenVersion: admin.token_version })

    const id = await nuevoPedido(19, 0, 'QR_MANUAL')
    await subirCaptura(id, tokCliente)
    await post(`/merchant/${MERCHANT}/manual-payments/${id}/confirm`, tokOwner)
    const r = await post(`/admin/orders/${id}/cancel`, tokAdmin, { reason: 'El local se quedó sin pollo', fault: 'MERCHANT' })
    assert.equal(r.status, 200)

    const pendientes = await (await get(`/merchant/${MERCHANT}/refunds/pending`, tokOwner)).json()
    const dev = pendientes.refunds.find((x: any) => x.orderId === id)
    assert.ok(dev && dev.amount === 19)

    const fd = new FormData()
    fd.append('file', new Blob([PNG], { type: 'image/png' }), 'devolucion.png')
    const up = await realFetch(`${base}/merchant/${MERCHANT}/refunds/${dev.id}/proof`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokOwner}` },
      body: fd,
    })
    assert.equal(up.status, 200)
    const fila = await db.queryOne<any>(`SELECT status, proof_file_name FROM refunds WHERE id = $1`, [dev.id])
    assert.equal(fila.status, 'DONE')
    assert.ok(fila.proof_file_name)
    assert.equal((await estado(id)).cobro, 'REFUNDED')
  })
})
