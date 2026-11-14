import { test } from 'node:test'
import assert from 'node:assert/strict'
import { datosPorCorregir, motivoCelular, normalizarCelular } from '../src/config/identidad'

test('normaliza el celular a 9 dígitos', () => {
  assert.equal(normalizarCelular('+51 914 161 217'), '914161217')
  assert.equal(normalizarCelular('914-161-217'), '914161217')
  assert.equal(normalizarCelular('91416121 7'), '914161217')
})

test('rechaza formato y números de relleno', () => {
  assert.equal(motivoCelular('8123'), 'formato')
  assert.equal(motivoCelular('812345678'), 'formato')
  assert.equal(motivoCelular('999999999'), 'relleno')
  assert.equal(motivoCelular('900000000'), 'relleno')
  assert.equal(motivoCelular('912345678'), 'relleno')
  assert.equal(motivoCelular('987654321'), 'relleno')
  assert.equal(motivoCelular('956570024'), null)
  assert.equal(motivoCelular('999000111'), null)
})

test('pide corregir solo lo que está mal', () => {
  assert.deepEqual(datosPorCorregir({ first_name: 'C', last_name: 'C', phone: '999999999' }), ['firstName', 'lastName', 'phone'])
  // Guardado con un espacio: se le pregunta, no se adivina.
  assert.deepEqual(datosPorCorregir({ first_name: 'Ian', last_name: 'Andrade Gamio', phone: '91416121 7' }), ['phone'])
  assert.deepEqual(datosPorCorregir({ first_name: 'Sov', last_name: 'O', phone: '904750446' }), ['lastName'])
  assert.deepEqual(datosPorCorregir({ first_name: 'Ana', last_name: 'García', phone: null }), ['phone'])
  assert.deepEqual(datosPorCorregir({ first_name: 'Victor Ismael', last_name: 'Espinoza Rumiche', phone: '956570024' }), [])
})
