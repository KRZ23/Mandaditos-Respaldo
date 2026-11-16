// ============================================================
// Notificaciones push (plan 99) — contra la base local, Expo simulado
// ============================================================
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'
process.env.QUICK_ORDER_REQUIRE_DRIVER = 'false'
// Fuera del horario las promos no salen; en la prueba se abre todo el día.
process.env.PUSH_PROMO_FROM_HOUR = '0'
process.env.PUSH_PROMO_TO_HOUR = '24'

import { before, after, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('notificaciones push', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let push: typeof import('../src/services/notifications')
  const enviados: Array<Record<string, unknown>> = []
  const fetchOriginal = globalThis.fetch
  const a = randomUUID(), b = randomUUID()
  const tokA = `ExponentPushToken[prueba-${a.slice(0, 8)}]`
  const tokB = `ExponentPushToken[prueba-${b.slice(0, 8)}]`

  before(async () => {
    // Expo simulado: nada sale de la máquina.
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('exp.host')) {
        const lote = JSON.parse(String(init?.body)) as Array<Record<string, unknown>>
        enviados.push(...lote)
        return new Response(JSON.stringify({ data: lote.map(() => ({ status: 'ok' })) }), { status: 200 })
      }
      return fetchOriginal(url, init)
    }) as typeof fetch
    db = await import('../src/db')
    push = await import('../src/services/notifications')
    for (const [id, tok, canales] of [[a, tokA, ['mandaditos', 'mandaditos-promociones', 'mandaditos-chat']], [b, tokB, []]] as const) {
      await db.query(
        `INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'x','Prueba','Push','CLIENT')`,
        [id, `${id}@prueba.local`],
      )
      await db.query(`INSERT INTO push_tokens (user_id, token, platform, channels) VALUES ($1,$2,'android',$3)`, [id, tok, canales])
    }
  })

  after(async () => {
    globalThis.fetch = fetchOriginal
    if (!db) return
    await db.query('DELETE FROM notification_log WHERE user_id = ANY($1)', [[a, b]])
    await db.query('DELETE FROM notification_preferences WHERE user_id = ANY($1)', [[a, b]])
    await db.query('DELETE FROM push_tokens WHERE user_id = ANY($1)', [[a, b]])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[a, b]])
    await db.pool.end()
  })

  beforeEach(async () => {
    enviados.length = 0
    await db.query('DELETE FROM notification_log WHERE user_id = ANY($1)', [[a, b]])
    await db.query('DELETE FROM notification_preferences WHERE user_id = ANY($1)', [[a, b]])
  })

  test('categoría según el tipo', () => {
    assert.equal(push.categoriaDe('new_bid'), 'pedidos')
    assert.equal(push.categoriaDe('chat_message'), 'chat')
    assert.equal(push.categoriaDe('review_reminder'), 'recordatorios')
    assert.equal(push.categoriaDe('promo_today'), 'promociones')
    assert.equal(push.categoriaDe(undefined), 'pedidos')
  })

  test('canal: el nuevo solo si el teléfono lo creó; si no, el de siempre', async () => {
    await push.notifyUsers([a, b], 'Hola', 'Promo', { type: 'promo_today' })
    const porToken = Object.fromEntries(enviados.map((m) => [m.to, m]))
    assert.equal(porToken[tokA].channelId, 'mandaditos-promociones')
    assert.equal(porToken[tokB].channelId, 'mandaditos')
    assert.equal(porToken[tokA].sound, null, 'las promos no suenan')
    assert.equal((porToken[tokA].data as Record<string, unknown>).category, 'promociones')
  })

  test('apagar promociones no apaga los pedidos', async () => {
    await db.query(`INSERT INTO notification_preferences (user_id, promociones) VALUES ($1, false)`, [a])
    await push.notifyUser(a, 'Promo', 'x', { type: 'promo_today' })
    assert.equal(enviados.length, 0)
    await push.notifyUser(a, 'Oferta', 'x', { type: 'new_bid' })
    assert.equal(enviados.length, 1)
  })

  test('tope diario de promociones: una por persona', async () => {
    await push.notifyUser(a, 'Promo 1', 'x', { type: 'promo_today' })
    await push.notifyUser(a, 'Promo 2', 'x', { type: 'promo_new' })
    assert.equal(enviados.length, 1)
  })

  test('clave: un recordatorio sale una sola vez', async () => {
    await push.notifyUser(a, 'R', 'x', { type: 'review_reminder' }, { clave: 'review_reminder:1' })
    await push.notifyUser(a, 'R', 'x', { type: 'review_reminder' }, { clave: 'review_reminder:1' })
    await push.notifyUser(a, 'R', 'x', { type: 'review_reminder' }, { clave: 'review_reminder:2' })
    assert.equal(enviados.length, 2)
  })

  test('clave con ventana: vuelve a salir pasado el plazo', async () => {
    await push.notifyUser(a, 'Off', 'x', { type: 'driver_offline' }, { clave: 'driver_offline', cadaMinutos: 30 })
    await db.query(`UPDATE notification_log SET sent_at = now() - interval '31 minutes' WHERE user_id = $1`, [a])
    await push.notifyUser(a, 'Off', 'x', { type: 'driver_offline' }, { clave: 'driver_offline', cadaMinutos: 30 })
    await push.notifyUser(a, 'Off', 'x', { type: 'driver_offline' }, { clave: 'driver_offline', cadaMinutos: 30 })
    assert.equal(enviados.length, 2)
  })

  test('los recordatorios corren sin errores de SQL', async () => {
    const r = await import('../src/services/recordatorios')
    for (const paso of [
      r.recordarDestinoCourier, r.avisarListoSinRecoger, r.avisarDemoraCocina, r.sugerirSubirTarifa,
      r.recordarPago, r.recordarCalificar, r.resumenGanancias, r.avisarPromosPorTerminar, r.promoDelDia,
    ]) {
      assert.equal(typeof (await paso()), 'number', paso.name)
    }
    const t = await import('../src/services/shiftSweep')
    assert.equal(typeof (await t.avisarTurnosPorVencer()), 'number')
  })

  test('preferencias por la API: todo prendido por defecto, se apaga y se prende', async () => {
    const express = (await import('express')).default
    const rutas = (await import('../src/routes/push')).default
    const { generateToken } = await import('../src/middleware/auth')
    const app = express(); app.use(express.json()); app.use(rutas)
    const server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const h = { Authorization: `Bearer ${generateToken({ userId: a, email: 'a', role: 'CLIENT', tokenVersion: 0 })}`, 'Content-Type': 'application/json' }
      assert.deepEqual(await (await fetch(`${base}/me/notification-preferences`, { headers: h })).json(), { chat: true, recordatorios: true, promociones: true })
      const put = await fetch(`${base}/me/notification-preferences`, { method: 'PUT', headers: h, body: JSON.stringify({ promociones: false }) })
      assert.deepEqual(await put.json(), { chat: true, recordatorios: true, promociones: false })
      assert.equal((await fetch(`${base}/me/notification-preferences`, { method: 'PUT', headers: h, body: JSON.stringify({ pedidos: false }) })).status, 400)
      const reg = await fetch(`${base}/push/register`, { method: 'POST', headers: h, body: JSON.stringify({ token: tokA, platform: 'android', channels: ['mandaditos-chat', 'inventado'] }) })
      assert.equal(reg.status, 200)
      const fila = await db.queryOne<{ channels: string[] }>('SELECT channels FROM push_tokens WHERE token = $1', [tokA])
      assert.deepEqual(fila!.channels, ['mandaditos-chat'])
    } finally {
      server.close()
    }
  })

  test('reseña del local: solo el dueño, una vez, y el local se entera; recordatorio de calificar', async () => {
    const express = (await import('express')).default
    const rutas = (await import('../src/routes/merchantOrders')).default
    const { generateToken } = await import('../src/middleware/auth')
    const { recordarCalificar } = await import('../src/services/recordatorios')
    const merchant = randomUUID(), driver = randomUUID(), orden = randomUUID()
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role,is_driver) VALUES ($1,$2,'x','Rep','Prueba','DRIVER',true)`, [driver, `${driver}@prueba.local`])
    await db.query(`INSERT INTO merchants (id,name,address,lat,lng,status) VALUES ($1,'Local reseña','x',-5.08,-81.1,'ACTIVE')`, [merchant])
    const group = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id=$1', [merchant]))!.group_id
    await db.query(`INSERT INTO merchant_users (merchant_id,user_id,merchant_role) VALUES ($1,$2,'OWNER')`, [merchant, b])
    await db.query(
      `INSERT INTO orders (id, client_id, order_kind, merchant_id, status, item_description, delivery_fee)
       VALUES ($1,$2,'MERCHANT',$3,'COMPLETED_CONFIRMED','1x Prueba',5)`, [orden, a, merchant])
    await db.query(
      `INSERT INTO deliveries (order_id, driver_id, status, delivered_at)
       VALUES ($1,$2,'DELIVERED', (now() - interval '2 hours') AT TIME ZONE 'UTC')`, [orden, driver])
    const app = express(); app.use(express.json()); app.use(rutas)
    const server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      await recordarCalificar()
      assert.ok(enviados.some((m) => m.to === tokA && (m.data as Record<string, unknown>).type === 'review_reminder'), 'recordatorio al cliente')
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const como = (id: string) => ({ Authorization: `Bearer ${generateToken({ userId: id, email: 'x', role: 'CLIENT', tokenVersion: 0 })}`, 'Content-Type': 'application/json' })
      const url = `${base}/orders/${orden}/merchant-review`
      assert.equal((await fetch(url, { method: 'POST', headers: como(b), body: JSON.stringify({ rating: 5 }) })).status, 404, 'ajeno')
      enviados.length = 0
      assert.equal((await fetch(url, { method: 'POST', headers: como(a), body: JSON.stringify({ rating: 4, comment: 'Rico' }) })).status, 201)
      await new Promise((r) => setTimeout(r, 100))
      assert.ok(enviados.some((m) => m.to === tokB && (m.data as Record<string, unknown>).type === 'merchant_review'), 'aviso al local')
      assert.equal((await fetch(url, { method: 'POST', headers: como(a), body: JSON.stringify({ rating: 5 }) })).status, 409)
      const estado = await (await fetch(`${base}/orders/${orden}/reviews-status`, { headers: como(a) })).json()
      assert.deepEqual(estado, { driverReviewed: false, merchantReviewed: true, merchantName: 'Local reseña' })
    } finally {
      server.close()
      await db.query('DELETE FROM merchant_reviews WHERE order_id=$1', [orden])
      await db.query('DELETE FROM deliveries WHERE order_id=$1', [orden])
      await db.query('DELETE FROM orders WHERE id=$1', [orden])
      await db.query('DELETE FROM merchant_users WHERE merchant_id=$1', [merchant])
      await db.query('DELETE FROM merchants WHERE id=$1', [merchant])
      await db.query('DELETE FROM merchant_groups WHERE id=$1', [group])
      await db.query('DELETE FROM notification_log WHERE user_id=$1', [driver])
      await db.query('DELETE FROM users WHERE id=$1', [driver])
    }
  })

})
