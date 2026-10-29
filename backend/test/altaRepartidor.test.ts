// ============================================================
// Alta de repartidores desde el panel (ciclo 85)
// ============================================================
// El registro público queda para clientes. El admin da de alta al repartidor y
// este crea su contraseña con un enlace que el admin nunca puede usar para
// entrar por él.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('alta de repartidores', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let adminTok = ''
  let driverTok = ''
  const sufijo = randomBytes(4).toString('hex')
  const correo = (n: string) => `alta-${n}-${sufijo}@prueba.local`
  const motivo = 'Alta del piloto en Paita, prueba automática'

  const post = (p: string, b: unknown, t = adminTok) =>
    fetch(`${base}${p}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify(b),
    })

  /** Lo que hace la app al guardar la contraseña con el token del enlace. */
  const crearContraseña = (token: string, newPassword: string) =>
    post('/auth/reset-password', { token, newPassword }, '')

  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'

  const tokenDe = (link: string) => new URL(link).searchParams.get('token')!

  async function alta(n: string) {
    const r = await post('/admin/drivers', {
      firstName: 'Lucía',
      lastName: 'Prueba',
      email: correo(n),
      phone: '999000777',
      vehiclePlate: 'M1-234',
      reason: motivo,
    })
    assert.equal(r.status, 201, await r.clone().text())
    return (await r.json()) as {
      userId: string
      accountStatus: string
      invitation: { link: string; expiresAt: string; emailSent: boolean }
    }
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const express = (await import('express')).default
    const auth = (await import('../src/routes/auth')).default
    const adminActions = (await import('../src/routes/adminActions')).default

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
    const driver = await db.queryOne<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM users WHERE email = 'driver@mandaditos.pe'`,
    )
    driverTok = generateToken({
      userId: driver!.id,
      email: 'driver@mandaditos.pe',
      role: 'DRIVER',
      tokenVersion: driver!.token_version,
    })

    const app = express()
    app.use(express.json())
    app.use(auth)
    app.use(adminActions)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    const ids = (await db.query<{ id: string }>(`SELECT id FROM users WHERE email LIKE $1`, [`%-${sufijo}@prueba.local`]))
      .map((u) => u.id)
    await db.query(`DELETE FROM admin_audit WHERE target_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM email_verifications WHERE user_id = ANY($1)`, [ids])
    await db.query(`DELETE FROM users WHERE id = ANY($1)`, [ids])
    await db.pool?.end()
  })

  test('el registro público no crea repartidores', async () => {
    const r = await post(
      '/auth/register',
      {
        email: correo('registro'),
        password: 'una-clave-larga-9',
        firstName: 'Quiere',
        lastName: 'Repartir',
        phone: '999000111',
        role: 'DRIVER',
        termsVersion: '2026-09-25',
      },
      '',
    )
    assert.equal(r.status, 400)
    assert.match(((await r.json()) as { error: string }).error, /las crea Mandaditos/)
    const fila = await db.queryOne(`SELECT 1 FROM users WHERE email = $1`, [correo('registro')])
    assert.equal(fila, null)
  })

  test('el alta crea la cuenta sin contraseña conocida, auditada y con enlace', async () => {
    const r = await alta('nueva')
    assert.equal(r.accountStatus, 'ACTIVE') // DRIVER_REQUIRES_REVIEW apagada en pruebas
    assert.match(r.invitation.link, /\/activar-cuenta\?token=[0-9a-f]{64}$/)
    const horas = (new Date(r.invitation.expiresAt).getTime() - Date.now()) / 3_600_000
    assert.ok(horas > 71 && horas <= 72, `vence en ${horas} h`)

    const u = await db.queryOne<{
      role: string
      vehicle_plate: string
      terms_version: string | null
      invited_at: Date | null
      activated_at: Date | null
      email_verification_required: boolean
    }>(
      `SELECT role, vehicle_plate, terms_version, invited_at, activated_at, email_verification_required
         FROM users WHERE id = $1`,
      [r.userId],
    )
    assert.equal(u?.role, 'DRIVER')
    assert.equal(u?.vehicle_plate, 'M1-234')
    assert.equal(u?.terms_version, null, 'acepta los términos en la compuerta, al entrar')
    assert.ok(u?.invited_at)
    assert.equal(u?.activated_at, null)
    assert.equal(u?.email_verification_required, false)

    const audit = await db.queryOne<{ action: string; snapshot: Record<string, unknown> }>(
      `SELECT action, snapshot FROM admin_audit WHERE target_id = $1`,
      [r.userId],
    )
    assert.equal(audit?.action, 'DRIVER_CREATED')
    assert.equal(JSON.stringify(audit?.snapshot).includes(tokenDe(r.invitation.link)), false, 'el token no se audita')

    // Nadie conoce la contraseña: no entra hasta usar el enlace.
    const login = await post('/auth/login', { email: correo('nueva'), password: 'password123' }, '')
    assert.equal(login.status, 401)
  })

  test('correo repetido → 409 email_taken, venga de donde venga la cuenta', async () => {
    await alta('repetido')
    const r = await post('/admin/drivers', {
      firstName: 'Otra',
      lastName: 'Persona',
      email: correo('repetido').toUpperCase(),
      phone: '999000778',
      reason: motivo,
    })
    assert.equal(r.status, 409)
    assert.equal(((await r.json()) as { code: string }).code, 'email_taken')

    const cliente = await post('/admin/drivers', {
      firstName: 'Ana',
      lastName: 'García',
      email: 'cliente@mandaditos.pe',
      phone: '999000779',
      reason: motivo,
    })
    assert.equal(cliente.status, 409)
  })

  test('solo un admin da de alta', async () => {
    const r = await post(
      '/admin/drivers',
      { firstName: 'X', lastName: 'Y', email: correo('noadmin'), phone: '999000780', reason: motivo },
      driverTok,
    )
    assert.equal(r.status, 403)
  })

  test('el enlace abre la app sin gastarse; la contraseña se crea en la app', async () => {
    const r = await alta('activa')
    const token = tokenDe(r.invitation.link)

    // Dos GET —la vista previa de WhatsApp y la persona— y el enlace sigue vivo.
    for (let i = 0; i < 2; i++) {
      const pagina = await fetch(`${base}/activar-cuenta?token=${token}`, { headers: { 'User-Agent': ANDROID } })
      assert.equal(pagina.status, 200)
      assert.equal(pagina.headers.get('cache-control'), 'no-store')
      const html = await pagina.text()
      assert.match(html, /Confirma tu cuenta/)
      assert.match(html, /Lucía/)
      assert.doesNotMatch(html, /type="password"/, 'la contraseña no se escribe en la web')
      // En Android: intent que abre la app en la pantalla de bienvenida, y si
      // no está, vuelve a esta página con sinapp=1.
      assert.match(html, new RegExp(`intent://reset\\?token=${token}&amp;bienvenida=1#Intent;scheme=mandaditos;package=pe\\.mandaditos\\.app`))
      assert.match(html, /S\.browser_fallback_url=.*sinapp%3D1/)
      assert.match(html, /http-equiv="refresh"/)
    }

    // Fuera de Android: el esquema de la app, sin intentar abrirla sola.
    const escritorio = await (await fetch(`${base}/activar-cuenta?token=${token}`)).text()
    assert.match(escritorio, new RegExp(`mandaditos://reset\\?token=${token}&amp;bienvenida=1`))
    assert.doesNotMatch(escritorio, /http-equiv="refresh"/)

    // De vuelta sin la app: no se reintenta (sería un bucle) y se ofrece descargarla.
    const sinApp = await (
      await fetch(`${base}/activar-cuenta?token=${token}&sinapp=1`, { headers: { 'User-Agent': ANDROID } })
    ).text()
    assert.doesNotMatch(sinApp, /http-equiv="refresh"/)
    assert.match(sinApp, /No encontramos la app/)
    assert.match(sinApp, /play\.google\.com\/store\/apps\/details\?id=pe\.mandaditos\.app/)

    const facil = await crearContraseña(token, '12345678')
    assert.equal(facil.status, 400)

    const ok = await crearContraseña(token, 'una-clave-larga-9')
    assert.equal(ok.status, 200)

    const u = await db.queryOne<{ activated_at: Date | null }>(`SELECT activated_at FROM users WHERE id = $1`, [r.userId])
    assert.ok(u?.activated_at, 'queda activada')

    const login = await post('/auth/login', { email: correo('activa'), password: 'una-clave-larga-9' }, '')
    assert.equal(login.status, 200)

    // Un enlace sirve una vez.
    const otra = await fetch(`${base}/activar-cuenta?token=${token}`)
    assert.equal(otra.status, 410)
    assert.doesNotMatch(await otra.text(), /Lucía/, 'un enlace vencido no muestra datos de la cuenta')

    // Y ya activa, el panel no puede pedir otro enlace.
    const renovar = await post(`/admin/drivers/${r.userId}/invitation`, { reason: motivo })
    assert.equal(renovar.status, 409)
    assert.equal(((await renovar.json()) as { code: string }).code, 'already_active')
  })

  test('un enlace de recuperación normal abre la app sin la bienvenida', async () => {
    const driver = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = 'driver@mandaditos.pe'`)
    const { createResetToken } = await import('../src/services/resetPassword')
    const { token } = await createResetToken(driver!.id)
    const html = await (await fetch(`${base}/activar-cuenta?token=${token}`)).text()
    assert.match(html, /Cambia tu contraseña/)
    assert.match(html, new RegExp(`mandaditos://reset\\?token=${token}"`), 'sin bienvenida=1')
    await db.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [driver!.id])
  })

  test('un enlace nuevo mata el anterior mientras la invitación está pendiente', async () => {
    const r = await alta('renovar')
    const viejo = tokenDe(r.invitation.link)

    const renovar = await post(`/admin/drivers/${r.userId}/invitation`, { reason: motivo })
    assert.equal(renovar.status, 200)
    const nuevo = tokenDe(((await renovar.json()) as { invitation: { link: string } }).invitation.link)
    assert.notEqual(nuevo, viejo)

    assert.equal((await fetch(`${base}/activar-cuenta?token=${viejo}`)).status, 410)
    assert.equal((await fetch(`${base}/activar-cuenta?token=${nuevo}`)).status, 200)

    const audit = await db.queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_audit WHERE target_id = $1 AND action = 'DRIVER_INVITE_RENEWED'`,
      [r.userId],
    )
    assert.equal(audit?.n, 1)
  })

  test('un repartidor que no vino del panel no recibe enlaces del panel', async () => {
    const driver = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = 'driver@mandaditos.pe'`)
    const r = await post(`/admin/drivers/${driver!.id}/invitation`, { reason: motivo })
    assert.equal(r.status, 409)
    assert.equal(((await r.json()) as { code: string }).code, 'not_invited')
  })

  test('la lista de personas dice qué invitaciones están pendientes', async () => {
    const r = await alta('lista')
    const res = await fetch(`${base}/admin/users?role=DRIVER`, { headers: { Authorization: `Bearer ${adminTok}` } })
    const filas = (await res.json()) as { id: string; invited_at: string | null; activated_at: string | null }[]
    const fila = filas.find((f) => f.id === r.userId)
    assert.ok(fila?.invited_at)
    assert.equal(fila?.activated_at, null)
  })

  test('un token con forma inválida ni se busca', async () => {
    const r = await fetch(`${base}/activar-cuenta?token=no-es-un-token`)
    assert.equal(r.status, 410)
  })
})
