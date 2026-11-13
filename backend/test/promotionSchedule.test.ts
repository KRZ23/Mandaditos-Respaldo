import {before,after,describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const local=/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL??'')
describe('vigencia y tipos de promoción', {skip:!local&&'Solo base local'},()=>{
  let db:typeof import('../src/db')
  let pricing:typeof import('../src/services/menuPricing')
  const merchant=randomUUID(),item=randomUUID(),category=randomUUID(),active=randomUUID()
  let group=''
  const start=new Date(Date.now()-60_000).toISOString(),end=new Date(Date.now()+60*60_000).toISOString()
  before(async()=>{
    db=await import('../src/db');pricing=await import('../src/services/menuPricing')
    await db.query(`INSERT INTO merchants(id,name,address,lat,lng) VALUES ($1,'Prueba horarios promo','Prueba',-5.088,-81.114)`,[merchant])
    group=(await db.queryOne<{group_id:string}>('SELECT group_id FROM merchants WHERE id=$1',[merchant]))!.group_id
    const today=Number((await db.queryOne<{day:number}>(`SELECT EXTRACT(DOW FROM now() AT TIME ZONE 'America/Lima')::int AS day`))!.day)
    for(const [id,name,starts,ends,days] of [
      [active,'Activa',start,end,[today]],
      [randomUUID(),'Futura',new Date(Date.now()+60*60_000).toISOString(),null,[today]],
      [randomUUID(),'Vencida',null,new Date(Date.now()-60_000).toISOString(),[today]],
      [randomUUID(),'Otro día',start,end,[(today+1)%7]],
    ] as const) await db.query(`INSERT INTO menu_promotions(id,merchant_id,name,kind,value,scope,target_id,conditions_text,starts_at,ends_at,weekdays)
      VALUES($1,$2,$3,'PORCENTAJE',20,'ITEM',$4,'Solo prueba',$5,$6,$7)`,[id,merchant,name,item,starts,ends,days])
  })
  after(async()=>{
    if(!db)return
    await db.query('DELETE FROM merchants WHERE id=$1',[merchant])
    if(group)await db.query('DELETE FROM merchant_groups WHERE id=$1',[group])
    await db.pool.end()
  })
  test('solo publica la vigente y conserva fechas y días para explicarla',async()=>{
    const promos=await pricing.promosVigentes(merchant)
    assert.equal(promos.length,1);assert.equal(promos[0].id,active)
    const priced=pricing.aplicarPromo(100,category,item,promos)
    assert.equal(priced.unitPrice,80)
    assert.equal(new Date(priced.promo!.startsAt!).toISOString(),start)
    assert.equal(new Date(priced.promo!.endsAt!).toISOString(),end)
    assert.deepEqual(priced.promo!.weekdays,promos[0].weekdays)
    assert.equal(priced.promo!.scope,'ITEM');assert.equal(priced.promo!.value,20)
  })
  test('mantiene los cálculos para porcentaje, monto, precio fijo y cantidad',async()=>{
    const [base]=await pricing.promosVigentes(merchant)
    for(const [kind,value,expected] of [['PORCENTAJE',20,80],['MONTO',15,85],['PRECIO_FIJO',49.9,49.9]] as const){
      const result=pricing.aplicarPromo(100,category,item,[{...base,kind,value}])
      assert.equal(result.unitPrice,expected)
    }
    const quantity=pricing.aplicarPromo(100,category,item,[{...base,kind:'CANTIDAD',value:null,buyQty:3,payQty:2}])
    assert.equal(quantity.unitPrice,100);assert.equal(quantity.promo?.buyQty,3);assert.equal(quantity.promo?.payQty,2)
  })
})
