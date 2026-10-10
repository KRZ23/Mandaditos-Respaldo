import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { queryOne } from '../db'

// ============================================================
// MANDADITOS SAC - Autenticación por JWT
// ============================================================

/**
 * Sin valor por defecto, y a propósito.
 *
 * Antes esto era `process.env.JWT_SECRET || 'mandaditos-dev-secret-change-in-prod'`.
 * Con esa línea, un despliegue al que se le olvide la variable arranca igual y
 * firma tokens con un secreto que está escrito en el repositorio: cualquiera que
 * lo lea puede fabricarse un token con `role: 'PLATFORM_ADMIN'` y entrar como
 * administrador. Y como arranca sin quejarse, no hay forma de notarlo.
 *
 * Ahora el proceso no levanta sin secreto. Un servidor caído se arregla en un
 * minuto; uno que acepta tokens falsificados no se nota hasta que es tarde.
 */
const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) {
  throw new Error(
    'JWT_SECRET no está definido. Configúralo en el entorno antes de arrancar (ver .env.example).',
  )
}

/**
 * Algoritmo fijado en los dos sentidos.
 *
 * `jwt.verify` sin `algorithms` acepta cualquiera de los que la librería
 * soporte. La versión 9 ya rechaza `alg: none` por su cuenta, pero seguir
 * dependiendo de ese detalle es dejar la puerta cerrada solo por fuera: si
 * algún día se agrega una clave pública para RS256, un atacante podría firmar
 * con HS256 usando esa clave pública como secreto. Se declara y se acabó.
 */
const JWT_ALGORITHM = 'HS256' as const

/**
 * Emisor y destinatario.
 *
 * Con un solo servicio no cambian nada hoy; sirven el día que el mismo secreto
 * se reutilice en otro sitio —un panel, un worker— para que un token de allá no
 * valga acá.
 *
 * ⚠ Al añadirlos, los tokens emitidos antes dejan de validar: quien tuviera
 * sesión abierta tiene que volver a iniciarla una vez.
 */
const JWT_ISSUER = 'mandaditos'
const JWT_AUDIENCE = 'mandaditos-app'

/**
 * 15 minutos para el acceso (ciclo 80; antes 7 días). El refresh token
 * (ciclo 42) lo renueva sin volver a pedir la contraseña, así que acortarlo no
 * molesta a nadie y un token de acceso robado vale poco rato.
 *
 * `JWT_EXPIRES_IN` en el entorno pisa el plazo. Dos usos:
 *  - en local, plazos cortos (`2m`) para probar que la app renueva bien;
 *  - en producción, **transición**: Railway tiene `JWT_EXPIRES_IN=7d` mientras
 *    la prueba cerrada siga con builds anteriores al ciclo 80, cuya ubicación
 *    en segundo plano no renueva el token y con 15 minutos dejaría al
 *    repartidor desconectado. Se borra cuando todos actualicen: plan 80,
 *    "Transición en producción".
 */
const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '15m') as jwt.SignOptions['expiresIn']

export interface AuthPayload {
  userId: string
  email: string
  role: 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN' | 'MERCHANT'
  /** Ciclo 31: versión de sesión. Cada reset de contraseña la sube y mata los JWT viejos. */
  tokenVersion?: number
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload
    }
  }
}

export function generateToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET!, {
    algorithm: JWT_ALGORITHM,
    expiresIn: JWT_EXPIRES_IN,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  })
}

/**
 * Verifica un token y devuelve su contenido. Lanza si no es válido.
 *
 * Exportada porque el handshake de Socket.IO tiene que aplicar exactamente las
 * mismas reglas: tenía su propio `jwt.verify` sin algoritmo declarado, y dos
 * copias de la misma comprobación es una que se queda atrás.
 */
export function verifyToken(token: string): AuthPayload {
  const payload = jwt.verify(token, JWT_SECRET!, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  })
  if (typeof payload === 'string') throw new Error('Invalid token payload')
  return payload as AuthPayload
}

/**
 * Comprueba que la sesión siga valiendo: versión del token y estado de cuenta.
 *
 * Un reset de contraseña sube `users.token_version`, y cualquier JWT firmado
 * antes queda sin efecto —incluso uno robado que aún no expirara. Es la
 * revocación que no existe en otro lado: los tokens duran 7 días y no hay
 * lista negra.
 *
 * Desde el ciclo 39 la misma consulta trae `account_status`. Sin esto,
 * suspender una cuenta sería cosmético: el suspendido seguiría operando con su
 * token hasta que caducara, una semana después. Y no cuesta una consulta más —
 * es la que ya se hacía, con una columna extra.
 *
 * Devuelve el motivo del rechazo en vez de un booleano, porque a quien está
 * suspendido hay que decírselo: si recibe el mismo "sesión inválida" que quien
 * tiene un token viejo, va a reinstalar la app pensando que está rota.
 */
export type SessionCheck = 'ok' | 'invalid_token' | 'suspended'

