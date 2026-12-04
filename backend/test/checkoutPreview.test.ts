process.env.QUICK_ORDER_REQUIRE_DRIVER = 'false'
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'
import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
describe('vista previa de checkout', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let service: typeof import('../src/services/merchantOrders')
  const merchant = randomUUID(), user = randomUUID(), item = randomUUID(), category = randomUUID()
  const quantityPromo = randomUUID(), orderPromo = randomUUID()
  let group = '', list = '', order = ''
  before(async () => {
    db = await import('../src/db')
    service = await import('../src/services/merchantOrders')
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'test','Prueba','Vista','CLIENT')`, [user, `${user}@prueba.local`])
    await db.query(`INSERT INTO merchants (id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,close_margin_minutes,delivery_radius_km,payment_mode,payment_qr_file_name)
      VALUES ($1,'Vista previa','RESTAURANTE','Prueba',-5.088,-81.114,'ACTIVE',true,1,0,5,'QR_MANUAL','demo.png')`, [merchant])
    group = (await db.queryOne<{group_id:string}>('SELECT group_id FROM merchants WHERE id=$1',[merchant]))!.group_id
    list = (await db.queryOne<{list_id:string}>('SELECT list_id FROM merchant_menu_lists WHERE merchant_id=$1',[merchant]))!.list_id
    await db.query(`INSERT INTO merchant_hours (merchant_id,weekday,opens_at,closes_at) SELECT $1,d,'00:00','23:59:59.999999' FROM generate_series(0,6) d`,[merchant])
    await db.query(`INSERT INTO menu_categories (id,merchant_id,list_id,name) VALUES ($1,$2,$3,'Prueba')`,[category,merchant,list])
    await db.query(`INSERT INTO menu_items (id,merchant_id,group_id,name,price) VALUES ($1,$2,$3,'Chicha',8)`,[item,merchant,group])
    await db.query(`INSERT INTO menu_list_items (list_id,item_id,category_id) VALUES ($1,$2,$3)`,[list,item,category])
    await db.query(`INSERT INTO menu_promotions(id,merchant_id,name,kind,buy_qty,pay_qty,scope,target_id,conditions_text,max_redemptions) VALUES ($1,$2,'3x2','CANTIDAD',3,2,'ITEM',$3,'Lleva 3, paga 2',10)`,[quantityPromo,merchant,item])
    await db.query(`INSERT INTO menu_promotions(id,merchant_id,name,kind,value,scope,conditions_text,max_redemptions) VALUES ($1,$2,'Descuento','MONTO',3,'PEDIDO','Tres soles menos',10)`,[orderPromo,merchant])
  })
  after(async () => {
    if (!db) return
    if (order) {
      await db.query('DELETE FROM promo_redemptions WHERE order_id=$1',[order])
      await db.query('DELETE FROM merchant_charges WHERE order_id=$1',[order])
      await db.query('DELETE FROM payments WHERE order_id=$1',[order])
      await db.query('DELETE FROM orders WHERE id=$1',[order])
    }
    await db.query('DELETE FROM menu_promotions WHERE merchant_id=$1',[merchant])
    await db.query('DELETE FROM menu_list_items WHERE list_id=$1',[list])
    await db.query('DELETE FROM merchants WHERE id=$1',[merchant])
    if (group) await db.query('DELETE FROM merchant_groups WHERE id=$1',[group])
    await db.query('DELETE FROM users WHERE id=$1',[user])
    await db.pool.end()
  })
  test('ambas promociones se reflejan sin crear ni reservar; el cobro coincide', async () => {
    const version = (await db.queryOne<{menu_version:number}>('SELECT menu_version FROM merchants WHERE id=$1',[merchant]))!.menu_version
    const input = { merchantId: merchant, paymentMethod:'YAPE', menuVersion:version, items:[{itemId:item,quantity:3}] }
    const preview = await service.previewCheckout(input,user)
    assert.deepEqual(preview,{comida:24,descuento:11,comision:0,total:13,serviceFee:null,lineTotals:[24],promotionApplications:[]})
    assert.equal((await db.queryOne<{n:string}>('SELECT count(*)::text n FROM orders WHERE client_id=$1',[user]))!.n,'0')
    assert.equal((await db.queryOne<{n:string}>('SELECT count(*)::text n FROM promo_redemptions WHERE promotion_id=ANY($1)',[[quantityPromo,orderPromo]]))!.n,'0')
    await assert.rejects(service.checkoutMerchant({...input,expectedFoodTotal:12},user),(e:unknown) => e instanceof service.CheckoutRechazado && e.codigo === 'total_changed')
    assert.equal((await db.queryOne<{n:string}>('SELECT count(*)::text n FROM orders WHERE client_id=$1',[user]))!.n,'0')
    const checkout = await service.checkoutMerchant({...input,expectedFoodTotal:preview.total},user)
    order=checkout.order.id
    assert.equal(checkout.foodTotal, preview.total)
    assert.equal((await db.queryOne<{n:string}>('SELECT count(*)::text n FROM promo_redemptions WHERE order_id=$1',[order]))!.n,'2')
  })
  test('Mercado Pago incorpora la comisión después de aplicar las promociones', async () => {
    await db.query(`UPDATE merchants SET payment_mode='MERCADOPAGO' WHERE id=$1`,[merchant])
    await db.query(`INSERT INTO merchant_payment_accounts (merchant_id,mp_client_id,mp_user_id,public_key,access_token_enc,refresh_token_enc,expires_at,live_mode) VALUES ($1,'test','test','test','test','test',now()+interval '1 day',false)`,[merchant])
    const version = (await db.queryOne<{menu_version:number}>('SELECT menu_version FROM merchants WHERE id=$1',[merchant]))!.menu_version
    const preview = await service.previewCheckout({merchantId:merchant,paymentMethod:'TARJETA',menuVersion:version,items:[{itemId:item,quantity:3}]},user)
    assert.deepEqual(preview,{comida:25.02,descuento:11.47,comision:1.24,total:14.79,serviceFee:{rate:0.0413,fixed:1.18},lineTotals:[25.02],promotionApplications:[]})
  })

  test('la ruta exige sesión y entrega el mismo resumen al cliente', async () => {
    const express = (await import('express')).default
    const route = (await import('../src/routes/merchantOrders')).default
    const { generateToken } = await import('../src/middleware/auth')
    const app = express(); app.use(express.json()); app.use(route)
    const server = app.listen(0, '127.0.0.1')
    await new Promise<void>(resolve => server.once('listening', resolve))
    try {
      const port = (server.address() as { port: number }).port
      const version = (await db.queryOne<{menu_version:number}>('SELECT menu_version FROM merchants WHERE id=$1',[merchant]))!.menu_version
      const body = JSON.stringify({paymentMethod:'YAPE',menuVersion:version,items:[{itemId:item,quantity:3}]})
      const url = `http://127.0.0.1:${port}/merchants/${merchant}/checkout-preview`
      const anonymous = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body})
      assert.equal(anonymous.status,401)
      const token = generateToken({userId:user,email:`${user}@prueba.local`,role:'CLIENT',tokenVersion:0})
      const response = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body})
      assert.equal(response.status,200)
      const result = await response.json() as {total:number}
      assert.equal(result.total,14.79)
    } finally {
      await new Promise<void>((resolve,reject) => server.close(err => err ? reject(err) : resolve()))
    }
  })

})
