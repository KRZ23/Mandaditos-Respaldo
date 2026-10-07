// ============================================================
// MANDADITOS SAC - Lo que hace un usuario real, en peticiones
// ============================================================
// Un mismo recorrido para humo, carga, estrés y picos: lo único que cambia
// entre escenarios es cuántos usuarios lo recorren y con qué rampa.
//
// 2 de cada 3 VUs son clientes y 1 de cada 3 repartidor, como en el piloto.
// La sesión se abre UNA vez por VU: el login cuesta un bcrypt de ~200 ms a
// propósito, y en la app real se hace una vez y se renueva con el refresh token.
import http from 'k6/http'
import { check, group, sleep } from 'k6'
import exec from 'k6/execution'
import { Trend } from 'k6/metrics'
import { BASE_URL, MERCHANT_ID, PAITA, DESTINO, cabeceras, login } from './comun.js'

const tLecturaCliente = new Trend('t_cliente_lectura', true)
const tLecturaRepartidor = new Trend('t_repartidor_lectura', true)
const tCotizar = new Trend('t_cotizar', true)

let token = null
let rol = null

function sesion(data) {
  if (token) return
  const n = exec.vu.idInTest
  // Sesiones abiertas de antemano por `setup()` (escenario 04b): el usuario
  // vuelve a la app con su token guardado, sin pasar por el login.
  if (data && data.tokens) {
    rol = n % 3 === 0 ? 'DRIVER' : 'CLIENT'
    token = rol === 'DRIVER' ? data.tokens.repartidores[n % 10] : data.tokens.clientes[n % 20]
    return
  }
  if (n % 3 === 0) {
    rol = 'DRIVER'
    token = login(`repartidor${(n % 10) + 1}@k6.test`)
  } else {
    rol = 'CLIENT'
    token = login(`cliente${(n % 20) + 1}@k6.test`)
  }
}

function get(ruta, nombre, trend) {
  const res = http.get(`${BASE_URL}${ruta}`, { headers: cabeceras(token), tags: { name: nombre, tipo: 'api' } })
  check(res, { [`${nombre} 200`]: (r) => r.status === 200 })
  if (trend) trend.add(res.timings.duration)
  return res
}

/**
 * Abre una sesión por usuario sembrado, una sola vez, antes de la prueba.
 * Cada login con su IP: son 30 personas distintas, no 30 intentos de una.
 */
export function abrirSesiones() {
  const clientes = []
  const repartidores = []
  for (let i = 1; i <= 20; i++) clientes.push(login(`cliente${i}@k6.test`, `10.200.0.${i}`))
  for (let i = 1; i <= 10; i++) repartidores.push(login(`repartidor${i}@k6.test`, `10.200.1.${i}`))
  return { tokens: { clientes, repartidores } }
}

export function recorrido(data) {
  sesion(data)

  get('/health', 'GET /health')

  if (rol === 'CLIENT') {
    group('cliente', () => {
      get('/auth/me', 'GET /auth/me', tLecturaCliente)
      get('/orders', 'GET /orders', tLecturaCliente)
      sleep(1)
      // Courier: catálogo cercano y la carta de un comercio.
      get(`/merchants?lat=${PAITA.lat}&lng=${PAITA.lng}`, 'GET /merchants', tLecturaCliente)
      get(`/merchants/${MERCHANT_ID}`, 'GET /merchants/:id', tLecturaCliente)
      sleep(1)
      // Mandados: el precio sugerido mientras arma el pedido.
      const res = http.post(
        `${BASE_URL}/pricing/quote`,
        JSON.stringify({ pickup: PAITA, delivery: DESTINO }),
        { headers: cabeceras(token), tags: { name: 'POST /pricing/quote', tipo: 'api' } },
      )
      check(res, { 'POST /pricing/quote 200': (r) => r.status === 200 })
      tCotizar.add(res.timings.duration)
    })
  } else {
    group('repartidor', () => {
      get('/auth/me', 'GET /auth/me', tLecturaRepartidor)
      get('/orders/available', 'GET /orders/available', tLecturaRepartidor)
      get('/orders/driver/active', 'GET /orders/driver/active', tLecturaRepartidor)
      sleep(1)
      get('/orders/driver/earnings', 'GET /orders/driver/earnings', tLecturaRepartidor)
      get('/drivers/me/stats', 'GET /drivers/me/stats', tLecturaRepartidor)
    })
  }

  // Lo que tarda una persona en leer la pantalla antes del siguiente toque.
  sleep(1 + Math.random() * 2)
}
