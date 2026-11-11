import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'

const mobile = resolve(import.meta.dirname, '../../mobile')
const requireMobile = createRequire(resolve(mobile, 'package.json'))
const ts = requireMobile('typescript')
function load(file: string, mocks: Record<string, unknown>) {
  const source = readFileSync(resolve(mobile, 'src', file), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  runInNewContext(outputText, { exports, require: (id: string) => {
    assert.ok(id in mocks, `Dependencia inesperada: ${id}`)
    return mocks[id]
  } })
  return exports as any
}
const rider = { latitude: -5.09, longitude: -81.11 }
const pickup = { latitude: -5.083651, longitude: -81.1164566 }
const dropoff = { latitude: -5.1, longitude: -81.09 }
const stages = load('hooks/useRutaDelMandado.ts', { './useNavigationRoute': { useNavigationRoute: () => [] } })
const order = { status: 'ASSIGNED', pickupLat: pickup.latitude, pickupLng: pickup.longitude,
  deliveryLat: dropoff.latitude, deliveryLng: dropoff.longitude }

function navigation(os: string) {
  const opened: string[] = []
  const stored = new Map([['nav-app-preferida', 'google']])
  const nav = load('utils/externalNavigation.ts', {
    'react-native': { Linking: { openURL: async (url: string) => { opened.push(url) } }, Platform: { OS: os } },
    '@react-native-async-storage/async-storage': { getItem: async (key: string) => stored.get(key) ?? null,
      setItem: async (key: string, value: string) => { stored.set(key, value) }, removeItem: async (key: string) => { stored.delete(key) } },
  })
  return { nav, opened }
}

test('Maps recibe solo el destino de la etapa y el origen que muestra la app', async () => {
  for (const os of ['ios', 'android']) {
    const { nav, opened } = navigation(os)
    for (const [status, expected] of [['ASSIGNED', pickup], ['PICKED_UP', pickup], ['IN_TRANSIT', dropoff]] as const) {
      const { destino } = stages.useRutaDelMandado({ ...order, status }, rider)
      assert.equal(await nav.openExternalNavigation(destino, 'google', rider), true)
      const url = new URL(opened.at(-1)!)
      assert.equal(url.searchParams.get('destination'), `${expected.latitude},${expected.longitude}`)
      assert.equal(url.searchParams.get('origin'), `${rider.latitude},${rider.longitude}`)
      assert.equal(url.searchParams.get('dir_action'), 'navigate')
      assert.equal(url.searchParams.has('waypoints'), false)
    }
  }
})

test('Waze recibe solo la meta de la etapa, incluido el punto de relevo', async () => {
  const { nav, opened } = navigation('ios')
  for (const [status, expected] of [['ASSIGNED', pickup], ['PICKED_UP', pickup], ['IN_TRANSIT', dropoff]] as const) {
    const { destino } = stages.useRutaDelMandado({ ...order, status }, rider)
    await nav.openExternalNavigation(destino, 'waze', rider)
    const url = new URL(opened.at(-1)!)
    assert.equal(url.hostname, 'waze.com')
    assert.equal(url.searchParams.get('ll'), `${expected.latitude},${expected.longitude}`)
    assert.equal(url.searchParams.get('navigate'), 'yes')
  }
  const handoff = { latitude: -5.08, longitude: -81.1 }
  const { destino } = stages.useRutaDelMandado({ ...order, isHandoff: true,
    handoffLat: handoff.latitude, handoffLng: handoff.longitude }, rider)
  await nav.openExternalNavigation(destino, 'waze', rider)
  const url = new URL(opened.at(-1)!)
  assert.equal(url.hostname, 'waze.com')
  assert.equal(url.searchParams.get('ll'), `${handoff.latitude},${handoff.longitude}`)
  assert.equal(url.searchParams.get('navigate'), 'yes')
})

test('la preferencia antigua no omite el selector; solo se recuerda una elección nueva', async () => {
  const { nav } = navigation('ios')
  assert.equal(await nav.getPreferredNavApp(), null)
  await nav.setPreferredNavApp('waze')
  assert.equal(await nav.getPreferredNavApp(), 'waze')
  await nav.setPreferredNavApp(null)
  assert.equal(await nav.getPreferredNavApp(), null)
})
