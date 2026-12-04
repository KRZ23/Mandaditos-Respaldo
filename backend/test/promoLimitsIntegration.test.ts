process.env.QUICK_ORDER_REQUIRE_DRIVER = 'false'
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'
import { before, after, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
describe('límites de promoción integrados', { skip: !local && 'Solo base local' }, () => {
  let db: typeof import('../src/db')
  let service: typeof import('../src/services/merchantOrders')
  const merchant = randomUUID(), user = randomUUID(), otroUsuario = randomUUID(), item = randomUUID(), category = randomUUID()
  const quantityPromo = randomUUID(), orderPromo = randomUUID()
  let group = '', list = '', order = ''
  before(async () => {
    db = await import('../src/db')
    service = await import('../src/services/merchantOrders')
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'test','Prueba','Vista','CLIENT')`, [user, `${user}@prueba.local`])
    await db.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role) VALUES ($1,$2,'test','Otro','Cliente','CLIENT')`, [otroUsuario, `${otroUsuario}@prueba.local`])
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
    await limpiar()
    await db.query('DELETE FROM menu_promotions WHERE merchant_id=$1',[merchant])
    await db.query('DELETE FROM menu_list_items WHERE list_id=$1',[list])
    await db.query('DELETE FROM merchants WHERE id=$1',[merchant])
    if (group) await db.query('DELETE FROM merchant_groups WHERE id=$1',[group])
    await db.query('DELETE FROM users WHERE id=ANY($1)',[[user,otroUsuario]])
    await db.pool.end()
  })

  async function limpiar() {
    const ids=(await db.query<{id:string}>('SELECT id FROM orders WHERE client_id=ANY($1)',[[user,otroUsuario]])).map(o=>o.id)
    if (!ids.length) return
    await db.query('DELETE FROM promo_redemptions WHERE order_id=ANY($1)',[ids])
    await db.query('DELETE FROM merchant_charges WHERE order_id=ANY($1)',[ids])
    await db.query('DELETE FROM payments WHERE order_id=ANY($1)',[ids])
    await db.query('DELETE FROM orders WHERE id=ANY($1)',[ids])
  }
  async function input(quantity=4, split=false) {
    const version=(await db.queryOne<{menu_version:number}>('SELECT menu_version FROM merchants WHERE id=$1',[merchant]))!.menu_version
    return {merchantId:merchant,paymentMethod:'YAPE',menuVersion:version,items:split?Array.from({length:quantity},(_,i)=>({itemId:item,quantity:1,note:String(i)})):[{itemId:item,quantity}]}
  }
  beforeEach(async()=>{
    await limpiar()
    await db.query("UPDATE merchants SET payment_mode='QR_MANUAL' WHERE id=$1",[merchant])
    await db.query('UPDATE menu_promotions SET is_active=false WHERE id=$1',[orderPromo])
    await db.query("UPDATE menu_promotions SET redemption_mode='APPLICATIONS',max_per_order=1,max_per_customer=1,max_redemptions=20,buy_qty=2,pay_qty=1 WHERE id=$1",[quantityPromo])
  })
  test('cuatro unidades: paga tres, el límite se comparte entre líneas',async()=>{
    for(const split of [false,true]) {
      const p=await service.previewCheckout(await input(4,split),user)
      assert.equal(p.total,24);assert.equal(p.descuento,8)
    }
  })
  test('una unidad no reserva ni consume cupo',async()=>{
    const r=await service.checkoutMerchant(await input(1),user)
    assert.equal(r.foodTotal,8)
    assert.equal((await db.query('SELECT * FROM promo_redemptions WHERE order_id=$1',[r.order.id])).length,0)
  })
  test('dos pedidos simultáneos no eluden el límite del cliente',async()=>{
    const data={...await input(2),expectedFoodTotal:8}
    const results=await Promise.allSettled([service.checkoutMerchant(data,user),service.checkoutMerchant(data,user)])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    const failed=results.find(r=>r.status==='rejected') as PromiseRejectedResult
    assert.equal(failed.reason.codigo,'total_changed')
    assert.equal((await service.previewCheckout(await input(2),user)).total,16)
  })
  test('dos clientes compiten por el último cupo global: solo uno lo reserva',async()=>{
    await db.query('UPDATE menu_promotions SET max_redemptions=1 WHERE id=$1',[quantityPromo])
    const data={...await input(2),expectedFoodTotal:8}
    const results=await Promise.allSettled([service.checkoutMerchant(data,user),service.checkoutMerchant(data,otroUsuario)])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    const failed=results.find(r=>r.status==='rejected') as PromiseRejectedResult
    assert.equal(failed.reason.codigo,'total_changed')
    assert.equal((await db.queryOne<{n:number}>('SELECT SUM(uses)::int n FROM promo_usage WHERE promotion_id=$1',[quantityPromo]))!.n,1)
  })
  test('se consumen dos aplicaciones con dos pares y se respeta cupo global',async()=>{
    await db.query('UPDATE menu_promotions SET max_per_order=NULL,max_per_customer=NULL,max_redemptions=2 WHERE id=$1',[quantityPromo])
    const r=await service.checkoutMerchant(await input(4),user)
    assert.equal(r.foodTotal,16)
    assert.equal((await db.queryOne<{uses:number}>('SELECT uses FROM promo_redemptions WHERE order_id=$1',[r.order.id]))!.uses,2)
    assert.equal((await service.previewCheckout(await input(2),user)).total,16)
  })
  test('cancelar sin pagar libera; reembolsar un pago no devuelve el beneficio',async()=>{
    const r=await service.checkoutMerchant(await input(2),user)
    await db.query("UPDATE orders SET status='CANCELLED' WHERE id=$1",[r.order.id])
    assert.equal((await service.previewCheckout(await input(2),user)).total,8)
    await db.query("UPDATE merchant_charges SET paid_at=now(),status='REFUNDED' WHERE order_id=$1",[r.order.id])
    assert.equal((await service.previewCheckout(await input(2),user)).total,16)
  })
  test('al vencer libera exactamente los usos y restaura el precio sin modificar el precio base',async()=>{
    const r=await service.checkoutMerchant(await input(4),user)
    await db.query("UPDATE orders SET promo_pay_deadline=now()-interval '1 hour' WHERE id=$1",[r.order.id])
    const {quitarPromoVencida,restaurarPromo}=await import('../src/services/promoPlazo')
    assert.equal((await quitarPromoVencida(r.order.id))?.amount,32)
    assert.equal((await service.previewCheckout(await input(2),user)).total,8)
    assert.equal(await restaurarPromo(r.order.id,24),true)
    assert.equal(await restaurarPromo(r.order.id,24),false)
    assert.equal((await db.queryOne<{uses:number}>('SELECT uses FROM promo_usage WHERE order_id=$1',[r.order.id]))!.uses,1)
  })
  test('un intento MP iniciado conserva su cupo hasta resolver el pago',async()=>{
    const r=await service.checkoutMerchant(await input(2),user)
    await db.query("UPDATE merchant_charges SET provider='MERCADOPAGO' WHERE order_id=$1",[r.order.id])
    await db.query("UPDATE orders SET promo_pay_deadline=now()-interval '2 hours',promo_pay_started_at=now()-interval '2 hours' WHERE id=$1",[r.order.id])
    const {quitarPromoVencida}=await import('../src/services/promoPlazo')
    assert.equal(await quitarPromoVencida(r.order.id),null)
    assert.equal((await service.previewCheckout(await input(2),user)).total,16)
  })
})
