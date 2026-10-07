// ============================================================
// Producción: latencia real de punta a punta, desde Perú hasta Railway
// ============================================================
// SOLO lecturas públicas y sin sesión: /health y las páginas legales. Nada
// escribe, nada toca la base de un usuario. 2 usuarios durante 1 minuto
// (~60 peticiones): menos que lo que genera un tester abriendo la app.
//
// No es una prueba de carga contra producción, a propósito: la app está en
// prueba cerrada con usuarios reales y la carga se mide en local (02-04).
// Lo que mide esto es lo que el entorno local no puede: TLS, DNS, el borde
// de Railway y la distancia hasta la región del servidor.
//
//   k6 run -e BASE_URL=https://api.mandaditos.codigma.pe escenarios/06_produccion.js
import http from 'k6/http'
import { check, sleep } from 'k6'
import { resumen } from '../lib/comun.js'

const BASE = __ENV.BASE_URL || 'https://api.mandaditos.codigma.pe'

export const options = {
  vus: 2,
  duration: '1m',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:GET /health}': ['p(95)<800'],
    'http_req_duration{name:GET /privacidad}': ['p(95)<800'],
  },
}

export default function () {
  let r = http.get(`${BASE}/health`, { tags: { name: 'GET /health' } })
  check(r, { 'health 200': (x) => x.status === 200 })
  r = http.get(`${BASE}/privacidad`, { tags: { name: 'GET /privacidad' } })
  check(r, { 'privacidad 200': (x) => x.status === 200 })
  sleep(2)
}

export const handleSummary = resumen('06_produccion')
