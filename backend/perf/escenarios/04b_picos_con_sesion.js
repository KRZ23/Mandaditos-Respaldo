// Picos con sesión ya abierta: el mismo golpe de 10 → 300 usuarios que el 04,
// pero como pasa en la vida real: la app guarda el token (7 días, renovable) y
// quien la abre no vuelve a loguearse. Separa la capacidad de la API del costo
// del login masivo, que el 04 mide en su peor caso.
import { recorrido, abrirSesiones } from '../lib/recorrido.js'
import { POR_ENDPOINT, resumen } from '../lib/comun.js'

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '10s', target: 300 },
    { duration: '1m', target: 300 },
    { duration: '10s', target: 10 },
    { duration: '1m', target: 10 },
    { duration: '10s', target: 0 },
  ],
  setupTimeout: '3m',
  thresholds: {
    ...POR_ENDPOINT,
    http_req_failed: ['rate<0.05'],
    'http_req_duration{tipo:api}': ['p(95)<3000'],
  },
}
export const setup = abrirSesiones
export default recorrido
export const handleSummary = resumen('04b_picos_con_sesion')
