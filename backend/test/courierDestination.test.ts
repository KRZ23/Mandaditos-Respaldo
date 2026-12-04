// Estas pruebas no dependen de que haya repartidores en línea en la base local.
process.env.QUICK_ORDER_REQUIRE_DRIVER ??= 'false'

import {before,after,describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Server} from 'socket.io'
import {createServer} from 'node:http'
import express from 'express'
const local=/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL??'')
describe('Courier: comida, destino y negociación de Mandaditos',{skip:!local&&'Solo base local'},()=>{
  let db:typeof import('../src/db'), kitchen:typeof import('../src/services/merchantOrders'), bids:typeof import('../src/services/bids')
  let confirm:typeof import('../src/services/courierDestination').confirmCourierDestination
  let visible:typeof import('../src/config/merchants').sqlVisibleParaFlota
  const merchant=randomUUID(),client=randomUUID(),driver=randomUUID(),item=randomUUID(),category=randomUUID()
  let group='',list='',orderId=''
  const orders:string[]=[]
  const app=express(),server=createServer(app),io=new Server(server)
  let base='',clientToken=''
  const destination={deliveryAddress:'Destino de prueba, Paita',deliveryLat:-5.09,deliveryLng:-81.115,deliveryFee:4.5}
  const order=async()=>await db.queryOne<any>('SELECT * FROM orders WHERE id=$1',[orderId])
  const canSee=async()=>!!await db.queryOne(`SELECT id FROM orders o WHERE id=$1 AND o.status='PENDING_ASSIGNMENT' AND ${visible('o')}`,[orderId])
  before(async()=>{
    db=await import('../src/db');kitchen=await import('../src/services/merchantOrders');bids=await import('../src/services/bids')
    confirm=(await import('../src/services/courierDestination')).confirmCourierDestination
    visible=(await import('../src/config/merchants')).sqlVisibleParaFlota
    ;(await import('../src/ws/io')).setIo(io)
    for(const [id,role] of [[client,'CLIENT'],[driver,'DRIVER']])await db.query(`INSERT INTO users(id,email,password_hash,first_name,last_name,role)
      VALUES($1,$2,'test','Prueba','Courier',$3)`,[id,`${id}@prueba.local`,role])
    await db.query(`INSERT INTO merchants(id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,close_margin_minutes,delivery_radius_km,payment_mode,payment_qr_file_name,immediate_dispatch)
      VALUES($1,'Prueba cocina diferida','RESTAURANTE','Recojo fijo prueba',-5.088,-81.114,'ACTIVE',true,1,0,5,'QR_MANUAL','demo.png',true)`,[merchant])
    const m=await db.queryOne<{group_id:string}>('SELECT group_id FROM merchants WHERE id=$1',[merchant]);group=m!.group_id
    list=(await db.queryOne<{list_id:string}>('SELECT list_id FROM merchant_menu_lists WHERE merchant_id=$1',[merchant]))!.list_id
    await db.query(`INSERT INTO merchant_hours(merchant_id,weekday,opens_at,closes_at) SELECT $1,d,'00:00','23:59:59.999999' FROM generate_series(0,6)d`,[merchant])
    await db.query(`INSERT INTO menu_categories(id,merchant_id,list_id,name)VALUES($1,$2,$3,'Platos')`,[category,merchant,list])
    await db.query(`INSERT INTO menu_items(id,merchant_id,group_id,name,price)VALUES($1,$2,$3,'Plato de prueba',20)`,[item,merchant,group])
    await db.query('INSERT INTO menu_list_items(list_id,item_id,category_id)VALUES($1,$2,$3)',[list,item,category])
    await db.query(`INSERT INTO driver_gps_track(driver_id,is_online,last_lat,last_lng,updated_at)VALUES($1,true,-5.088,-81.114,now())`,[driver])
    app.use((await import('../src/routes/orders')).default)
    clientToken=(await import('../src/middleware/auth')).generateToken({userId:client,email:`${client}@prueba.local`,role:'CLIENT',tokenVersion:0})
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
    base=`http://127.0.0.1:${(server.address() as {port:number}).port}`
  })
  after(async()=>{
    if(!db)return
    for(const id of orders){
      await db.query('DELETE FROM deliveries WHERE order_id=$1',[id])
      await db.query('DELETE FROM merchant_charges WHERE order_id=$1',[id])
      await db.query('DELETE FROM payments WHERE order_id=$1',[id])
      await db.query('DELETE FROM orders WHERE id=$1',[id])
    }
    if(list)await db.query('DELETE FROM menu_list_items WHERE list_id=$1',[list])
    await db.query('DELETE FROM merchants WHERE id=$1',[merchant])
    if(group)await db.query('DELETE FROM merchant_groups WHERE id=$1',[group])
    await db.query('DELETE FROM driver_gps_track WHERE driver_id=$1',[driver])
    await db.query('DELETE FROM users WHERE id=ANY($1)',[[client,driver]])
    await io.close();await db.pool.end()
  })
  async function checkout(extra={}){
    const m=await db.queryOne<{menu_version:number}>('SELECT menu_version FROM merchants WHERE id=$1',[merchant])
    const result=await kitchen.checkoutMerchant({merchantId:merchant,paymentMethod:'YAPE',menuVersion:m!.menu_version,items:[{itemId:item,quantity:1}],...extra},client)
    orders.push(result.order.id)
    return result
  }
  test('paga solo comida sin pedir dirección y sin publicar, incluso con despacho inmediato',async()=>{
    const result=await checkout();orderId=result.order.id
    assert.equal(result.foodTotal,20)
    assert.equal(result.order.courier_delivery_pending,true)
    assert.equal(result.order.status,'PREPARING')
    assert.equal(result.order.delivery_lat,null);assert.equal(result.order.delivery_address,null)
    assert.equal(result.order.pickup_address,'Recojo fijo prueba')
    assert.equal(result.order.item_description,'1x Plato de prueba')
    assert.equal(await canSee(),false)
    assert.deepEqual(await bids.placeBid(orderId,driver,4.5),{ok:false,error:'order_gone'})
    await assert.rejects(confirm(orderId,client,destination),{codigo:'no_listo'})
  })
  test('pagar no publica mientras sigue en preparación',async()=>{
    await db.query("UPDATE orders SET payment_status='paid' WHERE id=$1",[orderId])
    assert.equal(await canSee(),false)
    await assert.rejects(confirm(orderId,client,destination),{codigo:'no_listo'})
  })
  test('listo avisa al cliente pero espera su destino y su precio',async()=>{
    assert.equal((await kitchen.marcarListo(merchant,orderId,client)).ok,true)
    const o=await order();assert.equal(o.status,'PREPARING');assert.equal(o.courier_delivery_pending,true)
    assert.equal(await canSee(),false)
    const response=await fetch(`${base}/orders/${orderId}`,{headers:{Authorization:`Bearer ${clientToken}`}})
    assert.equal(response.status,200)
    const view=await response.json()
    assert.equal(view.merchantStatus,'READY','La vista necesita cocina READY aunque el reparto siga sin publicarse')
    assert.equal(view.courierDeliveryPending,true);assert.equal(view.status,'PREPARING')
    assert.deepEqual(await bids.placeBid(orderId,driver,4.5),{ok:false,error:'order_gone'})
    await assert.rejects(confirm(orderId,driver,destination),{codigo:'no_encontrado'})
    await assert.rejects(confirm(orderId,client,{...destination,deliveryLat:0,deliveryLng:0}),{codigo:'fuera_de_radio'})
    await assert.rejects(confirm(orderId,client,{...destination,deliveryFee:2}),{codigo:'tarifa_invalida'})
  })
  test('confirmar publica el MISMO pedido al precio del cliente y conserva la comida',async()=>{
    await confirm(orderId,client,destination)
    const o=await order();assert.equal(o.id,orderId);assert.equal(o.status,'PENDING_ASSIGNMENT');assert.equal(o.courier_delivery_pending,false)
    assert.equal(o.delivery_address,destination.deliveryAddress);assert.equal(Number(o.delivery_fee),4.5)
    assert.equal(o.pickup_address,'Recojo fijo prueba');assert.equal(o.item_description,'1x Plato de prueba')
    assert.equal(await canSee(),true)
    assert.equal(Number((await db.queryOne<any>('SELECT total_amount FROM payments WHERE order_id=$1',[orderId])).total_amount),4.5)
    assert.equal(Number((await db.queryOne<any>('SELECT charged_amount FROM merchant_charges WHERE order_id=$1',[orderId])).charged_amount),20)
    assert.equal((await confirm(orderId,client,{...destination,deliveryFee:8})).alreadyConfirmed,true)
    assert.equal(Number((await order()).delivery_fee),4.5)
  })
  test('el repartidor contraoferta y solo se asigna cuando el cliente elige: servicios originales',async()=>{
    const proposal=await bids.placeBid(orderId,driver,5.5)
    assert.equal(proposal.ok,true);if(!proposal.ok)return
    assert.equal(proposal.bid.amount,5.5);assert.equal(proposal.bid.publishedFee,4.5)
    assert.equal((await order()).status,'PENDING_ASSIGNMENT')
    assert.equal((await bids.acceptBid(orderId,proposal.bid.id)).ok,true)
    assert.equal((await order()).status,'ASSIGNED');assert.equal(Number((await order()).delivery_fee),5.5)
    const d=await db.queryOne<any>('SELECT driver_id FROM deliveries WHERE order_id=$1',[orderId]);assert.equal(d.driver_id,driver)
    assert.equal(Number((await db.queryOne<any>('SELECT charged_amount FROM merchant_charges WHERE order_id=$1',[orderId])).charged_amount),20)
  })
  test('pedidos anteriores con destino mantienen compatibilidad',async()=>{
    const result=await checkout(destination)
    assert.equal(result.order.status,'PENDING_ASSIGNMENT');assert.equal(result.order.courier_delivery_pending,false)
    assert.equal(result.order.delivery_address,destination.deliveryAddress)
  })
})
