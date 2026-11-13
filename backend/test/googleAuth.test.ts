// ============================================================
// Continuar con Google (plan 90)
// ============================================================
// Google simulado: el verificador se reemplaza por un doble, así que estas
// pruebas nunca llaman a Google. Base local, como las demás.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'
process.env.GOOGLE_CLIENT_IDS = 'cliente-web-de-prueba.apps.googleusercontent.com'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('login con Google', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  const sufijo = randomBytes(4).toString('hex')
  const correo = (n: string) => `g-${n}-${sufijo}@prueba.local`
  const sub = (n: string) => `sub-${n}-${sufijo}`
  /** Lápidas que deja la prueba de borrado: ya no tienen nuestro correo. */
  const borradas: string[] = []

  /** El idToken simulado es `ok:<nombre>`; cualquier otra cosa es inválida. */
  const token = (n: string) => `ok:${n}:${'x'.repeat(20)}`

  // Las cuentas nuevas por Google ahora completan los mismos datos de
  // identidad que el registro con correo. Los tokens repetidos conservan el
  // mismo DNI, igual que una persona conserva su perfil.
  const perfiles = new Map<string, { dni: string; birthDate: string; phone: string }>()
  let siguienteDni = 70_000_000
  const perfil = (idToken: string) => {
    let valor = perfiles.get(idToken)
    if (!valor) {
      valor = { dni: String(siguienteDni++), birthDate: '1990-01-01', phone: '999111222' }
      perfiles.set(idToken, valor)
    }
    return valor
  }

  const google = (idToken: string, extra: Record<string, unknown> = {}) =>
    fetch(`${base}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, profile: perfil(idToken), ...extra }),
    })

  const login = (email: string, password: string) =>
    fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })

  /** Una cuenta con contraseña `password123`, directo en la base. */
  async function cuenta(n: string, campos: Record<string, unknown> = {}) {
    const hash = await db.queryOne<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE email = 'cliente@mandaditos.pe'`,
    )
    const cols = ['email', 'password_hash', 'first_name', 'last_name', 'role', ...Object.keys(campos)]
    const vals = [correo(n), hash!.password_hash, 'Prueba', n, 'CLIENT', ...Object.values(campos)]
    if (campos.role) {
      cols.splice(4, 1)
      vals.splice(4, 1)
    }
    const fila = await db.queryOne<{ id: string }>(
      `INSERT INTO users (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      vals,
    )
    return fila!.id
  }

  before(async () => {
    db = await import('../src/db')
    const { usarVerificadorGoogle, TokenGoogleInvalido } = await import('../src/services/googleTokens')
    usarVerificadorGoogle(async (idToken) => {
      const m = /^ok:([^:]+):/.exec(idToken)
      if (!m) throw new TokenGoogleInvalido('token de prueba inválido')
      return { sub: sub(m[1]), email: correo(m[1]), firstName: 'Gabi', lastName: 'Google' }
    })

    const express = (await import('express')).default
    const auth = (await import('../src/routes/auth')).default
    const app = express()
    app.set('trust proxy', false)
    app.use(express.json())
    app.use(auth)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    const ids = (await db.query<{ id: string }>(
      `SELECT id FROM users WHERE email LIKE $1 OR google_sub LIKE $2 OR id = ANY($3)`,
      [`%-${sufijo}@prueba.local`, `%-${sufijo}`, borradas],
    )).map((u) => u.id)
    const comercios = await db.query<{ id: string; group_id: string }>(
      `SELECT id, group_id FROM merchants WHERE name LIKE $1`, [`%${sufijo}`],
    )
    await db.query(`DELETE FROM merchants WHERE id = ANY($1)`, [comercios.map((m) => m.id)])
    await db.query(`DELETE FROM merchant_groups WHERE id = ANY($1)`, [comercios.map((m) => m.group_id)])
    await db.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [ids])
    await db.pool?.end()
  })

  test('cuenta nueva: crea un cliente verificado, sin contraseña y con los términos que mandó', async () => {
    const r = await google(token('nueva'), { termsVersion: '2026-09-25' })
    assert.equal(r.status, 200, await r.clone().text())
    const s = await r.json()
    assert.equal(s.isNewUser, true)
    assert.equal(s.user.role, 'CLIENT')
    assert.equal(s.user.termsVersion, '2026-09-25')
    assert.ok(s.token && s.refreshToken)

    const u = await db.queryOne<{ password_hash: string | null; google_sub: string; email_verified_at: string | null; first_name: string; dni: string; birth_date: string; phone: string }>(
      'SELECT password_hash, google_sub, email_verified_at, first_name, dni, birth_date::text, phone FROM users WHERE id = $1', [s.user.id],
    )
    assert.equal(u!.password_hash, null)
    assert.equal(u!.google_sub, sub('nueva'))
    assert.ok(u!.email_verified_at)
    assert.equal(u!.first_name, 'Gabi')
    assert.equal(u!.dni, perfil(token('nueva')).dni)
    assert.equal(u!.birth_date, '1990-01-01')
    assert.equal(u!.phone, '999111222')

    // Otra vez la misma cuenta de Google: la misma fila, no una nueva.
    const r2 = await google(token('nueva'))
    const s2 = await r2.json()
    assert.equal(s2.user.id, s.user.id)
    assert.equal(s2.isNewUser, false)
  })

  test('sin términos se crea igual: la compuerta de la app los pide después', async () => {
    const s = await (await google(token('sin-terminos'))).json()
    assert.equal(s.user.termsVersion, null)
  })

  test('una cuenta solo-Google no entra por contraseña', async () => {
    await google(token('solo-google'))
    const r = await login(correo('solo-google'), 'password123')
    assert.equal(r.status, 401)
  })

  test('enlaza un cliente que ya verificó su correo y conserva su contraseña', async () => {
    const id = await cuenta('verificado', { email_verified_at: new Date() })
    const r = await google(token('verificado'))
    assert.equal(r.status, 200, await r.clone().text())
    const s = await r.json()
    assert.equal(s.user.id, id)
    assert.equal(s.isNewUser, false)
    assert.equal((await login(correo('verificado'), 'password123')).status, 200)
  })

  test('no enlaza una cuenta que nunca verificó su correo', async () => {
    const id = await cuenta('sin-verificar', { email_verification_required: true })
    const r = await google(token('sin-verificar'))
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'usa_password')
    const u = await db.queryOne<{ google_sub: string | null }>('SELECT google_sub FROM users WHERE id = $1', [id])
    assert.equal(u!.google_sub, null)
  })

  test('no enlaza repartidores, comercios ni administradores', async () => {
    await cuenta('repartidor', { role: 'DRIVER', is_driver: true, email_verified_at: new Date() })
    await cuenta('admin', { role: 'PLATFORM_ADMIN', email_verified_at: new Date() })
    const dueno = await cuenta('comercio', { email_verified_at: new Date() })
    const m = await db.queryOne<{ id: string }>(
      `INSERT INTO merchants (name, address, lat, lng) VALUES ($1, 'Av. Grau 1, Paita', -5.0892, -81.1144) RETURNING id`,
      [`Local ${sufijo}`],
    )
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [m!.id, dueno])

    for (const n of ['repartidor', 'admin', 'comercio']) {
      const r = await google(token(n))
      assert.equal(r.status, 409, n)
      assert.equal((await r.json()).code, 'usa_password', n)
    }
  })

  const vincular = (idToken: string, password: string) =>
    fetch(`${base}/auth/google/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, password }),
    })

  test('una cuenta que no se enlaza sola se vincula con su contraseña, y queda verificada', async () => {
    const id = await cuenta('vincular', { email_verification_required: true })
    const r = await google(token('vincular'))
    assert.equal(r.status, 409)
    const aviso = await r.json()
    assert.equal(aviso.vinculable, true)
    assert.equal(aviso.email, correo('vincular'))

    assert.equal((await vincular(token('vincular'), 'otra-cosa')).status, 401)

    const ok = await vincular(token('vincular'), 'password123')
    assert.equal(ok.status, 200, await ok.clone().text())
    assert.equal((await ok.json()).user.id, id)
    const u = await db.queryOne<{ google_sub: string; email_verified_at: string | null }>(
      'SELECT google_sub, email_verified_at FROM users WHERE id = $1', [id],
    )
    assert.equal(u!.google_sub, sub('vincular'))
    assert.ok(u!.email_verified_at)

    // Desde ahora Google entra directo, a la misma cuenta.
    const otra = await (await google(token('vincular'))).json()
    assert.equal(otra.user.id, id)
  })

  test('un repartidor puede vincular Google con su contraseña; un admin no', async () => {
    const d = await cuenta('vincula-rep', { role: 'DRIVER', is_driver: true })
    const r = await vincular(token('vincula-rep'), 'password123')
    assert.equal(r.status, 200, await r.clone().text())
    assert.equal((await r.json()).user.id, d)

    await cuenta('vincula-admin', { role: 'PLATFORM_ADMIN' })
    const a = await google(token('vincula-admin'))
    assert.equal(a.status, 409)
    assert.notEqual((await a.json()).vinculable, true)
    assert.equal((await vincular(token('vincula-admin'), 'password123')).status, 409)
  })

  test('token inválido: 401 sin detalle', async () => {
    const r = await google('esto-no-es-un-token-valido-de-google')
    assert.equal(r.status, 401)
    assert.equal((await r.json()).code, 'invalid_google_token')
  })

  test('cuenta suspendida: el mismo 403 que el login', async () => {
    const s = await (await google(token('suspendida'))).json()
    await db.query(
      `UPDATE users SET account_status = 'SUSPENDED', suspended_at = now(), suspended_reason = 'prueba' WHERE id = $1`,
      [s.user.id],
    )
    const r = await google(token('suspendida'))
    assert.equal(r.status, 403)
    assert.equal((await r.json()).code, 'account_suspended')
  })

  test('después de borrar la cuenta, Google empieza una nueva', async () => {
    const s = await (await google(token('borrada'))).json()
    // El borrado real del ciclo 66: tiene que soltar el `google_sub`.
    const { borrarCuenta } = await import('../src/services/accountDeletion')
    borradas.push(s.user.id)
    assert.equal(await borrarCuenta(s.user.id), true)
    const lapida = await db.queryOne<{ google_sub: string | null }>('SELECT google_sub FROM users WHERE id = $1', [s.user.id])
    assert.equal(lapida!.google_sub, null)

    const r = await google(token('borrada'))
    assert.equal(r.status, 200, await r.clone().text())
    const s2 = await r.json()
    assert.notEqual(s2.user.id, s.user.id)
    assert.equal(s2.isNewUser, true)
  })

  test('sin GOOGLE_CLIENT_IDS responde 503', async () => {
    const antes = process.env.GOOGLE_CLIENT_IDS
    process.env.GOOGLE_CLIENT_IDS = ''
    try {
      const r = await google(token('cualquiera'))
      assert.equal(r.status, 503)
      assert.equal((await r.json()).code, 'google_no_configurado')
    } finally {
      process.env.GOOGLE_CLIENT_IDS = antes
    }
  })
})
