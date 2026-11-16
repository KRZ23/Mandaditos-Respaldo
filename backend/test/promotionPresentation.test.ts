import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
const mobile=resolve(import.meta.dirname,'../../mobile')
const ts=createRequire(resolve(mobile,'package.json'))('typescript')
function load(path:string){
  const code=ts.transpileModule(readFileSync(resolve(mobile,'src',path),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const exports={}
  runInNewContext(code,{exports,Intl,Date,require:(id:string)=>{if(id==='./promotionNavigation')return{aplicaciones:(n:number)=>`${n} ${n===1?'aplicación':'aplicaciones'}`};assert.equal(id,'./index');return{formatCurrency:(n:number)=>`S/ ${n.toFixed(2)}`}}})
  return exports as any
}
const {promotionDetails}=load('utils/promotionDetails.ts')
const base={id:'demo',name:'20% de descuento',kind:'PORCENTAJE',value:20,scope:'CATEGORIA',weekdays:[1,3],startsAt:'2026-11-11T23:00:00Z',endsAt:'2026-11-12T02:00:00Z',conditionsText:'No acumulable'}
test('la ficha explica tipo, alcance, días y hora peruana',()=>{
  const result=promotionDetails(base,10)
  assert.equal(result.type,'20% de descuento')
  const rows=Object.fromEntries(result.rows.map((r:any)=>[r.label,r.value]))
  assert.equal(rows.Días,'lunes, miércoles')
  assert.match(rows['Aplica a'],/categoría/)
  assert.match(rows.Desde,/06:00|6:00/)
  assert.match(rows.Hasta,/09:00|9:00/)
})
test('no inventa vigencias ni precios cuando faltan datos',()=>{
  const result=promotionDetails({...base,kind:'PRECIO_FIJO',value:undefined,startsAt:null,endsAt:null,weekdays:null},0)
  assert.equal(result.type,'Precio especial del comercio')
  assert.ok(result.rows.some((r:any)=>r.label==='Vigencia'&&r.value.includes('activa')))
  assert.equal(result.hasDates,false)
})
// 2026-11-15: todos los tipos entran al inicio y ninguno va antes por ser de
// ese tipo; el orden lo da la distancia.
test('el inicio de Courier muestra todos los tipos sin preferencia',()=>{
  const {inCourierFocus,courierPriority}=load('utils/courierFocus.ts')
  for(const kind of ['RESTAURANTE','OTRO','BODEGA','LICORERIA','FARMACIA']){
    assert.equal(inCourierFocus(kind),true)
    assert.equal(courierPriority(kind),courierPriority('RESTAURANTE'))
  }
  assert.equal(inCourierFocus('DESCONOCIDO'),false)
})
