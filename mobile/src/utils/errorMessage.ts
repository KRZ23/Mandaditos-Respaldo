import { notify } from '../store/feedbackStore'

/**
 * De un error cualquiera a algo que una persona pueda leer (ciclo 29).
 *
 * El servidor ya manda buenos mensajes —"Este mandado ya tiene repartidor",
 * "Termina tu entrega en curso antes de ofertar por otra"— y desde el ciclo 28
 * llegan intactos hasta acá. Lo que faltaba era usarlos: la app los tiraba y
 * ponía un texto genérico, o directamente no ponía nada.
 */

interface PosibleApiError {
  status?: number
  message?: string
  code?: string
  queued?: boolean
  /** Minutos que faltan para poder reintentar. Solo con `cooldown` (ciclo 38). */
  retryAfterMinutes?: number
}

/** Mensajes por código, para cuando el servidor no da uno propio. */
const POR_ESTADO: Record<number, string> = {
  400: 'Revisa los datos e inténtalo de nuevo',
  401: 'Tu sesión venció. Vuelve a iniciar sesión',
  403: 'No tienes permiso para hacer esto',
  404: 'Esto ya no existe',
  409: 'Alguien se adelantó. Actualiza y vuelve a intentar',
  413: 'El archivo es demasiado grande',
  429: 'Vas muy rápido. Espera un momento',
}

/**
 * A partir de este código, el mensaje del servidor NO se muestra.
 *
 * Un 500 puede traer detalles del motor de base de datos o rutas del servidor.
 * Los 4xx son mensajes escritos para el usuario; los 5xx son accidentes, y lo
 * que traen dentro no es asunto de quien está usando la app.
 */
const LIMITE_MENSAJE_SERVIDOR = 500

/** Textos internos que nunca deben llegar a pantalla. */
const TECNICOS = [
  'Network error',
  'Request queued for sync',
  'Internal server error',
  'Failed to fetch',
  'Invalid token',
  'Unauthorized',
  'Forbidden',
  'Not found',
]

function esTecnico(mensaje: string): boolean {
  return TECNICOS.some((t) => mensaje.toLowerCase().includes(t.toLowerCase()))
}

export function errorMessage(err: unknown, fallback = 'Algo no salió como esperábamos'): string {
  const e = (err ?? {}) as PosibleApiError
  const status = e.status
  const mensajeServidor = typeof e.message === 'string' ? e.message.trim() : ''

  // Sin red: lo primero que hay que descartar, y lo más común.
  if (status === 0 || e.queued || mensajeServidor === 'Network error') {
    return e.queued
      ? 'Sin conexión. Lo enviaremos en cuanto vuelvas a tener red'
      : 'Sin conexión. Revisa tu internet'
  }

  // El mensaje del servidor manda en los 4xx: está escrito para el usuario y
  // sabe cosas que la app no —por qué venció una oferta, cuánto hay que esperar—.
  if (
    status !== undefined &&
    status < LIMITE_MENSAJE_SERVIDOR &&
    mensajeServidor &&
    !esTecnico(mensajeServidor)
  ) {
    return mensajeServidor
  }

  if (status !== undefined && POR_ESTADO[status]) return POR_ESTADO[status]
  if (status !== undefined && status >= LIMITE_MENSAJE_SERVIDOR) {
    return 'El servidor tuvo un problema. Inténtalo en un momento'
  }

  // Un Error de JavaScript sin más contexto: su `message` es para quien
  // programa, no para quien usa la app.
  if (err instanceof Error && !esTecnico(err.message)) {
    return err.message || fallback
  }

  return fallback
}

/**
 * ¿Este error merece interrumpir al usuario?
 *
 * Un 401 lo saca la sesión sola, y un fallo de algo que se sondea cada 15 s no
 * puede llenar la pantalla de avisos. Quien llama puede saltárselo pasando
 * `force`.
 */
export function esSilenciable(err: unknown): boolean {
  const status = (err as PosibleApiError | null)?.status
  return status === 401 || status === 404
}

/**
 * Traduce el error y lo muestra. Es lo que va en los `catch`.
 *
 * Devuelve el mensaje por si quien llama también quiere ponerlo en la pantalla.
 */
export function notifyError(err: unknown, fallback?: string): string {
  const mensaje = errorMessage(err, fallback)
  const e = (err ?? {}) as PosibleApiError

  // Quedar encolado por falta de red no es un fallo: la cola offline lo va a
  // reenviar sola. Pintarlo en rojo le diría al usuario que perdió lo que
  // acababa de hacer, que es justo lo contrario de lo que pasó.
  if (e.queued) {
    notify.info(mensaje)
    return mensaje
  }

  // Un 401 tampoco: la sesión caducó y `restoreSession` ya devuelve al login.
  // Un aviso rojo encima de esa pantalla no aporta nada.
  if (e.status === 401) {
    notify.warning('Tu sesión venció. Vuelve a iniciar sesión')
    return mensaje
  }

  // Los frenos del ciclo 38 no son errores: son reglas, y el usuario no hizo
  // nada mal. Un mandado en curso o una espera por cancelar demasiado se avisan
  // en ámbar y diciendo qué hacer, no en rojo como si algo se hubiera roto.
  //
  // El ciclo 43 suma el del repartidor que abandona (`abandon_cooldown`), que es
  // el mismo tipo de aviso visto desde el otro lado.
  if (
    e.status === 429 &&
    (e.code === 'too_many_active' || e.code === 'cooldown' || e.code === 'abandon_cooldown')
  ) {
    const pistas: Record<string, string> = {
      cooldown: 'Mientras tanto puedes revisar tus mandados anteriores.',
      abandon_cooldown: 'Sigue en línea: podrás ofertar en cuanto pase el tiempo.',
    }
    notify.warning(mensaje, e.code ? pistas[e.code] : undefined)
    return mensaje
  }

  // Cuenta suspendida (ciclo 39, con plazo desde el 43). No es un error de la
  // acción que se intentó: da igual qué estuviera haciendo, la respuesta es la
  // misma y no la arregla reintentando.
  if (e.status === 403 && e.code === 'account_suspended') {
    notify.warning(mensaje)
    return mensaje
  }

  notify.error(mensaje)
  return mensaje
}
