import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import { getCurrentShift } from '../src/utils/shifts'

process.env.JWT_SECRET ||= 'solo-pruebas-locales-disponibilidad-0123456789'
const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

/**
 * 2026-12-01: "en línea" es "en turno y no apagó el interruptor". Una posición
 * vieja —app cerrada, pantalla apagada— ya no lo saca; el fin del turno sí.
 */
describe('disponibilidad que ve el repartidor', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let presence: typeof import('../src/services/presence')
  let server: http.Server
  let base = ''
  let token = ''
  const id = randomUUID()
  const emitidos: { sala: string; evento: string; datos: unknown }[] = []

  const ponerEnLinea = (minutosSinReportar: number) =>
    db.query(
      `INSERT INTO driver_gps_track (driver_id,is_online,updated_at)
       VALUES ($1,true,now()-($2 || ' minutes')::interval) ON CONFLICT (driver_id)
       DO UPDATE SET is_online=true,updated_at=EXCLUDED.updated_at`,
      [id, String(minutosSinReportar)],
    )
  const darTurno = async (tipo: 'MORNING' | 'NIGHT' | 'BOTH') => {
    await db.query('DELETE FROM driver_shift_subscriptions WHERE driver_id=$1', [id])
    await db.query(
      `INSERT INTO driver_shift_subscriptions (driver_id,shift_type,status,paid_amount,starts_at,ends_at)
       VALUES ($1,$2,'ACTIVE',0,now()-interval '1 day',now()+interval '1 day')`,
      [id, tipo],
    )
  }
  const enLinea = async () => {
    const response = await fetch(`${base}/gps/me`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(response.status, 200)
    return (await response.json()).isOnline as boolean
  }

  before(async () => {
    db = await import('../src/db')
    const { setIo } = await import('../src/ws/io')
    setIo({
      to: (sala: string) => ({
        emit: (evento: string, datos: unknown) => {
          emitidos.push({ sala, evento, datos })
          return true
        },
      }),
    } as never)
    presence = await import('../src/services/presence')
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
    await db.query('DELETE FROM driver_shift_subscriptions WHERE driver_id=$1', [id])
    await db.query('DELETE FROM driver_gps_track WHERE driver_id=$1', [id])
    await db.query('DELETE FROM users WHERE id=$1', [id])
    await db.pool.end()
  })

  test('con turno, una posición vieja no lo saca de línea', async () => {
    await darTurno('BOTH')
    await ponerEnLinea(120)
    assert.deepEqual(await presence.sweepDriversOutOfShift([id]), [])
    assert.equal(await enLinea(), true)
  })

  test('el interruptor apagado se respeta', async () => {
    await db.query('UPDATE driver_gps_track SET is_online=false WHERE driver_id=$1', [id])
    assert.equal(await enLinea(), false)
  })

  test('al terminar su turno queda fuera de línea y se le avisa', async () => {
    const otro = getCurrentShift() === 'MORNING' ? 'NIGHT' : 'MORNING'
    await darTurno(otro)
    await ponerEnLinea(0)
    emitidos.length = 0
    assert.deepEqual(await presence.sweepDriversOutOfShift([id]), [id])
    assert.equal(await enLinea(), false)
    assert.deepEqual(
      emitidos.map((e) => [e.sala, e.evento, (e.datos as { reason: string }).reason]),
      [[`user:${id}`, 'driver:offline', 'shift_ended']],
    )
  })

  test('sin turno vigente también', async () => {
    await db.query('DELETE FROM driver_shift_subscriptions WHERE driver_id=$1', [id])
    await ponerEnLinea(0)
    assert.deepEqual(await presence.sweepDriversOutOfShift([id]), [id])
    assert.equal(await enLinea(), false)
  })
})
