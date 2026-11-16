import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { precioConComision, precioConOpciones, desgloseConComision } from '../../mobile/src/utils'
import { cargoConPasarela } from '../src/config/gatewayFee'

const cfg = { rate: 0.0413, fixed: 1.18 }
test('los precios mostrados suman al total cobrado, incluido el redondeo', () => {
  const lines = [{ unitario: 8, cantidad: 2 }, { unitario: 17, cantidad: 1 }]
  assert.equal(precioConComision(8, cfg), 8.34)
  assert.deepEqual(desgloseConComision(lines, cfg), { comida: 34.41, comision: 1.24, total: 35.65 })
  assert.equal(desgloseConComision(lines, cfg).total, cargoConPasarela(33).total)
})
test('las opciones coinciden con sus importes mostrados', () => {
  const opciones = [0.12, 0.12]
  assert.equal(precioConOpciones(0.12, opciones, cfg), 0.39)
  const result = desgloseConComision([{ unitario: 0.12, opciones, cantidad: 3 }], cfg)
  assert.equal(result.comida, 1.17)
  assert.equal(result.total, cargoConPasarela(1.08).total)
})
test('los descuentos en opciones siguen el mismo precio visible', () => {
  assert.equal(precioConComision(-1, cfg), -1.04)
  assert.equal(precioConOpciones(8, [-1], cfg), 7.3)
})
test('sin pasarela no modifica los importes', () => {
  assert.deepEqual(desgloseConComision([{ unitario: 8, cantidad: 2 }], null), { comida: 16, comision: 0, total: 16 })
})
test('el ajuste negativo de redondeo no cambia el total del servidor', () => {
  const result = desgloseConComision([{ unitario: 0.12, cantidad: 1000 }], cfg)
  assert.ok(result.comision < 0)
  assert.equal(Math.round((result.comida + result.comision) * 100), Math.round(result.total * 100))
  assert.equal(result.total, cargoConPasarela(120).total)
})
