// Humo: 3 usuarios (2 clientes, 1 repartidor), 30 s. ¿Responde todo y con qué tiempos sin carga?
import { recorrido } from '../lib/recorrido.js'
import { UMBRALES, POR_ENDPOINT, resumen } from '../lib/comun.js'

export const options = {
  vus: 3,
  duration: '30s',
  thresholds: { ...UMBRALES, ...POR_ENDPOINT },
}
export default recorrido
export const handleSummary = resumen('01_humo')
