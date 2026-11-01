// ============================================================
// Un repartidor puede pasar a modo cliente, y volver (ciclo 89)
// ============================================================
// `is_driver` es lo que la persona ES; `role`, el modo en que usa la app. Ver
// plan/89-cambio-de-rol.md.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('cambio de rol', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let generateToken: typeof import('../src/middleware/auth').generateToken
  let adminTok = ''
  const sufijo = randomBytes(4).toString('hex')
  const correo = (n: string) => `rol-${n}-${sufijo}@prueba.local`
  const motivo = 'Prueba automática del cambio de rol'

  const llamar = (metodo: string, p: string, t: string, b?: unknown) =>
    fetch(`${base}${p}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: b === undefined ? undefined : JSON.stringify(b),
    })

  /** Crea una cuenta directo en la base y devuelve su id y un token vigente. */
  async function cuenta(n: string, role: 'CLIENT' | 'DRIVER', extra = '') {
    const fila = await db.queryOne<{ id: string; token_version: number }>(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, role${extra ? ', ' + extra.split('=')[0] : ''})
       VALUES ($1, 'x', 'Prueba', $2, '999000555', $3${extra ? ', ' + extra.split('=')[1] : ''})
       RETURNING id, token_version`,
      [correo(n), n, role],
    )
    return { id: fila!.id, token: tokenDe(fila!.id, correo(n), role, fila!.token_version) }
  }

  const tokenDe = (id: string, email: string, role: 'CLIENT' | 'DRIVER', v: number) =>
    generateToken({ userId: id, email, role, tokenVersion: v })

  async function pedido(clienteId: string, status = 'PENDING_ASSIGNMENT') {
    const fila = await db.queryOne<{ id: string }>(
      `INSERT INTO orders (client_id, item_description, pickup_address, delivery_address, status)
       VALUES ($1, 'Un encargo de prueba', 'Recojo', 'Entrega', $2) RETURNING id`,
      [clienteId, status],
    )
    return fila!.id
  }

  const cambiar = (t: string) => llamar('POST', '/auth/switch-role', t)

  before(async () => {
    db = await import('../src/db')
    generateToken = (await import('../src/middleware/auth')).generateToken
    const express = (await import('express')).default
    const auth = (await import('../src/routes/auth')).default
    const adminActions = (await import('../src/routes/adminActions')).default
    const adminMerchants = (await import('../src/routes/adminMerchants')).default

    const admin = await db.queryOne<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM users WHERE email = 'admin@mandaditos.pe'`,
    )
    assert.ok(admin, 'falta el admin sembrado en 00_oltp_base.sql')
    adminTok = generateToken({
      userId: admin.id,
      email: 'admin@mandaditos.pe',
      role: 'PLATFORM_ADMIN',
      tokenVersion: admin.token_version,
    })

    const app = express()
    app.use(express.json())
    app.use(auth)
    app.use(adminActions)
    app.use('/admin', adminMerchants)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    const ids = (await db.query<{ id: string }>(`SELECT id FROM users WHERE email LIKE $1`, [`%-${sufijo}@prueba.local`]))
      .map((u) => u.id)
    // Los comercios de prueba: el trigger les creó grupo y carta, que caen en cascada.
    const comercios = await db.query<{ id: string; group_id: string }>(
      `SELECT id, group_id FROM merchants WHERE name LIKE $1`, [`%${sufijo}`],
    )
    await db.query(`DELETE FROM admin_audit WHERE target_id = ANY($1)`, [comercios.map((m) => m.id)])
    await db.query(`DELETE FROM merchants WHERE id = ANY($1)`, [comercios.map((m) => m.id)])
    await db.query(`DELETE FROM merchant_groups WHERE id = ANY($1)`, [comercios.map((m) => m.group_id)])
    const pedidos = (await db.query<{ id: string }>(`SELECT id FROM orders WHERE client_id = ANY($1)`, [ids])).map((o) => o.id)
    await db.query(`DELETE FROM order_bids WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM deliveries WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM orders WHERE id = ANY($1)`, [pedidos])
    await db.query(`DELETE FROM driver_gps_track WHERE driver_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM admin_audit WHERE target_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [ids])
    await db.pool?.end()
  })

  test('un cliente que no es repartidor no puede cambiar de modo', async () => {
    const c = await cuenta('cliente', 'CLIENT')
    const r = await cambiar(c.token)
    assert.equal(r.status, 403)
    assert.equal((await r.json()).code, 'not_driver')
  })

  test('el repartidor pasa a cliente y vuelve; el token del modo anterior muere', async () => {
    const d = await cuenta('ida-vuelta', 'DRIVER')
    await db.query(
      `INSERT INTO driver_gps_track (driver_id, is_online, last_lat, last_lng) VALUES ($1, true, -5.08, -81.11)`,
      [d.id],
    )

    const r = await cambiar(d.token)
    assert.equal(r.status, 200, await r.clone().text())
    const sesion = await r.json()
    assert.equal(sesion.user.role, 'CLIENT')
    assert.equal(sesion.user.isDriver, true)
    assert.ok(sesion.token && sesion.refreshToken)

    // El token de repartidor ya no vale para nada.
    assert.equal((await llamar('GET', '/auth/me', d.token)).status, 401)
    // El nuevo sí, y dice cliente.
    const me = await (await llamar('GET', '/auth/me', sesion.token)).json()
    assert.equal(me.role, 'CLIENT')
    assert.equal(me.isDriver, true)

    // En modo cliente no reparte: quedó fuera de línea.
    const gps = await db.queryOne<{ is_online: boolean }>('SELECT is_online FROM driver_gps_track WHERE driver_id = $1', [d.id])
    assert.equal(gps!.is_online, false)

    const vuelta = await cambiar(sesion.token)
    assert.equal(vuelta.status, 200)
    assert.equal((await vuelta.json()).user.role, 'DRIVER')
  })

  test('no deja pasar a cliente con una oferta viva, una entrega o una custodia', async () => {
    const cliente = await cuenta('dueno', 'CLIENT')

    const conOferta = await cuenta('oferta', 'DRIVER')
    const p1 = await pedido(cliente.id)
    await db.query(
      `INSERT INTO order_bids (order_id, driver_id, amount, published_fee, expires_at)
       VALUES ($1, $2, 6, 5, now() + interval '2 minutes')`,
      [p1, conOferta.id],
    )
    let r = await cambiar(conOferta.token)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'oferta_viva')

    const conEntrega = await cuenta('entrega', 'DRIVER')
    const p2 = await pedido(cliente.id, 'IN_TRANSIT')
    await db.query(`INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2)`, [p2, conEntrega.id])
    r = await cambiar(conEntrega.token)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'entrega_en_curso')

    // Lo ya entregado no cuenta: su parte terminó.
    const entrego = await cuenta('entregado', 'DRIVER')
    const p3 = await pedido(cliente.id, 'DELIVERED')
    await db.query(`INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2)`, [p3, entrego.id])
    assert.equal((await cambiar(entrego.token)).status, 200)

    const conCustodia = await cuenta('custodia', 'DRIVER')
    const p4 = await pedido(cliente.id, 'PENDING_ASSIGNMENT')
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, released_at, release_reason, custody_state)
       VALUES ($1, $2, now(), 'PERCANCE', 'PENDING_HANDOFF')`,
      [p4, conCustodia.id],
    )
    r = await cambiar(conCustodia.token)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'custodia_pendiente')
  })

  test('no deja volver a repartidor con un pedido propio abierto', async () => {
    const d = await cuenta('pide', 'DRIVER')
    const sesion = await (await cambiar(d.token)).json()
    await pedido(d.id, 'ASSIGNED')
    const r = await cambiar(sesion.token)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'pedido_abierto')
  })

  test('la base no deja poner modo repartidor a quien no está habilitado', async () => {
    const c = await cuenta('atajo', 'CLIENT')
    await assert.rejects(
      db.query(`UPDATE users SET role = 'DRIVER' WHERE id = $1`, [c.id]),
      /users_modo_repartidor_habilitado/,
    )
  })

  test('el alta con el correo de un cliente ofrece habilitarlo, y habilitarlo conserva su cuenta', async () => {
    const c = await cuenta('convertir', 'CLIENT')
    await db.query(`UPDATE users SET password_hash = 'su-hash-de-siempre' WHERE id = $1`, [c.id])

    const alta = await llamar('POST', '/admin/drivers', adminTok, {
      firstName: 'Prueba',
      lastName: 'Convertir',
      email: correo('convertir').toUpperCase(),
      phone: '999000555',
      vehiclePlate: 'ABC-123',
      reason: motivo,
    })
    assert.equal(alta.status, 409)
    const cuerpo = await alta.json()
    assert.equal(cuerpo.code, 'cuenta_cliente')
    assert.equal(cuerpo.userId, c.id)

    const r = await llamar('POST', `/admin/users/${c.id}/enable-driver`, adminTok, {
      reason: motivo,
      vehiclePlate: 'ABC-123',
    })
    assert.equal(r.status, 200, await r.clone().text())

    const u = await db.queryOne<{ is_driver: boolean; role: string; vehicle_plate: string; password_hash: string }>(
      'SELECT is_driver, role, vehicle_plate, password_hash FROM users WHERE id = $1',
      [c.id],
    )
    assert.deepEqual(
      { ...u },
      { is_driver: true, role: 'CLIENT', vehicle_plate: 'ABC-123', password_hash: 'su-hash-de-siempre' },
    )
    const audit = await db.queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_audit WHERE target_id = $1 AND action = 'DRIVER_ENABLED'`,
      [c.id],
    )
    assert.equal(audit!.n, 1)

    // Habilitarlo dos veces no hace nada nuevo.
    const otra = await llamar('POST', `/admin/users/${c.id}/enable-driver`, adminTok, { reason: motivo })
    assert.equal(otra.status, 409)
    assert.equal((await otra.json()).code, 'already_driver')

    // Y ya puede pasar a modo repartidor con su sesión de cliente.
    const cambio = await cambiar(c.token)
    assert.equal(cambio.status, 200, await cambio.clone().text())
    assert.equal((await cambio.json()).user.role, 'DRIVER')
  })

  test('el alta con el correo de un repartidor sigue siendo email_taken', async () => {
    await cuenta('ya-reparte', 'DRIVER')
    const r = await llamar('POST', '/admin/drivers', adminTok, {
      firstName: 'Prueba',
      lastName: 'Repetido',
      email: correo('ya-reparte'),
      phone: '999000555',
      reason: motivo,
    })
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'email_taken')
  })

  test('el filtro de repartidores del panel incluye al que está en modo cliente', async () => {
    const d = await cuenta('filtro', 'DRIVER')
    await cambiar(d.token)
    const repartidores = (await (await llamar('GET', '/admin/users?role=DRIVER', adminTok)).json()) as { id: string }[]
    const clientes = (await (await llamar('GET', '/admin/users?role=CLIENT', adminTok)).json()) as { id: string }[]
    assert.ok(repartidores.some((u) => u.id === d.id))
    assert.ok(!clientes.some((u) => u.id === d.id))
  })

  test('los términos aceptados en modo repartidor incluyen la adenda; en modo cliente, no', async () => {
    const c = await cuenta('terminos', 'CLIENT', 'is_driver=true')
    await llamar('POST', '/auth/accept-terms', c.token, { termsVersion: '2026-09-25' })
    let u = await db.queryOne<{ terms_version: string; driver_terms_version: string | null }>(
      'SELECT terms_version, driver_terms_version FROM users WHERE id = $1',
      [c.id],
    )
    assert.equal(u!.terms_version, '2026-09-25')
    assert.equal(u!.driver_terms_version, null)

    const sesion = await (await cambiar(c.token)).json()
    assert.equal(sesion.user.driverTermsVersion, null)
    const r = await llamar('POST', '/auth/accept-terms', sesion.token, { termsVersion: '2026-09-25' })
    assert.equal((await r.json()).driverTermsVersion, '2026-09-25')
    u = await db.queryOne('SELECT terms_version, driver_terms_version FROM users WHERE id = $1', [c.id])
    assert.equal(u!.driver_terms_version, '2026-09-25')
  })

  // ── Modo comercio (2026-11-01) ──

  /** Un comercio con `userId` como dueño, insertado directo en la base. */
  async function comercioDe(userId: string, n: string) {
    const m = await db.queryOne<{ id: string }>(
      `INSERT INTO merchants (name, address, lat, lng) VALUES ($1, 'Av. Grau 1, Paita', -5.0892, -81.1144) RETURNING id`,
      [`Local ${n} ${sufijo}`],
    )
    await db.query(
      `INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`,
      [m!.id, userId],
    )
    return m!.id
  }

  const cambiarA = (t: string, to: string) => llamar('POST', '/auth/switch-role', t, { to })

  test('un cliente con comercio pasa a modo comercio y vuelve sin matar sus otras sesiones', async () => {
    const c = await cuenta('dueno-local', 'CLIENT')
    await comercioDe(c.id, 'ida')

    const me = await (await llamar('GET', '/auth/me', c.token)).json()
    assert.equal(me.isMerchant, true)

    const r = await cambiarA(c.token, 'MERCHANT')
    assert.equal(r.status, 200, await r.clone().text())
    const sesion = await r.json()
    assert.equal(sesion.user.role, 'MERCHANT')
    assert.equal(sesion.user.isMerchant, true)

    // El token anterior —el del panel web del mismo dueño— sigue valiendo.
    assert.equal((await llamar('GET', '/auth/me', c.token)).status, 200)

    const vuelta = await cambiarA(sesion.token, 'CLIENT')
    assert.equal(vuelta.status, 200)
    assert.equal((await vuelta.json()).user.role, 'CLIENT')
    assert.equal((await llamar('GET', '/auth/me', sesion.token)).status, 200)
  })

  test('sin comercio no hay modo comercio, y con un pedido abierto no se sale de cliente', async () => {
    const sin = await cuenta('sin-local', 'CLIENT')
    const r = await cambiarA(sin.token, 'MERCHANT')
    assert.equal(r.status, 403)
    assert.equal((await r.json()).code, 'not_merchant')

    const con = await cuenta('local-pedido', 'CLIENT')
    await comercioDe(con.id, 'pedido')
    await pedido(con.id)
    const r2 = await cambiarA(con.token, 'MERCHANT')
    assert.equal(r2.status, 409)
    assert.equal((await r2.json()).code, 'pedido_abierto')
  })

  test('entrar o salir de modo repartidor sigue matando las sesiones anteriores', async () => {
    const d = await cuenta('repartidor-local', 'DRIVER')
    await comercioDe(d.id, 'repartidor')
    const r = await cambiarA(d.token, 'MERCHANT')
    assert.equal(r.status, 200, await r.clone().text())
    assert.equal((await llamar('GET', '/auth/me', d.token)).status, 401)
  })

  test('el alta de comercio con el correo de un cliente pregunta, y vincular conserva su cuenta', async () => {
    const c = await cuenta('alta-local', 'CLIENT')
    const datos = {
      merchantName: `Alta ${sufijo}`,
      kind: 'BODEGA',
      address: 'Av. Grau 2, Paita',
      lat: -5.0892,
      lng: -81.1144,
      email: correo('alta-local'),
      firstName: 'Otro',
      lastName: 'Nombre',
      reason: motivo,
    }
    const r = await llamar('POST', '/admin/merchants/create-with-user', adminTok, datos)
    assert.equal(r.status, 409)
    const pregunta = await r.json()
    assert.equal(pregunta.code, 'cuenta_existente')
    assert.equal(pregunta.userId, c.id)

    const r2 = await llamar('POST', '/admin/merchants/create-with-user', adminTok, { ...datos, linkExistingUser: true })
    assert.equal(r2.status, 201, await r2.clone().text())
    const creado = await r2.json()
    assert.equal(creado.userId, c.id)
    assert.equal(creado.invitation, null)
    assert.equal(creado.linkedExistingUser, true)

    const u = await db.queryOne<{ role: string; first_name: string }>('SELECT role, first_name FROM users WHERE id = $1', [c.id])
    assert.equal(u!.role, 'CLIENT')
    assert.equal(u!.first_name, 'Prueba', 'vincular no pisa los datos de la cuenta')
    const dueno = await db.queryOne('SELECT 1 FROM merchant_users WHERE merchant_id = $1 AND user_id = $2 AND merchant_role = $3', [creado.merchantId, c.id, 'OWNER'])
    assert.ok(dueno)
  })

  test('vincular un comercio a una cuenta solo-Google manda el enlace al dueño, no al admin', async () => {
    const fila = await db.queryOne<{ id: string }>(
      `INSERT INTO users (email, password_hash, google_sub, first_name, last_name, role, email_verified_at)
       VALUES ($1, NULL, $2, 'Solo', 'Google', 'CLIENT', now()) RETURNING id`,
      [correo('solo-google'), `sub-${sufijo}`],
    )
    const datos = {
      merchantName: `Google ${sufijo}`,
      kind: 'BODEGA',
      address: 'Av. Grau 3, Paita',
      lat: -5.0892,
      lng: -81.1144,
      email: correo('solo-google'),
      firstName: 'Solo',
      lastName: 'Google',
      reason: motivo,
    }
    const pregunta = await (await llamar('POST', '/admin/merchants/create-with-user', adminTok, datos)).json()
    assert.equal(pregunta.sinContrasena, true)

    const r = await llamar('POST', '/admin/merchants/create-with-user', adminTok, { ...datos, linkExistingUser: true })
    assert.equal(r.status, 201, await r.clone().text())
    const creado = await r.json()
    assert.equal(creado.invitation, null, 'el admin no recibe el enlace de una cuenta ajena')
    assert.equal(typeof creado.panelPasswordEmailSent, 'boolean')
    const enlace = await db.queryOne('SELECT 1 FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [fila!.id])
    assert.ok(enlace, 'queda un enlace para que el dueño cree su contraseña')
    await db.query('DELETE FROM password_resets WHERE user_id = $1', [fila!.id])
  })
})
