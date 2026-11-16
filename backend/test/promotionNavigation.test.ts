import { test } from 'node:test'
import assert from 'node:assert/strict'
import { destinoPromocion, productosPromocion, cantidadInicialPromocion, unidadesCobradas } from '../../mobile/src/utils/promotionNavigation'

const producto = { id: 'plato', promo: { id: 'promo', kind: 'CANTIDAD', buyQty: 3 } }
test('una promo de producto vigente abre su ficha; las demás piden elegir', () => {
  assert.equal(destinoPromocion({ id: 'promo', scope: 'ITEM', targetId: 'plato' }, [producto]), 'plato')
  assert.equal(destinoPromocion({ id: 'promo', scope: 'ITEM', targetId: 'plato' }, []), null)
  assert.equal(destinoPromocion({ id: 'promo', scope: 'CATEGORIA', targetId: 'cat' }, [producto]), null)
})
test('la carta filtra por la promoción que realmente se aplica', () => {
  assert.deepEqual(productosPromocion([producto, { id: 'otro', promo: null }], { id: 'promo', scope: 'CATEGORIA' }), [producto])
  assert.equal(productosPromocion([producto], { id: 'pedido', scope: 'PEDIDO' }).length, 1)
})
test('3x2 inicia con tres unidades salvo sin cupo o desde otra promoción', () => {
  assert.equal(cantidadInicialPromocion(producto.promo, 'promo'), 3)
  // Desde la carta o la búsqueda (sin promo elegida) también arranca en 3.
  assert.equal(cantidadInicialPromocion(producto.promo, undefined), 3)
  // Sin cupo para este cliente, no se le empuja a llevar más.
  assert.equal(cantidadInicialPromocion({ ...producto.promo, redemptionMode: 'APPLICATIONS', remainingCustomer: 0 }, undefined), 1)
  assert.equal(cantidadInicialPromocion(null, undefined), 1)
  assert.equal(cantidadInicialPromocion(producto.promo, 'otra'), 1)
})

test('el importe del botón respeta las unidades cobradas de un 2x1', () => {
  assert.equal(unidadesCobradas(2, { kind: 'CANTIDAD', buyQty: 2, payQty: 1 }), 1)
  assert.equal(unidadesCobradas(5, { kind: 'CANTIDAD', buyQty: 2, payQty: 1 }), 3)
  assert.equal(unidadesCobradas(2, null), 2)
})

test('la ficha respeta límites nuevos en N×M',()=>{
 assert.equal(unidadesCobradas(4,{kind:'CANTIDAD',buyQty:2,payQty:1,redemptionMode:'APPLICATIONS',maxPerOrder:1,remainingCustomer:1}),3)
 assert.equal(unidadesCobradas(4,{kind:'CANTIDAD',buyQty:2,payQty:1,redemptionMode:'APPLICATIONS',maxPerOrder:1,remainingCustomer:0}),4)
})
