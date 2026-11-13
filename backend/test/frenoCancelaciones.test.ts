// ============================================================
// Freno por cancelaciones del cliente (2026-11-04)
// ============================================================
// La regla en sí es una función pura (`esperaPorCancelaciones`): recibe hace
// cuántos segundos fue cada cancelación que cuenta y devuelve los minutos de
// espera. Qué cancelación cuenta (mandado, ya publicado) lo filtra la consulta
// de `clientLimits`, y eso se prueba contra la base en `deliveryCode.test.ts`.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { esperaPorCancelaciones } from '../src/config/orderLifetime'

const REGLAS = { count: 3, ventanaMin: 10, castigoMin: 15, maxDiario: 10, castigoDiarioMin: 60 }
const min = (m: number) => m * 60
const espera = (hace: number[]) => esperaPorCancelaciones(hace, REGLAS)

describe('freno por cancelaciones', () => {
  test('una o dos cancelaciones no castigan, por seguidas que sean', () => {
    assert.equal(espera([]), 0)
    assert.equal(espera([min(1)]), 0)
    assert.equal(espera([min(0.5), min(1)]), 0)
  })

  test('tres en 10 minutos: 15 minutos desde la última', () => {
    // Última hace 1 min → faltan 14.
    assert.equal(espera([min(1), min(4), min(9)]), 14)
  })

  test('tres repartidas en más de 10 minutos no son ráfaga', () => {
    assert.equal(espera([min(1), min(6), min(12)]), 0)
  })

  test('el castigo corre desde la última, aunque la ventana ya se haya vaciado', () => {
    // Ráfaga entre los minutos 12 y 20 atrás; la última hace 12 min → faltan 3.
    assert.equal(espera([min(12), min(16), min(20)]), 3)
    // Y pasado el castigo, libre.
    assert.equal(espera([min(16), min(20), min(24)]), 0)
  })

  test('con varias ráfagas manda la más reciente', () => {
    assert.equal(espera([min(2), min(3), min(5), min(40), min(41), min(42)]), 13)
  })

  test('techo diario: 10 en 24 h esperan una hora desde la última, aunque estén espaciadas', () => {
    const espaciadas = Array.from({ length: 10 }, (_, i) => min(20 + i * 60)) // una cada hora
    assert.equal(espera(espaciadas), 40)
    assert.equal(espera(espaciadas.slice(0, 9)), 0)
  })

  test('las de hace más de 24 h no cuentan para el techo diario', () => {
    const viejas = Array.from({ length: 10 }, (_, i) => min(25 * 60 + i))
    assert.equal(espera(viejas), 0)
  })

  test('con el techo diario apagado (0) solo queda la ráfaga', () => {
    const espaciadas = Array.from({ length: 12 }, (_, i) => min(20 + i * 60))
    assert.equal(esperaPorCancelaciones(espaciadas, { ...REGLAS, maxDiario: 0 }), 0)
  })

  test('el orden de entrada no importa', () => {
    assert.equal(espera([min(9), min(1), min(4)]), 14)
  })
})
