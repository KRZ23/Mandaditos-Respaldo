// 400 usuarios simultáneos sostenidos (APF3, gestión de capacidad).
// Sube hasta 400 y se queda ahí 3 minutos: mide si el sistema aguanta la meta
// que declara el informe, no solo hasta dónde se degrada (eso lo hace el 03).
//
// Con la sesión ya abierta (como el 04b): la app guarda el token y quien la abre
// no vuelve a loguearse. El login masivo se mide aparte, en el 04. Sin esto, un
// login que falla se reintentaba sin pausa y el usuario virtual se bloqueaba solo
// contra el límite de escrituras: medía el límite, no el servidor.
import { recorrido, abrirSesiones } from '../lib/recorrido.js'
import { POR_ENDPOINT, resumen } from '../lib/comun.js'

export const options = {
  stages: [
    { duration: '1m', target: 100 },
    { duration: '1m', target: 250 },
    { duration: '1m', target: 400 },
    { duration: '3m', target: 400 },
    { duration: '30s', target: 0 },
  ],
  setupTimeout: '3m',
  thresholds: {
    ...POR_ENDPOINT,
    http_req_failed: ['rate<0.02'],
    'http_req_duration{tipo:api}': ['p(95)<1000'],
    'http_req_duration{tipo:login}': ['p(95)<5000'],
  },
}
export const setup = abrirSesiones
export default recorrido
export const handleSummary = resumen('08_400_usuarios')
