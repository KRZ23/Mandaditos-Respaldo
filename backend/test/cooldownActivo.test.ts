// Ciclo 92: con DRIVER_ABANDON_COOLDOWN_ENABLED=true el cooldown vuelve a
// frenar, con la escalera de siempre (no se tocó ni un peso ni un escalón).
process.env.DRIVER_ABANDON_COOLDOWN_ENABLED = 'true'

import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('cooldown por abandonos encendido', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let limites: typeof import('../src/services/driverLimits')
  const clientId = randomUUID()
  const driverId = randomUUID()

  before(async () => {
    db = await import('../src/db')
    limites = await import('../src/services/driverLimits')
    for (const [id, role] of [[clientId, 'CLIENT'], [driverId, 'DRIVER']]) {
      await db.query(`INSERT INTO users (id, email, password_hash, first_name, last_name, role)
        VALUES ($1, $2, 'test', 'Prueba', 'Cooldown', $3)`, [id, `${id}@prueba.local`, role])
    }
  })

  after(async () => {
    await db.query('DELETE FROM order_audit WHERE driver_id = $1', [driverId])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[clientId, driverId]])
    await db.pool.end()
  })

  const abandono = (reason: string) =>
    db.query(
      `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot, reason_code)
       VALUES ($1, $2, $3, 'DELIVERY_RELEASED', '{}'::jsonb, $4)`,
      [randomUUID(), clientId, driverId, reason],
    )

  test('el primer percance es gratis', async () => {
    await abandono('DRIVER_PERCANCE')
    assert.deepEqual(await limites.puedeOfertar(driverId), { ok: true })
  })

  test('desaparecer pesa el doble y ya frena', async () => {
    await abandono('DRIVER_INACTIVO')
    const r = await limites.puedeOfertar(driverId)
    assert.equal(r.ok, false)
    assert.equal(r.motivo, 'abandon_cooldown')
  })
})
