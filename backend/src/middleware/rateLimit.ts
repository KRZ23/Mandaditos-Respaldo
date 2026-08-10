import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import type { Request } from 'express'

// ============================================================
// MANDADITOS SAC - Límites de peticiones
// ============================================================
// Nada de esto existía: `/auth/login` aceptaba intentos sin cuenta, así que
// probar contraseñas contra una cuenta conocida solo costaba tiempo de red.
//
// Todos los límites viven en la memoria del proceso: `express-rate-limit` usa
// su `MemoryStore` por defecto. Es correcto para una sola instancia —la de
// hoy—, pero si algún día se despliega en varias, cada una contaría por su
// lado y el tope real se multiplicaría por el número de nodos. Antes de
// escalar hay que migrar a un store compartido (p. ej.
// `@express-rate-limit/redis`). El límite del chat tiene la misma restricción
// (`services/chat.ts`).

/**
 * Quién es el que pide, para contar.
 *
 * Con sesión, el id de usuario; sin ella, la IP. Contar solo por IP deja que
 * una cuenta comprometida abuse desde muchas IPs, y contar solo por usuario no
 * sirve en login, donde todavía no hay usuario.
 *
 * ⚠ Detrás de un proxy (ngrok, Render, Fly) hay que configurar `trust proxy` en
 * Express o `req.ip` será la del proxy y el límite se aplicará a todo el mundo
 * junto.
 */
function userOrIp(req: Request): string {
  return req.user?.userId ?? ipKeyGenerator(req.ip ?? 'desconocido')
}

/**
 * Login y registro: 10 intentos cada 15 minutos por IP.
 *
 * Holgado para quien escribe mal su contraseña un par de veces, y suficiente
 * para que probar un diccionario deje de ser viable.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' },
})

/**
 * Pedir correo de recuperación: 5 cada 15 minutos por IP.
 *
 * Sin límite, este endpoint es una máquina de mandar correos a los usuarios de
 * alguien más —cada petición con un correo válido dispara un email—. Con 5 por
 * ventana un humano que pierde el correo puede pedir otro un par de veces; un
 * script de molestar se frena.
 */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Espera unos minutos y vuelve a probar.' },
})

/**
 * Consumir un token de recuperación: 10 cada 15 minutos por IP.
 *
 * El token son 256 bits, no se adivina; lo que este límite frena es que se use
 * este endpoint como compuerta para probar contraseñas nuevas contra un correo
 * que el atacante no controla —no funcionaría igualmente, pero un 400 por token
 * inválido no debe salir gratis en ráfaga.
 */
export const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' },
})

/**
 * Ofertas: 30 por minuto y repartidor.
 *
 * Cada oferta manda una push al cliente (ciclo 27). Sin límite, un repartidor
 * podía ofertar y retirar en bucle y convertir el teléfono del cliente en una
 * alarma. Treinta por minuto no estorba a nadie que esté ofertando de verdad.
 */
export const bidLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIp,
  message: { error: 'Estás ofertando demasiado rápido. Espera un momento.' },
})

/**
 * Crear mandados: 5 por hora y cliente.
 *
 * `POST /orders` no tenía ningún límite, y cada creación manda una push a
 * TODOS los repartidores en línea: un bucle de crear y cancelar era un bucle
 * de hacer sonar siete teléfonos.
 *
 * Cinco por hora es de sobra para el uso real —un cliente que pide dos
 * mandados seguidos es raro— y convierte el spam en algo que hay que trabajarse
 * cuenta por cuenta. El tope de mandados activos y la ventana de gracia
 * (`config/orderLifetime.ts`) hacen el resto; esto es solo el techo duro.
 *
 * No se usa `writeLimiter` acá: 120 por minuto está pensado para que un bucle
 * de la app no tumbe el servidor, no para frenar a una persona.
 */
export const orderCreateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIp,
  message: { error: 'Estás creando mandados muy seguido. Espera un rato antes del siguiente.' },
})

/**
 * Escrituras en general: 120 por minuto.
 *
 * No busca frenar un ataque, sino que un bucle en la app —o una cola offline
 * que reintenta mal— no tumbe el servidor para todos los demás.
 */
export const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIp,
  message: { error: 'Demasiadas peticiones seguidas. Espera un momento.' },
})

/**
 * Renovar la sesión: 10 cada 15 minutos por IP.
 *
 * Sin límite, este endpoint es una compuerta para probar refresh tokens robados
 * en ráfaga. Los tokens son 256 bits — no se adivinan —, pero un 401 barato
 * también se puede usar para enumerar cuáles siguen vivos; el límite lo hace
 * caro.
 */
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' },
})

/**
 * Verificación del código de entrega: 5 intentos por minuto y repartidor.
 *
 * El código son 6 dígitos — 10^6 combinaciones — y sin límite un repartidor
 * podría forzarlo a la fuerza. Con 5 intentos por minuto, adivinar todos los
 * códigos posibles llevaría horas, y el TTL de 15 min hace que los intentos
 * viejos no acumulen. El cliente puede regenerar si el código se quema.
 */
export const deliveryCodeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIp,
  message: { error: 'Demasiados intentos de código. Espera un momento.' },
})
