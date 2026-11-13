// ============================================================
// SOS por región (2026-11-09)
// ============================================================
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { contactosSos, regionDe } from '../src/config/sos'

describe('SOS por región', () => {
  test('ubica cada ciudad en su región', () => {
    assert.equal(regionDe(-5.0892, -81.1144)?.id, 'PAITA')
    assert.equal(regionDe(-4.9039, -80.6853)?.id, 'SULLANA')
    assert.equal(regionDe(-5.1945, -80.6328)?.id, 'PIURA')
    assert.equal(regionDe(-12.0464, -77.0428), null) // Lima: fuera de todas
  })

  test('sin variables usa los números nacionales y omite el serenazgo', () => {
    const c = contactosSos(regionDe(-5.0892, -81.1144), {})
    assert.deepEqual(
      c.map((x) => [x.servicio, x.telefono, x.alcance]),
      [['POLICIA', '105', 'NACIONAL'], ['BOMBEROS', '116', 'NACIONAL'], ['SAMU', '106', 'NACIONAL']],
    )
  })

  test('Sullana no recibe los números de Paita', () => {
    const env = { SOS_PAITA_SERENAZGO: '073-111', SOS_SULLANA_SERENAZGO: '073 222' }
    const sullana = contactosSos(regionDe(-4.9039, -80.6853), env)
    assert.equal(sullana.find((x) => x.servicio === 'SERENAZGO')?.telefono, '073222')
    const paita = contactosSos(regionDe(-5.0892, -81.1144), env)
    assert.equal(paita.find((x) => x.servicio === 'SERENAZGO')?.telefono, '073111')
  })

  test('soporte opcional', () => {
    const c = contactosSos(null, { SOS_SOPORTE: '+51 999 000 111' })
    assert.equal(c.at(-1)?.telefono, '+51999000111')
  })
})
