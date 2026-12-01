import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import { DRIVER_STALE_MINUTES } from '../src/config/nearby'

process.env.JWT_SECRET ||= 'solo-pruebas-locales-disponibilidad-0123456789'
const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
describe('disponibilidad que ve el repartidor', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let server: http.Server
  let base = ''
  let token = ''
  const id = randomUUID()
  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const express = (await import('express')).default
    const gps = (await import('../src/routes/gps')).default
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role)
      VALUES ($1,$2,'test','Prueba','Disponibilidad','DRIVER')`, [id, `${id}@prueba.local`])
    token = generateToken({ userId: id, email: `${id}@prueba.local`, role: 'DRIVER', tokenVersion: 0 })
    const app = express()
    app.use(gps)
    server = http.createServer(app)
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  after(async () => {
    server?.close()
    if (!db) return
    await db.query('DELETE FROM driver_gps_track WHERE driver_id=$1', [id])
    await db.query('DELETE FROM users WHERE id=$1', [id])
    await db.pool.end()
  })
  test('una presencia vieja deja de aparecer disponible antes del barrido', async () => {
    for (const [online, minutes, expected] of [[true, 0, true], [true, DRIVER_STALE_MINUTES - 1, true], [true, DRIVER_STALE_MINUTES + 1, false], [false, 0, false]] as const) {
      await db.query(`INSERT INTO driver_gps_track (driver_id,is_online,updated_at)
        VALUES ($1,$2,now()-($3 || ' minutes')::interval) ON CONFLICT (driver_id)
        DO UPDATE SET is_online=EXCLUDED.is_online,updated_at=EXCLUDED.updated_at`, [id, online, String(minutes)])
      const response = await fetch(`${base}/gps/me`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(response.status, 200)
      assert.equal((await response.json()).isOnline, expected)
    }
  })
})
