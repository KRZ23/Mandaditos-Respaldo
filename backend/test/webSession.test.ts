// ============================================================
// Sesión del panel web: el refresh viaja en una cookie HttpOnly
// ============================================================

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const WEB = { 'Content-Type': 'application/json', 'X-Mandaditos-Client': 'web' }

/** La cookie del refresh tal cual la manda el navegador de vuelta. */
function cookieDe(res: Response): string | null {
  const set = res.headers.get('set-cookie')
  const m = set?.match(/mdt_refresh=([^;]*)/)
  return m ? `mdt_refresh=${m[1]}` : null
}

describe('sesión web con cookie HttpOnly', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')

  before(async () => {
    db = await import('../src/db')
    const express = (await import('express')).default
    const auth = (await import('../src/routes/auth')).default
    const app = express()
    app.use(express.json())
    app.use(auth)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    await db?.pool?.end()
  })

  test('login, refresh y logout del panel nunca exponen el refresh en el cuerpo', async () => {
    const login = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: WEB,
      body: JSON.stringify({ email: 'comercio@mandaditos.pe', password: 'password123' }),
    })
    assert.equal(login.status, 200)
    const cuerpo = (await login.json()) as Record<string, unknown>
    assert.ok(cuerpo.token, 'trae el access token')
    assert.equal('refreshToken' in cuerpo, false, 'el refresh no va en el JSON')
    const setCookie = login.headers.get('set-cookie') ?? ''
    assert.match(setCookie, /HttpOnly/)
    assert.match(setCookie, /SameSite=Strict/)
    assert.match(setCookie, /Path=\/auth/)
    const cookie = cookieDe(login)
    assert.ok(cookie)

    const refresh = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { ...WEB, Cookie: cookie! } })
    assert.equal(refresh.status, 200)
    const r = (await refresh.json()) as Record<string, unknown>
    assert.ok(r.token)
    assert.equal('refreshToken' in r, false)
    const rotada = cookieDe(refresh)
    assert.ok(rotada && rotada !== cookie, 'rota la cookie')

    // La cookie vieja ya se consumió (rotación).
    const reuso = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { ...WEB, Cookie: cookie! } })
    assert.equal(reuso.status, 401)

    const logout = await fetch(`${base}/auth/logout`, { method: 'POST', headers: { ...WEB, Cookie: rotada! } })
    assert.equal(logout.status, 204)
    assert.match(logout.headers.get('set-cookie') ?? '', /mdt_refresh=;/)

    const tras = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { ...WEB, Cookie: rotada! } })
    assert.equal(tras.status, 401)
  })

  test('la app móvil sigue recibiendo el refresh en el JSON', async () => {
    const login = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cliente@mandaditos.pe', password: 'password123' }),
    })
    assert.equal(login.status, 200)
    const cuerpo = (await login.json()) as { refreshToken?: string }
    assert.ok(cuerpo.refreshToken)
    assert.equal(login.headers.get('set-cookie'), null)
  })
})
