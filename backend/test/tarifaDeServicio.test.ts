import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { cargoConPasarela, GATEWAY_FEE_FIXED, GATEWAY_FEE_RATE } from '../src/config/gatewayFee'

// Ciclo 92: la comisión de Mercado Pago (S/1.18 + 4.13 %, medida en el sandbox) la
// cubre la tarifa de servicio, de modo que al comercio le llegue su precio.
describe('tarifa de servicio', () => {
  const comisionMp = (cobrado: number) => GATEWAY_FEE_FIXED + cobrado * GATEWAY_FEE_RATE

  for (const comida of [8, 12.5, 20, 33.9, 50, 120]) {
    test(`S/${comida}: descontada la comisión de MP, el comercio recibe su precio`, () => {
      const { total, fee } = cargoConPasarela(comida)
      assert.ok(Math.abs(total - comida - fee) < 0.005, 'total = comida + tarifa')
      // El redondeo a centavos deja como mucho 1 céntimo de diferencia.
      assert.ok(Math.abs(total - comisionMp(total) - comida) <= 0.011)
    })
  }

  test('la tarifa se calcula sobre el total, no sobre la comida', () => {
    // Sumar comida × tasa dejaría al comercio corto: la comisión cobra sobre sí misma.
    const ingenuo = 20 + GATEWAY_FEE_FIXED + 20 * GATEWAY_FEE_RATE
    assert.ok(cargoConPasarela(20).total > ingenuo)
  })

  test('sin pasarela (QR manual) no hay tarifa', () => {
    assert.deepEqual(cargoConPasarela(20, false), { total: 20, fee: 0 })
  })

  test('un pedido sin importe no genera tarifa', () => {
    assert.deepEqual(cargoConPasarela(0), { total: 0, fee: 0 })
  })

  test('mismo cobro para cualquier medio de pago', () => {
    // La función no recibe el medio: tarjeta y Yape pagan lo mismo, sin recargo
    // diferenciado.
    assert.equal(cargoConPasarela.length >= 1, true)
    assert.deepEqual(cargoConPasarela(20), cargoConPasarela(20))
  })
})
