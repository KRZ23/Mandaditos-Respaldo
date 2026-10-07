// Estrés: escalones de 50 en 50 hasta 250 usuarios simultáneos.
// Busca dónde empiezan a degradarse los tiempos, no que todo pase en verde.
import { recorrido } from '../lib/recorrido.js'
import { POR_ENDPOINT, resumen } from '../lib/comun.js'

export const options = {
  stages: [
    { duration: '1m', target: 50 },
    { duration: '1m', target: 100 },
    { duration: '1m', target: 150 },
    { duration: '1m', target: 200 },
    { duration: '1m', target: 250 },
    { duration: '1m', target: 250 },
    { duration: '30s', target: 0 },
  ],
  // Umbrales más laxos: acá interesa la curva, y el escenario no debe abortar.
  thresholds: {
    ...POR_ENDPOINT,
    http_req_failed: ['rate<0.05'],
    'http_req_duration{tipo:api}': ['p(95)<2000'],
    'http_req_duration{tipo:login}': ['p(95)<5000'],
  },
}
export default recorrido
export const handleSummary = resumen('03_estres')
