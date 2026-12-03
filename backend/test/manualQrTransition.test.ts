import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import {setImmediate as nextTurn} from 'node:timers/promises'
const mobile=resolve(import.meta.dirname,'../../mobile')
const ts=createRequire(resolve(mobile,'package.json'))('typescript')
const source=readFileSync(resolve(mobile,'src/components/PagoQrManual.tsx'),'utf8')
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText
function render() {
 const effects:{run:()=>any;deps:any[]}[]=[],timers:{run:()=>any;ms:number}[]=[],states:any[]=[],success:string[]=[],events=new Map<string,Function>(),app=new Map<string,Function>()
 let status:any={paymentStatus:'pending'},stateIndex=0,reads=0,configs=0
 const react={createElement:()=>null,useCallback:(fn:Function)=>fn,useEffect:(run:()=>any,deps:any[])=>effects.push({run,deps}),useRef:(value:any)=>({current:value}),
  useState:(initial:any)=>{const index=stateIndex++;return [index===0?'pagar':initial,(value:any)=>{if(index===0)states.push(value)}]}}
 const values=new Proxy({},{get:()=>12})
 const socket={connected:true,on:(name:string,fn:Function)=>events.set(name,fn),off:(name:string)=>events.delete(name),emit:()=>{}}
 const mocks:Record<string,any>={react,'react-native':{StyleSheet:{create:(s:any)=>s},AppState:{addEventListener:(name:string,fn:Function)=>{app.set(name,fn);return{remove:()=>app.delete(name)}}}},
  '@expo/vector-icons':{},'../store/elegirImagenStore':{},'expo-clipboard':{},'expo-file-system':{},'../theme/colors':{Colors:values},
  '../theme/claymorphism':{typography:{},spacing:values,radius:values},'../config/api':{API_BASE_URL:'http://local'},'../store/feedbackStore':{},
  '../hooks/useMercadoPago':{mensajeDeErrorDePago:()=> 'Error'},'../hooks/usePromoPlazo':{usePromoPlazo:()=>({monto:null,sincronizar:()=>{}})},
  './PromoPlazoBanner':{},'../utils':{formatCurrency:(n:number)=>`S/ ${n.toFixed(2)}`},'../ws/trackingSocket':{getTrackingSocket:()=>socket},
  '../services':{apiService:{get:async(path:string)=>{if(path.endsWith('/status')){reads++;return await status}configs++;throw Error('El QR ya no admite abrirse')}}},
 }
 const exports:any={}
 runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in mocks,id);return mocks[id]},
   setInterval:(run:()=>any,ms:number)=>{const timer={run,ms};timers.push(timer);return timer},clearInterval:()=>{}})
 exports.PagoQrManual({orderId:'demo-order',onSuccess:(id:string)=>success.push(id)})
 const monitor=effects.find(e=>e.deps?.[0]==='pagar' && e.deps.length===4)!
 assert.ok(monitor,'Debe observar el pago incluso con el QR visible')
 return{effects,timers,states,success,events,app,monitor,setStatus:(value:any)=>{status=value},counts:()=>({reads,configs})}
}
test('detecta el pago confirmado mientras todavía se muestra el QR, una sola vez',async()=>{
 const h=render(),cleanup=h.monitor.run();await nextTurn()
 h.setStatus({paymentStatus:'paid'});await h.timers.find(t=>t.ms===5000)!.run()
 assert.deepEqual(h.success,['demo-order'])
 await h.timers.find(t=>t.ms===5000)!.run();assert.equal(h.success.length,1);cleanup()
})
test('detecta una captura enviada desde otro montaje y pasa a esperar al comercio',async()=>{
 const h=render();h.setStatus({paymentStatus:'awaiting_confirmation',payment:{confirmDeadline:'2026-11-11T10:00:00Z'}})
 const cleanup=h.monitor.run();await nextTurn()
 assert.ok(h.states.includes('esperando'));assert.equal(h.success.length,0);cleanup()
})
test('al volver a primer plano vuelve a comprobar el pago',async()=>{
 const h=render(),cleanup=h.monitor.run();await nextTurn()
 h.setStatus({paymentStatus:'paid'});h.app.get('change')!('active');await nextTurn()
 assert.deepEqual(h.success,['demo-order']);cleanup()
})
test('un pedido ya pagado avanza aunque ya no pueda abrirse la configuración del QR',async()=>{
 const h=render();h.setStatus({paymentStatus:'paid'})
 h.effects.find(e=>e.deps?.[0]==='demo-order')!.run();await nextTurn()
 assert.deepEqual(h.success,['demo-order']);assert.equal(h.counts().configs,0)
})
test('una respuesta que llega tras desmontar no navega',async()=>{
 const h=render();let resolvePayment!:(value:any)=>void
 h.setStatus(new Promise(r=>{resolvePayment=r}))
 const cleanup=h.monitor.run();cleanup();resolvePayment({paymentStatus:'paid'});await nextTurn()
 assert.equal(h.success.length,0)
})
