import { before, after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const local=/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL??'')
describe('descubrimiento de productos Courier', {skip:!local && 'Solo base local'},()=>{
  let db: typeof import('../src/db')
  let discovery: typeof import('../src/services/courierDiscovery').courierDiscovery
  const merchant=randomUUID(), item=randomUUID(), promo=randomUUID(), cat=randomUUID()
  let group='', list=''
  before(async()=>{
    db=await import('../src/db')
    discovery=(await import('../src/services/courierDiscovery')).courierDiscovery
    await db.query(`INSERT INTO merchants (id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,
      close_margin_minutes,delivery_radius_km,payment_mode,payment_qr_file_name)
      VALUES ($1,'Prueba discovery','RESTAURANTE','Prueba',-5.088,-81.114,'ACTIVE',true,1,0,2,'QR_MANUAL','demo.png')`,[merchant])
    group=(await db.queryOne<{group_id:string}>('SELECT group_id FROM merchants WHERE id=$1',[merchant]))!.group_id
    list=(await db.queryOne<{list_id:string}>('SELECT list_id FROM merchant_menu_lists WHERE merchant_id=$1',[merchant]))!.list_id
    await db.query(`INSERT INTO merchant_hours (merchant_id,weekday,opens_at,closes_at)
      SELECT $1,d,'00:00','23:59:59.999999' FROM generate_series(0,6) d`,[merchant])
    await db.query(`INSERT INTO menu_categories(id,merchant_id,list_id,name) VALUES ($1,$2,$3,'Platos')`,[cat,merchant,list])
    await db.query(`INSERT INTO menu_items(id,merchant_id,group_id,name,price) VALUES ($1,$2,$3,'Plato de prueba',20)`,[item,merchant,group])
    await db.query('INSERT INTO menu_list_items(list_id,item_id,category_id) VALUES ($1,$2,$3)',[list,item,cat])
    await db.query(`INSERT INTO menu_promotions(id,merchant_id,name,kind,value,scope,target_id,conditions_text)
      VALUES ($1,$2,'20% prueba','PORCENTAJE',20,'CATEGORIA',$3,'Prueba')`,[promo,merchant,cat])
  })
  after(async()=>{
    if(!db)return
    if(list)await db.query('DELETE FROM menu_list_items WHERE list_id=$1',[list])
    await db.query('DELETE FROM merchants WHERE id=$1',[merchant])
    if(group)await db.query('DELETE FROM merchant_groups WHERE id=$1',[group])
    await db.pool.end()
  })
  const find=async()=> (await discovery(-5.088,-81.114)).products.find(p=>p.id===item)
  test('usa la promoción de la categoría y el precio de la carta',async()=>{
    const product=await find()
    assert.ok(product);assert.equal(product.price,16);assert.equal(product.listPrice,20)
    assert.equal(product.merchantId,merchant)
    const offer=(await discovery(-5.088,-81.114)).promotions.find(p=>p.id===promo)
    assert.equal(offer?.targetId,cat)
  })
  test('excluye productos agotados y ocultos',async()=>{
    await db.query('INSERT INTO menu_item_local_overrides(merchant_id,item_id,sold_out) VALUES ($1,$2,true)',[merchant,item])
    assert.equal(await find(),undefined)
    await db.query('UPDATE menu_item_local_overrides SET sold_out=false,is_hidden=true WHERE merchant_id=$1 AND item_id=$2',[merchant,item])
    assert.equal(await find(),undefined)
    await db.query('DELETE FROM menu_item_local_overrides WHERE merchant_id=$1 AND item_id=$2',[merchant,item])
  })
  test('respeta cierre, cobertura y horario propio del producto',async()=>{
    await db.query('UPDATE merchants SET is_open=false WHERE id=$1',[merchant])
    assert.equal(await find(),undefined)
    await db.query('UPDATE merchants SET is_open=true WHERE id=$1',[merchant])
    assert.ok(!(await discovery(0,0)).products.some(p=>p.id===item))
    const hour=await db.queryOne<{time:string}>(`SELECT to_char(now() AT TIME ZONE 'America/Lima','HH24:MI:SS') AS time`)
    const starts=hour!.time<'12:00'?'22:00':'01:00'
    const ends=hour!.time<'12:00'?'22:01':'01:01'
    await db.query('UPDATE menu_items SET sale_starts_at=$2,sale_ends_at=$3 WHERE id=$1',[item,starts,ends])
    assert.equal(await find(),undefined)
  })
})
