// Carga: el uso esperado del piloto multiplicado con margen.
// Rampa a 50 usuarios simultáneos, 3 min sostenidos, bajada.
import { recorrido } from '../lib/recorrido.js'
import { UMBRALES, POR_ENDPOINT, resumen } from '../lib/comun.js'

export const options = {
  stages: [
    { duration: '1m', target: 50 },
    { duration: '3m', target: 50 },
    { duration: '30s', target: 0 },
  ],
  thresholds: { ...UMBRALES, ...POR_ENDPOINT },
}
export default recorrido
export const handleSummary = resumen('02_carga')
