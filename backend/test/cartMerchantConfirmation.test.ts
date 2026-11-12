import {setImmediate as nextTurn} from 'node:timers/promises'
import {test,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
const mobile=resolve(import.meta.dirname,'../../mobile')
const requireMobile=createRequire(resolve(mobile,'package.json'))
const ts=requireMobile('typescript')
const middleware=requireMobile('zustand/middleware')
const dialogs:{options:any;resolve:(accepted:boolean)=>void}[]=[]
const mocks:Record<string,unknown>={
 'zustand':requireMobile('zustand'),
 'zustand/middleware':{...middleware,persist:(initializer:any,options:any)=>middleware.persist(initializer,{...options,skipHydration:true})},
 '@react-native-async-storage/async-storage':{getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}},
 './dialogoStore':{confirmar:(options:any)=>new Promise<boolean>(resolve=>dialogs.push({options,resolve}))},
}
const code=ts.transpileModule(readFileSync(resolve(mobile,'src/store/cartStore.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const exports={}
runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in mocks,id);return mocks[id]}})
const {useCartStore:store}=exports as any
const item=(merchantId:string,name='Producto')=>({id:merchantId+'-producto',name,description:'',price:10,options:[],merchantId,menuVersion:1})
beforeEach(()=>{store.getState().clearCart();dialogs.length=0})

test('varios productos del mismo comercio se conservan sin pedir confirmación',async()=>{
 assert.equal(await store.getState().addItem(item('a'),2),true)
 assert.equal(await store.getState().addItem(item('a'),1),true)
 assert.equal(await store.getState().addItem({...item('a','Otro'),id:'otro'},1),true)
 assert.equal(store.getState().items.length,2)
 assert.equal(store.getState().items[0].quantity,3)
 assert.equal(dialogs.length,0)
})
test('cancelar el cambio conserva todos los productos y la versión del menú',async()=>{
 await store.getState().addItem(item('a'),2)
 const previous=store.getState().items
 const pending=store.getState().addItem(item('b','Pizza'),1)
 assert.equal(store.getState().items,previous)
 assert.equal(dialogs[0].options.cancelar,'Conservar carrito')
 dialogs[0].resolve(false)
 assert.equal(await pending,false)
 assert.equal(store.getState().items,previous)
 assert.equal(store.getState().merchantId,'a')
 assert.equal(store.getState().menuVersion,1)
})
test('confirmar reemplaza el carrito por el producto del nuevo comercio',async()=>{
 await store.getState().addItem(item('a'),3)
 const pending=store.getState().addItem({...item('b'),menuVersion:9},2)
 dialogs[0].resolve(true)
 assert.equal(await pending,true)
 assert.equal(store.getState().items.length,1)
 assert.equal(store.getState().items[0].merchantId,'b')
 assert.equal(store.getState().items[0].quantity,2)
 assert.equal(store.getState().menuVersion,9)
})
test('si cambia el carrito con el diálogo abierto, vuelve a pedir consentimiento',async()=>{
 await store.getState().addItem(item('a'),1)
 const pending=store.getState().addItem(item('b'),1)
 store.getState().updateQuantity('a-producto',4)
 dialogs[0].resolve(true)
 await nextTurn()
 assert.equal(dialogs.length,2)
 assert.match(dialogs[1].options.mensaje,/4 productos/)
 dialogs[1].resolve(false)
 assert.equal(await pending,false)
 assert.equal(store.getState().items[0].quantity,4)
 assert.equal(store.getState().merchantId,'a')
})

test('conserva la foto al agregar y aumentar la cantidad del mismo producto',async()=>{
 const photo='http://localhost:3000/merchant-images/merchant_0123456789abcdef0123456789abcdef.jpg'
 await store.getState().addItem({...item('a'),photoUrl:photo},1)
 await store.getState().addItem(item('a'),2)
 assert.equal(store.getState().items[0].photoUrl,photo)
 assert.equal(store.getState().items[0].quantity,3)
})
test('completa fotos de un carrito anterior sin cambiar precios, opciones ni cantidades',async()=>{
 await store.getState().addItem({...item('a'),options:[{groupId:'g',groupName:'Extras',optionId:'o',optionName:'Bebida',priceDelta:4}],note:'Sin hielo'},2)
 const subtotal=store.getState().getSubtotal()
 const previous=store.getState().items[0]
 store.getState().syncItemPhotos('a',{'a-producto':'http://localhost:3000/foto.jpg'})
 const current=store.getState().items[0]
 assert.equal(current.photoUrl,'http://localhost:3000/foto.jpg')
 assert.equal(current.quantity,previous.quantity)
 assert.equal(current.price,previous.price)
 assert.equal(current.options,previous.options)
 assert.equal(current.note,previous.note)
 assert.equal(store.getState().getSubtotal(),subtotal)
 store.getState().syncItemPhotos('b',{'a-producto':'otra-foto'})
 assert.equal(store.getState().items[0],current)
})
