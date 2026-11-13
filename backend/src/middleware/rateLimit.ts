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
 * Login: 10 intentos cada 15 minutos por IP.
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
 * "Continuar con Google" (plan 90): 30 cada 15 min por IP.
 *
 * Más alto que el login por contraseña porque no hay nada que adivinar: el
 * idToken lo firma Google y caduca solo. El tope existe para no dejar que una
 * sola IP nos haga verificar tokens sin fin, y es generoso porque en Paita
 * varios teléfonos comparten la salida móvil del operador.
 */
export const googleLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' },
})

/**
 * Registro: 5 cuentas cada hora por IP (ciclo 43).
 *
 * Hasta acá el registro compartía contador con el login, y eso rompía las dos
 * mitades a la vez. Por un lado, alguien que se equivoca de contraseña seis
 * veces se quedaba sin poder crearse la cuenta que venía a crear. Por otro, en
 * Paita varios usuarios comparten la salida móvil del operador: diez intentos
 * cada cuarto de hora los gastan entre todos, y el primero que llega deja
 * fuera al resto.
 *
 * Separarlos permite además que cada uno tenga la forma que le toca. Crear
 * cuentas es raro y caro de deshacer —cada una es un correo, un teléfono y una
 * fila que hay que moderar—, así que la ventana es larga y el tope bajo.
 * Equivocarse al entrar es común y no deja nada detrás, así que ahí la ventana
 * es corta.
 *
 * Cinco por hora no molesta a nadie real: una familia registrándose a la vez
 * cabe, y una granja de cuentas no.
 */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Se crearon varias cuentas desde esta conexión. Espera un rato antes de crear otra.',
  },
})

/**
 * Verificar el código de correo y pedir otro: 20 cada 15 minutos por IP
 * (ciclo 76).
 *
 * El código ya tiene su propio tope —5 intentos y uno nuevo cada 2 minutos—;
 * esto frena a quien rota correos para probar códigos contra muchas cuentas a
 * la vez, o para usar el reenvío como cañón de correos contra buzones ajenos.
 */
export const verifyEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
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
 * Solicitudes de borrado desde la web: 5 cada 15 minutos por IP.
 *
 * El formulario es público y sin sesión: es la vía que exige Google Play para
 * quien ya desinstaló la app. Sin límite, cualquiera podría llenar la bandeja
 * del panel de solicitudes con correos ajenos. La web no borra nada por sí
 * sola, así que el daño sería ruido, pero ruido que alguien tiene que leer.
 */
export const deletionRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Espera unos minutos y vuelve a probar.' },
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
  // 10 desde 2026-11-04 (antes 5): con el freno de cancelaciones por ráfaga,
  // este es el techo duro contra el script, y 5 se quedaba corto para una
  // persona que corrige un mandado un par de veces.
  max: Number(process.env.ORDER_CREATE_PER_HOUR ?? 10),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIp,
  // El mensaje genérico no decía CUÁNTO esperar — "Espera un rato" es inútil
  // cuando el usuario quiere reintentar. El 429 sale con los minutos reales
  // hasta que la ventana se reinicie, y con `retryAfterMinutes` también, igual
  // que el cooldown de cancelaciones.
  handler: (req, res) => {
    const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime
    const minutes = resetTime
      ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 60_000))
      : 60
    res.status(429).json({
      error: `Estás creando mandados muy seguido. Espera ${minutes} minuto${minutes === 1 ? '' : 's'} antes del siguiente.`,
      code: 'rate_limited',
      retryAfterMinutes: minutes,
    })
  },
})

/**
 * Escrituras en general: 240 por minuto.
 *
 * No busca frenar un ataque, sino que un bucle en la app —o una cola offline
 * que reintenta mal— no tumbe el servidor para todos los demás.
 *
 * ⚠ **Cuenta por IP, no por usuario.** Se monta en `index.ts` antes de las
 * rutas, y por tanto antes de cualquier `requireAuth`: cuando este middleware
 * corre, `req.user` todavía no existe y `userOrIp` cae siempre al lado de la IP.
 * No es un descuido —tiene que proteger también lo que no lleva sesión—, pero
 * significa que varios usuarios detrás del mismo NAT comparten el contador. Por
 * eso el tope es 240 y no 120: en Paita compartir salida móvil es lo normal, y
 * un límite pensado para una persona se agotaría entre siete.
 *
 * Hasta el ciclo 43 esto estuvo exportado y **nunca montado**: los 120 por
 * minuto que decía su documentación no se aplicaban en ningún sitio.
 */
export const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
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

/**
 * Libro de Reclamaciones: 5 cada 15 minutos por IP.
 *
 * Endpoint público (sin auth) — legalmente obligatorio acceso 24/7 —, así que
 * cualquier visitante puede mandar un reclamo. Cinco por ventana es de sobra
 * para quien tiene un problema real; un bot que llene el libro queda frenado.
 */
export const claimsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Espera unos minutos y vuelve a probar.' },
})
