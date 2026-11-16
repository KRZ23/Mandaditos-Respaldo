// ============================================================
// Plan 100 — chat cliente ↔ local y estado del reembolso
// ============================================================
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'

import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('cierre del chat (puro)', () => {
  test('vivo, con reembolso pendiente y 24 h después del último reembolso', async () => {
    const { cierreDelChat } = await import('../src/services/chatComercio')
    const t = new Date('2026-11-15T12:00:00Z')
    assert.equal(cierreDelChat({ status: 'PREPARING', closedAt: null }, []), null)
    assert.equal(cierreDelChat({ status: 'CANCELLED', closedAt: t }, [{ status: 'PENDING', completedAt: null }]), null)
    assert.equal(cierreDelChat({ status: 'CANCELLED', closedAt: t }, [], 24)!.toISOString(), '2026-11-16T12:00:00.000Z')
    const devuelto = new Date('2026-11-17T08:00:00Z')
    assert.equal(cierreDelChat({ status: 'CANCELLED', closedAt: t }, [{ status: 'DONE', completedAt: devuelto }], 24)!.toISOString(), '2026-11-18T08:00:00.000Z')
  })
})

describe('chat con el local', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let server: http.Server
  let base = ''
  const cliente = randomUUID(), otro = randomUUID(), dueno = randomUUID(), merchant = randomUUID(), orden = randomUUID()
  let group = ''
  const tok: Record<string, string> = {}

  const pedir = async (method: string, path: string, quien: string, body?: unknown) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tok[quien]}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: r.status, body: (await r.json().catch(() => null)) as any }
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    for (const [id, rol] of [[cliente, 'CLIENT'], [otro, 'CLIENT'], [dueno, 'MERCHANT']] as const) {
      await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'x','Ana','Prueba',$3)`, [id, `${id}@prueba.local`, rol])
      tok[id] = generateToken({ userId: id, email: 'x', role: rol, tokenVersion: 0 })
    }
    await db.query(`INSERT INTO merchants (id,name,address,lat,lng,status) VALUES ($1,'Local chat','x',-5.08,-81.1,'ACTIVE')`, [merchant])
    group = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id=$1', [merchant]))!.group_id
    await db.query(`INSERT INTO merchant_users (merchant_id,user_id,merchant_role) VALUES ($1,$2,'OWNER')`, [merchant, dueno])
    await db.query(`INSERT INTO orders (id,client_id,order_kind,merchant_id,status,item_description,delivery_fee)
                    VALUES ($1,$2,'MERCHANT',$3,'PREPARING','1x Pizza',5)`, [orden, cliente, merchant])
    const express = (await import('express')).default
    const app = express(); app.use(express.json())
    app.use((await import('../src/routes/chatComercio')).default)
    app.use((await import('../src/routes/orders')).default)
    app.use((await import('../src/routes/pagoManual')).default)
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query('DELETE FROM merchant_chat_messages WHERE order_id=$1', [orden])
    await db.query('DELETE FROM refunds WHERE order_id=$1', [orden])
    await db.query('DELETE FROM merchant_charges WHERE order_id=$1', [orden])
    await db.query('DELETE FROM merchant_chat_messages WHERE order_id=$1', [orden])
    await db.query('DELETE FROM orders WHERE id=$1', [orden])
    await db.query('DELETE FROM merchant_users WHERE merchant_id=$1', [merchant])
    await db.query('DELETE FROM merchants WHERE id=$1', [merchant])
    if (group) await db.query('DELETE FROM merchant_groups WHERE id=$1', [group])
    await db.query('DELETE FROM notification_log WHERE user_id = ANY($1)', [[cliente, otro, dueno]])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[cliente, otro, dueno]])
    await db.pool.end()
  })

  test('el cliente escribe, el local lo ve sin leer y responde', async () => {
    assert.equal((await pedir('POST', `/orders/${orden}/merchant-chat`, cliente, { body: '¿Me devuelven por Yape?', clientMsgId: 'c-0001-abcd' })).status, 201)
    // Reenviar el mismo mensaje no lo duplica.
    assert.equal((await pedir('POST', `/orders/${orden}/merchant-chat`, cliente, { body: '¿Me devuelven por Yape?', clientMsgId: 'c-0001-abcd' })).status, 201)
    const bandeja = await pedir('GET', `/merchant/${merchant}/chats`, dueno)
    assert.equal(bandeja.body.chats.length, 1)
    assert.equal(bandeja.body.chats[0].unread, 1)
    await pedir('PUT', `/merchant/${merchant}/chats/${orden}/read`, dueno)
    assert.equal((await pedir('GET', `/merchant/${merchant}/chats`, dueno)).body.chats[0].unread, 0)
    assert.equal((await pedir('POST', `/merchant/${merchant}/chats/${orden}`, dueno, { body: 'Sí, en un rato', clientMsgId: 'm-0001-abcd' })).status, 201)
    const conv = await pedir('GET', `/orders/${orden}/merchant-chat`, cliente)
    assert.deepEqual(conv.body.messages.map((m: any) => [m.senderSide, m.senderName]), [['CLIENT', 'Ana P.'], ['MERCHANT', 'Local chat']])
    assert.equal(conv.body.open, true)
    const lista = await pedir('GET', '/orders', cliente)
    assert.equal(lista.body.find((o: any) => o.id === orden).merchantChatUnread, 1)
  })

  test('nadie más ve ni escribe', async () => {
    assert.equal((await pedir('GET', `/orders/${orden}/merchant-chat`, otro)).status, 404)
    assert.equal((await pedir('POST', `/orders/${orden}/merchant-chat`, otro, { body: 'hola', clientMsgId: 'x-0001-abcd' })).status, 404)
    assert.equal((await pedir('GET', `/merchant/${merchant}/chats`, otro)).status, 404, 'el local ajeno no se delata')
  })

  test('la captura que sube el local llega sola al chat', async () => {
    await db.query(
      `INSERT INTO merchant_charges (order_id,items_subtotal,charged_amount,commission,paid_to_merchant,method,provider,status)
       VALUES ($1,20,20,0,20,'YAPE','QR_MANUAL','PAID')`, [orden])
    const r = (await db.queryOne<{ id: string }>(
      `INSERT INTO refunds (order_id,amount,kind,reason,notes,fault,borne_by,method,requested_by,status)
       VALUES ($1,20,'PARCIAL','FALTANTE','prueba','MERCHANT','MERCHANT','YAPE',$2,'PENDING') RETURNING id`, [orden, dueno]))!.id
    const { registrarComprobanteDevolucion } = await import('../src/services/reembolsos')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])
    assert.ok(await registrarComprobanteDevolucion({ refundId: r, merchantId: merchant, userId: dueno, buffer: png, mimetype: 'image/png' }))
    await new Promise((res) => setTimeout(res, 150))
    const conv = await pedir('GET', `/orders/${orden}/merchant-chat`, cliente)
    const ultimo = conv.body.messages.at(-1)
    assert.deepEqual([ultimo.senderSide, ultimo.refundId], ['MERCHANT', r])
    assert.match(ultimo.body, /S\/ 20\.00 por Yape/)
    const foto = await fetch(`${base}/orders/${orden}/refunds/${r}/proof`, { headers: { Authorization: `Bearer ${tok[cliente]}` } })
    assert.equal(foto.status, 200)
    const ajena = await fetch(`${base}/orders/${orden}/refunds/${r}/proof`, { headers: { Authorization: `Bearer ${tok[otro]}` } })
    assert.equal(ajena.status, 404)
    await db.query('DELETE FROM merchant_chat_messages WHERE refund_id=$1', [r])
    await db.query('DELETE FROM refunds WHERE id=$1', [r])
  })

  test('cancelado: abierto mientras se devuelve; 24 h después de devolver se cierra', async () => {
    await db.query(`UPDATE orders SET status='CANCELLED' WHERE id=$1`, [orden])
    const r = (await db.queryOne<{ id: string }>(
      `INSERT INTO refunds (order_id,amount,kind,reason,notes,fault,borne_by,method,requested_by,status)
       VALUES ($1,30,'TOTAL','CANCELADO','prueba','MERCHANT','MERCHANT','YAPE',$2,'PENDING') RETURNING id`, [orden, dueno]))!.id
    // Lleva días cancelado, pero el reembolso sigue pendiente: abierto.
    await db.query(`UPDATE orders SET closed_at = now() - interval '5 days' WHERE id=$1`, [orden])
    let conv = await pedir('GET', `/orders/${orden}/merchant-chat`, cliente)
    assert.deepEqual([conv.body.open, conv.body.refunds[0].status], [true, 'PENDING'])
    assert.equal((await pedir('GET', '/orders', cliente)).body.find((o: any) => o.id === orden).refundStatus, 'PENDING')
    // El trigger pone la fecha de devolución.
    await db.query(`UPDATE refunds SET status='DONE', proof_file_name='refundproof_prueba.png' WHERE id=$1`, [r])
    conv = await pedir('GET', `/orders/${orden}/merchant-chat`, cliente)
    assert.equal(conv.body.open, true)
    assert.ok(conv.body.refunds[0].completedAt && conv.body.refunds[0].hasProof)
    await db.query(`UPDATE refunds SET completed_at = now() - interval '25 hours' WHERE id=$1`, [r])
    conv = await pedir('GET', `/orders/${orden}/merchant-chat`, cliente)
    assert.equal(conv.body.open, false)
    const cerrado = await pedir('POST', `/orders/${orden}/merchant-chat`, cliente, { body: 'Hola?', clientMsgId: 'c-0002-abcd' })
    assert.deepEqual([cerrado.status, cerrado.body.code], [409, 'chat_cerrado'])
  })
})
