import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import dotenv from 'dotenv'
import express from 'express'
import { Server } from 'socket.io'

const local = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '')

describe('Courier: cancelación del dueño sin reembolso', { skip: !local && 'Solo Docker local' }, () => {
  let db: typeof import('../src/db')
  const app = express(), server = createServer(app), io = new Server(server)
  const cliente = randomUUID(), otro = randomUUID(), driver = randomUUID(), merchant = randomUUID()
  const ids: string[] = []
  let group: string | undefined, base = '', token = '', tokenOtro = '', tokenDriver = ''
  const confirmacion = { status: 'CANCELLED', cancelMotivo: 'YA_NO_LO_NECESITO', noRefundAck: true, cancelConfirm: 'CANCELAR' }

  before(async () => {
    const env = dotenv.parse(readFileSync('.env')), docker = dotenv.parse(readFileSync('.env.docker'))
    const url = new URL(env.DATABASE_URL)
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
    assert.equal(url.port, docker.PGPORT)
    assert.equal(decodeURIComponent(url.pathname.slice(1)), docker.POSTGRES_DB)
    assert.equal(decodeURIComponent(url.username), docker.PGUSER || docker.POSTGRES_USER)
    assert.equal(decodeURIComponent(url.password), docker.POSTGRES_PASSWORD)
    assert.equal(process.env.DATABASE_URL, env.DATABASE_URL)
    db = await import('../src/db')
    ;(await import('../src/ws/io')).setIo(io)
    const { generateToken } = await import('../src/middleware/auth')
    for (const [id, role] of [[cliente, 'CLIENT'], [otro, 'CLIENT'], [driver, 'DRIVER']] as const) {
      await db.query(`INSERT INTO users(id,email,password_hash,first_name,last_name,role)
        VALUES($1,$2,'test','Prueba','Cancelación',$3)`, [id, `${id}@prueba.local`, role])
    }
    token = generateToken({ userId: cliente, email: 'cliente', role: 'CLIENT', tokenVersion: 0 })
    tokenOtro = generateToken({ userId: otro, email: 'otro', role: 'CLIENT', tokenVersion: 0 })
    tokenDriver = generateToken({ userId: driver, email: 'driver', role: 'DRIVER', tokenVersion: 0 })
    await db.query(`INSERT INTO merchants(id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,payment_mode)
      VALUES($1,'Prueba cancelación','RESTAURANTE','Local de prueba',-5.088,-81.114,'ACTIVE',true,20,'QR_MANUAL')`, [merchant])
    group = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id=$1', [merchant]))!.group_id
    app.use(express.json())
    app.use((await import('../src/routes/orders')).default)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    if (!db) return
    for (const id of ids) {
      await db.query('DELETE FROM refunds WHERE order_id=$1', [id])
      await db.query('DELETE FROM merchant_charges WHERE order_id=$1', [id])
      await db.query('DELETE FROM orders WHERE id=$1', [id])
      await db.query('DELETE FROM order_audit WHERE order_id=$1', [id])
    }
    await db.query('DELETE FROM merchants WHERE id=$1', [merchant])
    if (group) await db.query('DELETE FROM merchant_groups WHERE id=$1', [group])
    await db.query('DELETE FROM users WHERE id=ANY($1)', [[cliente, otro, driver]])
    await io.close()
    await db.pool.end()
  })

  async function crear(status = 'PREPARING', payment = 'paid', provider = 'MERCADOPAGO') {
    const id = randomUUID()
    ids.push(id)
    await db.query(`INSERT INTO orders(id,client_id,order_kind,merchant_id,status,payment_status,item_description,
        pickup_address,delivery_address,pickup_lat,pickup_lng,delivery_lat,delivery_lng,delivery_fee)
      VALUES($1,$2,'MERCHANT',$3,$4,$5,'Comida de prueba','Recojo','Entrega',-5.088,-81.114,-5.09,-81.115,5)`,
    [id, cliente, merchant, status, payment])
    const cocina = ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED_CONFIRMED'].includes(status) ? 'PICKED_UP' : 'PREPARING'
    await db.query(`INSERT INTO merchant_orders(order_id,merchant_id,status,prep_minutes,ready_eta_at)
      VALUES($1,$2,$3,20,now()+interval '20 minutes')`, [id, merchant, cocina])
    await db.query(`INSERT INTO merchant_charges(order_id,items_subtotal,charged_amount,commission,paid_to_merchant,
        method,provider,provider_ref,status,paid_at) VALUES($1,20,20,0,20,'TARJETA',$2,$3,$4,now())`,
    [id, provider, `test-${id}`, payment === 'paid' ? 'PAID' : 'PENDING'])
    if (['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED_CONFIRMED'].includes(status)) {
      await db.query(`INSERT INTO deliveries(order_id,driver_id,status)VALUES($1,$2,$3)`,
        [id, driver, status === 'COMPLETED_CONFIRMED' ? 'DELIVERED' : status === 'PICKED_UP' ? 'ARRIVED_TO_PICKUP' : status])
    }
    return id
  }
  const cancelar = (id: string, body: Record<string, unknown> = confirmacion, auth = token) => fetch(`${base}/orders/${id}/status`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify(body),
  })
  const leer = (id: string) => db.queryOne<any>('SELECT * FROM orders WHERE id=$1', [id])

  test('rechaza cancelar sin aceptar la pérdida del dinero, sin palabra o sin motivo', async () => {
    const id = await crear()
    for (const key of ['noRefundAck', 'cancelConfirm', 'cancelMotivo']) {
      const body: Record<string, unknown> = { ...confirmacion }
      delete body[key]
      const r = await cancelar(id, body)
      assert.equal(r.status, 409)
      assert.equal((await r.json()).code, 'courier_cancel_confirmation_required')
    }
    assert.equal((await cancelar(id, { ...confirmacion, cancelConfirm: 'SI' })).status, 409)
    assert.equal((await leer(id)).status, 'PREPARING')
  })

  test('rechaza motivos de servicio en la cancelación voluntaria de Courier', async () => {
    for (const pago of ['paid', 'pending']) {
      const id = await crear('PREPARING', pago)
      for (const cancelMotivo of ['TARDA_MUCHO', 'PROBLEMA_CON_REPARTIDOR']) {
        const r = await cancelar(id, { ...confirmacion, cancelMotivo, cancelNotas: 'Descripción con más de diez caracteres' })
        assert.equal(r.status, 400)
        assert.equal((await r.json()).code, 'courier_cancel_reason_invalid')
        assert.equal((await leer(id)).status, 'PREPARING')
        assert.equal((await db.query('SELECT * FROM order_audit WHERE order_id=$1', [id])).length, 0)
      }
    }
  })

  test('acepta los motivos personales de Courier', async () => {
    for (const cancelMotivo of ['YA_NO_LO_NECESITO', 'ERROR_EN_DATOS', 'LO_RESOLVI_DE_OTRA_FORMA']) {
      const id = await crear()
      assert.equal((await cancelar(id, { ...confirmacion, cancelMotivo })).status, 200)
      assert.equal((await leer(id)).status, 'CANCELLED')
    }
  })

  test('otro motivo personal exige explicación', async () => {
    const id = await crear()
    assert.equal((await cancelar(id, { ...confirmacion, cancelMotivo: 'OTRO', cancelNotas: '   no  ' })).status, 400)
    assert.equal((await cancelar(id, { ...confirmacion, cancelMotivo: 'OTRO', cancelNotas: 'Me equivoqué de pedido' })).status, 200)
    assert.equal((await leer(id)).cancel_notes, 'Otro motivo personal — Me equivoqué de pedido')
  })

  test('solo el dueño cancela', async () => {
    const id = await crear()
    assert.equal((await cancelar(id, confirmacion, tokenOtro)).status, 403)
    assert.equal((await cancelar(id, confirmacion, tokenDriver)).status, 403)
    assert.equal((await leer(id)).status, 'PREPARING')
  })

  for (const status of ['PREPARING', 'PENDING_ASSIGNMENT', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']) {
    test(`cancela ${status}, conserva el cobro y no genera reembolso`, async () => {
      const id = await crear(status)
      await db.query(`INSERT INTO order_bids(order_id,driver_id,amount,published_fee,expires_at)
        VALUES($1,$2,5,5,now()+interval '2 minutes')`, [id, driver])
      const r = await cancelar(id)
      assert.equal(r.status, 200, JSON.stringify(await r.json()))
      const order = await leer(id)
      assert.equal(order.status, 'CANCELLED')
      assert.equal(order.payment_status, 'paid')
      assert.equal(order.cancel_notes, 'Ya no lo necesito')
      const charge = await db.queryOne<any>('SELECT * FROM merchant_charges WHERE order_id=$1', [id])
      assert.equal(charge.status, 'PAID')
      assert.equal(Number(charge.charged_amount), 20)
      assert.equal(charge.provider_ref, `test-${id}`)
      assert.equal((await db.query('SELECT * FROM refunds WHERE order_id=$1', [id])).length, 0)
      assert.equal((await db.queryOne<any>('SELECT status FROM merchant_orders WHERE order_id=$1', [id])).status, 'CANCELLED')
      assert.equal((await db.query('SELECT * FROM deliveries WHERE order_id=$1 AND released_at IS NULL', [id])).length, 0)
      assert.equal((await db.queryOne<any>('SELECT status FROM order_bids WHERE order_id=$1', [id])).status, 'WITHDRAWN')
      const audit = await db.queryOne<any>('SELECT * FROM order_audit WHERE order_id=$1', [id])
      assert.equal(audit.cancelled_by, cliente)
      assert.equal(audit.snapshot.no_refund_ack, true)
      assert.equal(audit.snapshot.cancel_confirm, 'CANCELAR')
      assert.ok(audit.snapshot.no_refund_ack_at)
      assert.match(audit.snapshot.no_refund_notice, /no será reembolsado/)
      const view = await fetch(`${base}/orders/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(view.status, 200)
      assert.match((await view.json()).cancelReasonCode, /^CLIENTE_DESISTIO/)
      // Un reintento no crea más auditorías ni notifica otra vez.
      assert.equal((await cancelar(id)).status, 409)
      assert.equal((await db.query('SELECT * FROM order_audit WHERE order_id=$1', [id])).length, 1)
    })
  }

  test('el dinero de QR manual también permanece sin devolución', async () => {
    const id = await crear('PREPARING', 'paid', 'QR_MANUAL')
    assert.equal((await cancelar(id)).status, 200)
    assert.equal((await db.queryOne<any>('SELECT status FROM merchant_charges WHERE order_id=$1', [id])).status, 'PAID')
    assert.equal((await db.query('SELECT * FROM refunds WHERE order_id=$1', [id])).length, 0)
  })

  test('no cancela pedidos entregados ni confirmados', async () => {
    for (const status of ['DELIVERED', 'COMPLETED_CONFIRMED']) {
      const id = await crear(status)
      assert.equal((await cancelar(id)).status, 409)
      assert.equal((await leer(id)).status, status)
    }
  })

  test('cancelar y marcar entregado simultáneamente no reabren un pedido cancelado', async () => {
    await db.query(`INSERT INTO driver_gps_track(driver_id,is_online,last_lat,last_lng,updated_at)
      VALUES($1,true,-5.09,-81.115,now())`, [driver])
    try {
      for (let intento = 0; intento < 3; intento++) {
        const id = await crear('IN_TRANSIT')
        await db.query('UPDATE orders SET delivery_code_verified_at=now() WHERE id=$1', [id])
        const [cancelado, entregado] = await Promise.all([
          cancelar(id),
          fetch(`${base}/orders/${id}/delivery-status`, { method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDriver}` },
            body: JSON.stringify({ status: 'DELIVERED', latitude: -5.09, longitude: -81.115 }),
          }),
        ])
        if (cancelado.status === 200) {
          assert.equal((await leer(id)).status, 'CANCELLED')
          assert.ok([403, 409].includes(entregado.status), JSON.stringify(await entregado.json()))
        } else {
          // 2026-11-12: con el código validado, entregar cierra el pedido entero
          // y cancelar ya no se permite (entrega_recibida).
          assert.equal(cancelado.status, 409)
          assert.equal(entregado.status, 200)
          assert.equal((await leer(id)).status, 'COMPLETED_CONFIRMED')
        }
      }
    } finally {
      await db.query('DELETE FROM driver_gps_track WHERE driver_id=$1', [driver])
    }
  })

  test('cancelar antes de pagar sigue sin cobrar y no salta la revisión del comprobante', async () => {
    const sinPagar = await crear('PREPARING', 'pending')
    assert.equal((await cancelar(sinPagar, { status: 'CANCELLED' })).status, 200)
    assert.equal((await leer(sinPagar)).status, 'CANCELLED')
    const revision = await crear('PREPARING', 'awaiting_confirmation', 'QR_MANUAL')
    const r = await cancelar(revision)
    assert.equal(r.status, 409)
    assert.equal((await r.json()).code, 'pago_en_revision')
    assert.equal((await leer(revision)).status, 'PREPARING')
  })
})
