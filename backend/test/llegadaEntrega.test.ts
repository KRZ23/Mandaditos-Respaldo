// ============================================================
// "Llegué a la entrega" (2026-11-09)
// ============================================================
// `ARRIVED_TO_DROPOFF` no es un estado del pedido: traduce a `IN_TRANSIT` y
// solo vale cuando el pedido ya está en camino.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { DELIVERY_TO_ORDER_STATUS, estadoPrevioValido } from '../src/config/deliveryStatus'

describe('llegada a la entrega', () => {
  test('no cambia el estado del pedido', () => {
    assert.equal(DELIVERY_TO_ORDER_STATUS.ARRIVED_TO_DROPOFF, 'IN_TRANSIT')
  })

  test('solo desde IN_TRANSIT', () => {
    assert.equal(estadoPrevioValido('ARRIVED_TO_DROPOFF', 'IN_TRANSIT'), true)
    assert.equal(estadoPrevioValido('ARRIVED_TO_DROPOFF', 'PICKED_UP'), false)
    assert.equal(estadoPrevioValido('ARRIVED_TO_DROPOFF', 'ASSIGNED'), false)
  })

  test('los demás estados no cambian de regla', () => {
    assert.equal(estadoPrevioValido('IN_TRANSIT', 'PICKED_UP'), true)
    assert.equal(estadoPrevioValido('DELIVERED', 'IN_TRANSIT'), true)
  })
})
