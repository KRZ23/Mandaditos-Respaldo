// ============================================================
// La auditoría acepta las acciones sobre comercios (migración 84)
// ============================================================
// `admin_audit.target_type` nació con ('ORDER','USER','DOCUMENT') y el panel
// de comercios audita con 'MERCHANT'. Como se audita DESPUÉS de escribir, la
// acción ocurría y la respuesta era 500: el admin veía un error por algo que sí
// había hecho, reintentaba y lo repetía.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const MERCHANT = '44000000-0000-4000-8000-000000000001'

describe('auditoría de comercios', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let adminTok = ''
  let adminId = ''
  const inicio = new Date()

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const express = (await import('express')).default
    const adminMerchants = (await import('../src/routes/adminMerchants')).default

    const admin = await db.queryOne<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM users WHERE email = 'admin@mandaditos.pe'`,
    )
    adminId = admin!.id
    adminTok = generateToken({
      userId: admin!.id,
      email: 'admin@mandaditos.pe',
      role: 'PLATFORM_ADMIN',
      tokenVersion: admin!.token_version,
    })

    const app = express()
    app.use(express.json())
    app.use('/admin', adminMerchants)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query(`DELETE FROM admin_audit WHERE admin_id = $1 AND target_id = $2 AND created_at >= $3`, [
      adminId,
      MERCHANT,
      inicio,
    ])
    await db.pool?.end()
  })

  test('editar un comercio responde 200 y deja la constancia', async () => {
    const actual = await db.queryOne<{ name: string }>(`SELECT name FROM merchants WHERE id = $1`, [MERCHANT])
    // Mismo nombre: la prueba no cambia el comercio, solo pasa por la auditoría.
    const r = await fetch(`${base}/admin/merchants/${MERCHANT}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ name: actual!.name, reason: 'Prueba automática de la auditoría' }),
    })
    assert.equal(r.status, 200, await r.clone().text())

    const fila = await db.queryOne<{ target_type: string; action: string }>(
      `SELECT target_type, action FROM admin_audit
        WHERE admin_id = $1 AND target_id = $2 AND created_at >= $3
        ORDER BY created_at DESC LIMIT 1`,
      [adminId, MERCHANT, inicio],
    )
    assert.equal(fila?.target_type, 'MERCHANT')
    assert.equal(fila?.action, 'MERCHANT_UPDATED')
  })
})