export async function checkSession(
  userId: string,
  tokenVersion?: number,
): Promise<SessionCheck> {
  const row = await queryOne<{
    token_version: number
    account_status: string
    borrada: boolean
    vencida: boolean
  }>(
    // Desde el ciclo 43 una suspensión puede tener fecha de fin. La comprobación
    // se hace acá y no solo en el barrido a propósito: el barrido corre cada
    // minuto, y si el proceso estuvo caído puede llevar horas sin pasar. Que
    // alguien siga bloqueado después de cumplir su plazo porque un temporizador
    // no corrió sería convertir un fallo nuestro en una sanción suya.
    `SELECT token_version, account_status, (deleted_at IS NOT NULL) AS borrada,
            (suspended_until IS NOT NULL AND suspended_until <= now()) AS vencida
       FROM users WHERE id = $1`,
    [userId],
  )
  if (!row || row.token_version !== (tokenVersion ?? 0)) return 'invalid_token'
  // Ciclo 66. El borrado ya sube `token_version`, así que ningún token de
  // antes llega hasta acá. Esta línea cubre el caso raro de uno emitido en la
  // misma fracción de segundo, y deja escrito que una lápida no opera.
  if (row.borrada) return 'invalid_token'
  // `PENDING_REVIEW` sí puede entrar: le faltan papeles, no está castigado. Lo
  // que no puede es ponerse en línea, y eso lo corta `POST /gps/online`.
  if (row.account_status === 'SUSPENDED' && !row.vencida) return 'suspended'
  return 'ok'
}

/**
 * Hasta cuándo está suspendido, para poder decírselo.
 *
 * Va aparte de `checkSession` porque el camino normal —cuenta activa— no
 * necesita este dato, y no vale la pena arrastrarlo en cada petición de todo el
 * mundo para usarlo en el puñado de peticiones que se rechazan.
 *
 * `null` en `hasta` con la cuenta suspendida significa indefinida.
 */
export async function getSuspensionInfo(
  userId: string,
): Promise<{ hasta: Date | null; motivo: string | null }> {
  const row = await queryOne<{ suspended_until: Date | null; suspended_reason: string | null }>(
    'SELECT suspended_until, suspended_reason FROM users WHERE id = $1',
    [userId],
  )
  return { hasta: row?.suspended_until ?? null, motivo: row?.suspended_reason ?? null }
}

/**
 * El texto que ve el suspendido.
 *
 * Se le dice cuánto falta, pero NO el motivo que escribió el admin: ese texto
 * es una nota interna —"reincidente, ver reclamo de tal cliente"— y no está
 * redactado para que lo lea el sancionado.
 */
export function mensajeDeSuspension(hasta: Date | null): string {
  if (!hasta) return 'Tu cuenta está suspendida. Escríbenos para resolverlo.'

  const minutos = Math.ceil((hasta.getTime() - Date.now()) / 60_000)
  if (minutos <= 60) {
    const m = Math.max(1, minutos)
    return `Tu cuenta está suspendida. Podrás volver a entrar en ${m} ${m === 1 ? 'minuto' : 'minutos'}.`
  }
  const horas = Math.ceil(minutos / 60)
  if (horas < 48) {
    return `Tu cuenta está suspendida. Podrás volver a entrar en ${horas} ${horas === 1 ? 'hora' : 'horas'}.`
  }
  const dias = Math.ceil(horas / 24)
  return `Tu cuenta está suspendida. Podrás volver a entrar en ${dias} días.`
}

/** @deprecated Usar `checkSession`, que además mira el estado de la cuenta. */
export async function isTokenVersionValid(userId: string, tokenVersion?: number): Promise<boolean> {
  return (await checkSession(userId, tokenVersion)) === 'ok'
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  try {
    const payload = verifyToken(header.slice(7))
    const estado = await checkSession(payload.userId, payload.tokenVersion)
    if (estado === 'suspended') {
      // 403 y no 401: la sesión es válida, lo que no vale es la cuenta. Con 401
      // la app intentaría renovar el token y entraría en bucle.
      const { hasta } = await getSuspensionInfo(payload.userId)
      res.status(403).json({
        error: mensajeDeSuspension(hasta),
        code: 'account_suspended',
        suspendedUntil: hasta?.toISOString() ?? null,
      })
      return
    }
    if (estado !== 'ok') {
      res.status(401).json({ error: 'Invalid token' })
      return
    }
    req.user = payload
    next()
  } catch {
    // Sin detalle del motivo: "expirado" y "firma inválida" son pistas para
    // quien está probando tokens.
    res.status(401).json({ error: 'Invalid token' })
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      // Intento de acceder a algo que no le corresponde: queda registrado. Sin
      // esto, una escalada de privilegios no deja rastro en ningún lado.
      console.warn(
        `[Auth] 403 ${req.method} ${req.originalUrl} — usuario ${req.user?.userId ?? 'anónimo'} ` +
          `con rol ${req.user?.role ?? 'ninguno'}; se requería ${roles.join(' o ')}`,
      )
      res.status(403).json({ error: 'Forbidden' })
      return
    }
    next()
  }
}
