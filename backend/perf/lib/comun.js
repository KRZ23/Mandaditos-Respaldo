// ============================================================
// MANDADITOS SAC - Piezas comunes de los escenarios k6
// ============================================================
import http from 'k6/http'
import { check, fail } from 'k6'
import exec from 'k6/execution'
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js'

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3100'
export const PASSWORD = __ENV.K6_PASSWORD || 'K6-Prueba-2026'

// Paita: el comercio sembrado por el schema 42 y un recorrido corto de ciudad.
export const MERCHANT_ID = '44000000-0000-4000-8000-000000000001'
export const PAITA = { lat: -5.0892, lng: -81.1144 }
export const DESTINO = { lat: -5.0858, lng: -81.1068 }

/**
 * Una IP propia por usuario virtual.
 *
 * En producción cada teléfono llega con su IP y los límites cuentan por
 * separado. Sin esto, todos los VUs saldrían de 127.0.0.1 y medirían el límite
 * de peticiones, no el servidor. El backend de pruebas corre con TRUST_PROXY=1
 * (ver levantar_backend.sh); contra producción esta cabecera se descarta.
 */
export function ipDelVu() {
  const n = exec.vu.idInTest
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`
}

export function cabeceras(token) {
  const h = { 'Content-Type': 'application/json', 'X-Forwarded-For': ipDelVu() }
  if (token) h.Authorization = `Bearer ${token}`
  return h
}

/** Login con un usuario sembrado. Falla el VU si no entra: sin sesión no hay prueba. */
export function login(email, ip) {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { ...cabeceras(), ...(ip ? { 'X-Forwarded-For': ip } : {}) }, tags: { name: 'POST /auth/login', tipo: 'login' } },
  )
  const ok = check(res, { 'login 200': (r) => r.status === 200 })
  if (!ok) fail(`login de ${email} devolvió ${res.status}: ${res.body}`)
  return res.json('token')
}

/**
 * Umbrales comunes: lo que la app necesita para sentirse inmediata.
 *
 * El login va aparte: cuesta un bcrypt de 12 rondas A PROPÓSITO (frena el
 * ataque de diccionario), y medirlo con la vara de una lectura lo haría
 * parecer un defecto.
 */
export const UMBRALES = {
  http_req_failed: ['rate<0.01'],
  'http_req_duration{tipo:api}': ['p(95)<500', 'p(99)<1000'],
  'http_req_duration{tipo:login}': ['p(95)<3000'],
  checks: ['rate>0.99'],
}

/**
 * Un umbral holgado por endpoint, solo para que k6 reporte su p95/p99 por
 * separado en el resumen (k6 desglosa por etiqueta únicamente las métricas
 * que tienen umbral).
 */
export const POR_ENDPOINT = Object.fromEntries(
  [
    'GET /health',
    'GET /auth/me',
    'GET /orders',
    'GET /merchants',
    'GET /merchants/:id',
    'POST /pricing/quote',
    'GET /orders/available',
    'GET /orders/driver/active',
    'GET /orders/driver/earnings',
    'GET /drivers/me/stats',
    'POST /auth/login',
  ].map((n) => [`http_req_duration{name:${n}}`, ['p(99)<60000']]),
)

/**
 * Resumen en texto (consola), JSON (máquina) y HTML (evidencia) por escenario.
 * El HTML lo arma k6 con el dashboard web: ver correr_todo.sh.
 */
export function resumen(nombre) {
  return (data) => ({
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`resultados/${nombre}.json`]: JSON.stringify(data, null, 2),
    [`resultados/${nombre}.txt`]: textSummary(data, { indent: ' ', enableColors: false }),
  })
}
