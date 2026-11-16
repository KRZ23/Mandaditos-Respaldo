import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limitarPromocion } from '../src/services/promoLimits'
const promo = {kind:'CANTIDAD',buyQty:2,payQty:1,maxPerOrder:1,remainingTotal:20,remainingCustomer:1}
test('2x1 limitado: 1 a 5 unidades',()=> {
 for(const [quantity,expected] of [[1,18],[2,18],[3,36],[4,54],[5,72]]) {
  const result=limitarPromocion([{itemId:'a',quantity,base:18,discounted:18,options:0}],promo)
  assert.equal(result.totals[0],expected)
  assert.equal(result.uses,quantity<2?0:1)
 }
})
test('dividir líneas no reinicia el límite ni pierde el par',()=>{
 const result=limitarPromocion(Array.from({length:4},()=>({itemId:'a',quantity:1,base:18,discounted:18,options:0})),promo)
 assert.equal(result.totals.reduce((a,b)=>a+b),54);assert.equal(result.uses,1)
})
test('sin saldo por cliente no hay descuento; sin tope puede usar dos pares',()=>{
 const lines=[{itemId:'a',quantity:4,base:18,discounted:18,options:0}]
 assert.equal(limitarPromocion(lines,{...promo,remainingCustomer:0}).totals[0],72)
 assert.equal(limitarPromocion(lines,{...promo,maxPerOrder:null,remainingCustomer:2}).totals[0],36)
})
test('porcentaje cuenta unidades y comparte el tope entre productos de categoría',()=>{
 const result=limitarPromocion([{itemId:'a',quantity:2,base:10,discounted:8,options:0},{itemId:'b',quantity:2,base:20,discounted:16,options:0}],{...promo,kind:'PORCENTAJE'})
 assert.equal(result.uses,1);assert.equal(result.totals.reduce((a,b)=>a+b),56)
})
