// ============================================================
// /metrics para Prometheus y Grafana (APF3, O-02)
// ============================================================
// Sin token el endpoint no existe; con un token equivocado, 401; con el bueno,
// las métricas de la API por patrón de ruta (nunca la URL con ids) y las del
// negocio leídas de la base local.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')
const TOKEN = 'token-de-prueba-metricas-0123456789'

describe('GET /metrics', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  const antes = process.env.METRICS_TOKEN

  before(async () => {
    db = await import('../src/db')
    const express = (await import('express')).default
    const { medirPeticiones, servirMetricas } = await import('../src/services/metricas')
    const app = express()
    app.use(medirPeticiones)
    app.get('/metrics', (req, res, next) => {
      servirMetricas(req, res).catch(next)
    })
    app.get('/orders/:id', (_req, res) => {
      res.json({ ok: true })
    })
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (antes === undefined) delete process.env.METRICS_TOKEN
    else process.env.METRICS_TOKEN = antes
    await db?.pool?.end()
  })

  test('sin METRICS_TOKEN no existe', async () => {
    delete process.env.METRICS_TOKEN
    assert.equal((await fetch(`${base}/metrics`)).status, 404)
  })

  test('con un token equivocado responde 401', async () => {
    process.env.METRICS_TOKEN = TOKEN
    const r = await fetch(`${base}/metrics`, { headers: { Authorization: 'Bearer otro' } })
    assert.equal(r.status, 401)
    assert.equal((await fetch(`${base}/metrics`)).status, 401)
  })

  test('con el token mide por patrón de ruta y lee el negocio', async () => {
    process.env.METRICS_TOKEN = TOKEN
    await fetch(`${base}/orders/11111111-1111-4111-8111-111111111111`)
    await fetch(`${base}/no-existe`)
    const r = await fetch(`${base}/metrics`, { headers: { Authorization: `Bearer ${TOKEN}` } })
    assert.equal(r.status, 200)
    const texto = await r.text()
    assert.match(texto, /mandaditos_http_request_duration_seconds_count\{[^}]*route="\/orders\/:id"[^}]*status="200"/)
    assert.match(texto, /route="sin_ruta"/)
    assert.doesNotMatch(texto, /11111111-1111/)
    assert.doesNotMatch(texto, /route="\/metrics"/)
    assert.match(texto, /mandaditos_business_metrics_up\{[^}]*\} 1/)
    assert.match(texto, /mandaditos_drivers_online\{/)
  })
})
