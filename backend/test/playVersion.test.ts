import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crearMonitorVersionPlay, necesitaConsultarPista, versionPublicada } from '../src/services/playVersion'

test('solo abre una edición si Play indica una versión publicada más reciente', () => {
  const releases = [
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_IN_REVIEW', activeArtifacts: [{ versionCode: 8 }] },
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 7 }] },
  ]
  assert.equal(necesitaConsultarPista({ releases }, 7), false)
  releases[0].releaseLifecycleState = 'RELEASE_LIFECYCLE_STATE_PUBLISHED'
  assert.equal(necesitaConsultarPista({ releases }, 7), true)
})

test('solo toma una versión publicada en producción, nunca una en revisión', () => {
  assert.equal(versionPublicada({ versionCodesCompletos: ['7'], releases: [
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_IN_REVIEW', activeArtifacts: [{ versionCode: 8 }] },
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 7 }] },
    { track: 'beta', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 99 }] },
  ] }), 7)
  assert.equal(versionPublicada({ releases: [] }), undefined)
})

test('mantiene la última versión válida si Google falla y usa el respaldo inicial', async () => {
  let fallar = false
  let hora = 0
  const monitor = crearMonitorVersionPlay({
    consultar: async () => {
      if (fallar) throw new Error('sin conexión')
      return { versionCodesCompletos: ['8'], releases: [{ track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 8 }] }] }
    },
    ahora: () => hora,
    intervaloMs: 100,
    avisarError: () => {},
  })
  assert.equal(monitor.valor(7), 7)
  await monitor.actualizar()
  assert.equal(monitor.valor(7), 8)
  fallar = true
  hora = 101
  await monitor.actualizar()
  assert.equal(monitor.valor(7), 8)
})

test('no anuncia un código ambiguo ni un valor inválido', () => {
  assert.equal(versionPublicada({ versionCodesCompletos: ['7'], releases: [
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 8 }] },
    { track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 7 }] },
  ] }), 7)
  assert.equal(versionPublicada({ versionCodesCompletos: [], releases: [{ track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 8 }] }] }), undefined)
  assert.equal(versionPublicada({ releases: [{ track: 'production', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: -1 }] }] }), undefined)
})

test('no inicia varias consultas simultáneas ni consulta otra vez antes del plazo', async () => {
  let llamadas = 0
  let terminar!: (value: { releases: [] }) => void
  const monitor = crearMonitorVersionPlay({
    consultar: () => { llamadas++; return new Promise(resolve => { terminar = resolve }) },
    ahora: () => 100,
    intervaloMs: 1000,
  })
  const primera = monitor.actualizar()
  const segunda = monitor.actualizar()
  assert.equal(llamadas, 1)
  terminar({ releases: [] })
  await Promise.all([primera, segunda])
  await monitor.actualizar()
  assert.equal(llamadas, 1)
})
