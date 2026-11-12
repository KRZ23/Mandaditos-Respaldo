import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
const mobile=resolve(import.meta.dirname,'../../mobile'),ts=createRequire(resolve(mobile,'package.json'))('typescript')
const progress:any={}
runInNewContext(ts.transpileModule(readFileSync(resolve(mobile,'src/config/deliveryProgress.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:progress})
const exports:any={}
runInNewContext(ts.transpileModule(readFileSync(resolve(mobile,'src/utils/courierStages.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:(id:string)=>{assert.equal(id,'../config/deliveryProgress');return progress}})
const {courierStages}=exports
const base={status:'PREPARING',merchantStatus:'PREPARING',paymentStatus:'paid',courierDeliveryPending:true}
test('cocina no anuncia búsqueda ni pide dirección antes de estar listo',()=>{
 const stages=courierStages(base)
 assert.equal(stages.kitchen[1].state,'current');assert.equal(stages.canConfirmDestination,false)
 assert.ok(stages.delivery.every((s:any)=>s.state==='pending'))
})
test('listo pide destino y oferta; aún no busca repartidor',()=>{
 const stages=courierStages({...base,merchantStatus:'READY'})
 assert.equal(stages.kitchen[2].state,'current');assert.equal(stages.delivery[0].state,'current');assert.equal(stages.canConfirmDestination,true)
 assert.equal(courierStages({...base,merchantStatus:'READY',paymentStatus:'pending'}).canConfirmDestination,false)
})
test('confirmar destino abre negociación; cocina lista se conserva por separado',()=>{
 const stages=courierStages({...base,merchantStatus:'READY',courierDeliveryPending:false,status:'PENDING_ASSIGNMENT'})
 assert.equal(stages.kitchen[2].state,'current');assert.equal(stages.delivery[1].state,'current');assert.equal(stages.canConfirmDestination,false)
})
test('llegar a recoger no se anuncia como ir a entregar',()=>{
 const stages=courierStages({...base,merchantStatus:'READY',courierDeliveryPending:false,status:'PICKED_UP'})
 assert.equal(stages.delivery[3].state,'current');assert.equal(stages.delivery[4].state,'pending')
 const enRuta=courierStages({...base,merchantStatus:'PICKED_UP',courierDeliveryPending:false,status:'IN_TRANSIT'})
 assert.equal(enRuta.kitchen.length,3);assert.ok(enRuta.kitchen.every((step:any)=>step.state==='done'));assert.equal(enRuta.delivery[4].state,'current')
})

test('el reparto usa exactamente los estados y pasos de Mandaditos',()=>{
 for(const [status,expected] of [['ASSIGNED','ASSIGNED'],['PICKED_UP','ARRIVED_TO_PICKUP'],['IN_TRANSIT','IN_TRANSIT'],['DELIVERED','DELIVERED'],['COMPLETED_CONFIRMED','DELIVERED']]){
  const result=courierStages({...base,status,courierDeliveryPending:false,merchantStatus:'READY'})
  assert.equal(result.deliveryStatus,expected)
  assert.deepEqual(Array.from(result.delivery.slice(2),(s:any)=>s.label),Array.from(progress.DELIVERY_STEPS,(s:any)=>s.label))
 }
 assert.equal(courierStages({...base,status:'IN_TRANSIT',driverAtDropoff:true,courierDeliveryPending:false}).deliveryStatus,'ARRIVED_TO_DROPOFF')
 assert.equal(courierStages(base).deliveryStatus,null)
})

test('plan 93: un pedido rápido no muestra "En preparación" y pide destino al pagarse',()=>{
 const rapido=courierStages({...base,quickOrder:true,merchantStatus:'READY'})
 assert.deepEqual(Array.from(rapido.kitchen,(s:any)=>s.label),['Confirmación del pago','Listo para recoger'])
 assert.equal(rapido.kitchen[1].state,'current');assert.equal(rapido.canConfirmDestination,true)
 const sinPagar=courierStages({...base,quickOrder:true,paymentStatus:'pending'})
 assert.equal(sinPagar.kitchen[0].state,'current')
 const entregado=courierStages({...base,quickOrder:true,merchantStatus:'PICKED_UP',courierDeliveryPending:false,status:'IN_TRANSIT'})
 assert.ok(entregado.kitchen.every((s:any)=>s.state==='done'))
})
