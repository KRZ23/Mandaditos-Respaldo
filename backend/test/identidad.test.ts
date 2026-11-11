// ============================================================
// DNI y edad del registro (2026-11-09)
// ============================================================
// Reglas puras de `config/identidad.ts`. Lo que toca la base (DNI único, el
// registro completo) se prueba a mano contra la base local: ver el resumen del
// cambio.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { DNI_RE, edadEn, hoyEnLima, motivoFechaNacimiento, motivoNombre, parsearFecha } from '../src/config/identidad'

const HOY = { y: 2026, m: 11, d: 9 }

describe('fecha de nacimiento', () => {
  test('rechaza fechas que no existen en el calendario', () => {
    assert.equal(parsearFecha('2001-02-31'), null)
    assert.equal(parsearFecha('2023-02-29'), null)
    assert.equal(parsearFecha('2001-13-01'), null)
    assert.equal(parsearFecha('2001-00-10'), null)
    assert.equal(parsearFecha('01/02/2001'), null)
    assert.deepEqual(parsearFecha('2024-02-29'), { y: 2024, m: 2, d: 29 })
  })

  test('los años se cumplen el mismo día del cumpleaños', () => {
    assert.equal(edadEn({ y: 2008, m: 11, d: 9 }, HOY), 18)
    assert.equal(edadEn({ y: 2008, m: 11, d: 10 }, HOY), 17)
    assert.equal(edadEn({ y: 2008, m: 10, d: 30 }, HOY), 18)
  })

  test('quien nació un 29 de febrero cumple el 1 de marzo en año no bisiesto', () => {
    const n = { y: 2008, m: 2, d: 29 }
    assert.equal(edadEn(n, { y: 2026, m: 2, d: 28 }), 17)
    assert.equal(edadEn(n, { y: 2026, m: 3, d: 1 }), 18)
  })

  test('18 recién cumplidos pasa; un día antes, no', () => {
    assert.equal(motivoFechaNacimiento('2008-11-09', HOY), null)
    assert.equal(motivoFechaNacimiento('2008-11-10', HOY), 'menor')
  })

  test('fechas futuras, inválidas y años imposibles', () => {
    assert.equal(motivoFechaNacimiento('2027-01-01', HOY), 'futura')
    assert.equal(motivoFechaNacimiento('2026-11-10', HOY), 'futura')
    assert.equal(motivoFechaNacimiento('1999-02-30', HOY), 'invalida')
    assert.equal(motivoFechaNacimiento('1900-01-01', HOY), 'muy_antigua')
    assert.equal(motivoFechaNacimiento('1990-06-15', HOY), null)
  })

  test('"hoy" es el de Lima, no el del servidor en UTC', () => {
    // 9 nov 2026, 02:00 UTC = 8 nov 2026, 21:00 en Lima.
    assert.deepEqual(hoyEnLima(new Date('2026-11-09T02:00:00Z')), { y: 2026, m: 11, d: 8 })
  })
})

describe('DNI', () => {
  test('8 dígitos exactos, con ceros a la izquierda', () => {
    assert.ok(DNI_RE.test('01234567'))
    assert.ok(DNI_RE.test('45678912'))
    assert.ok(!DNI_RE.test('1234567'))
    assert.ok(!DNI_RE.test('123456789'))
    assert.ok(!DNI_RE.test('1234567a'))
    assert.ok(!DNI_RE.test(' 12345678'))
  })
})

describe('nombres y apellidos', () => {
  const ok = (t: string) => assert.equal(motivoNombre(t), null, t)
  test('nombres reales pasan', () => {
    ok('María')
    ok('José Luis')
    ok('María de los Ángeles')
    ok('Ñahui')
    ok("D'Angelo")
    ok('Pérez-Albela')
    ok('De la Cruz')
    ok('  Ana   Lucía ')
    ok('Ccori')
    ok('Yupanqui Huamán')
  })
  test('basura no pasa', () => {
    assert.equal(motivoNombre('G G'), 'corto')
    assert.equal(motivoNombre('G'), 'corto')
    assert.equal(motivoNombre('Juan P'), 'corto')
    assert.equal(motivoNombre('asd123'), 'caracteres')
    assert.equal(motivoNombre('María!'), 'caracteres')
    assert.equal(motivoNombre('Xx'), 'sin_vocal')
    assert.equal(motivoNombre('Aaaa'), 'repetido')
    assert.equal(motivoNombre('Jjjuan'), 'repetido')
    assert.equal(motivoNombre('   '), 'vacio')
    assert.equal(motivoNombre('-Ana'), 'caracteres')
    assert.equal(motivoNombre('a'.repeat(61)), 'largo')
  })
})
