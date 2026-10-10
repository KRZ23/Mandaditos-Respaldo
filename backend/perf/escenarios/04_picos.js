// Picos: de 10 a 300 usuarios en 10 s (hora de almuerzo, una push masiva) y
// vuelta. ¿Aguanta el golpe y se recupera sin errores?
import { recorrido } from '../lib/recorrido.js'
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
  thresholds: {
    ...POR_ENDPOINT,
    http_req_failed: ['rate<0.05'],
    'http_req_duration{tipo:api}': ['p(95)<3000'],
    'http_req_duration{tipo:login}': ['p(95)<8000'],
  },
}
export default recorrido
export const handleSummary = resumen('04_picos')
