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

/** Sigue siendo largo. Acortarlo pide tokens de refresco, que no existen todavía. */
const JWT_EXPIRES_IN = '7d'

export interface AuthPayload {
  userId: string
  email: string
  role: 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN'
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
 * Comprueba que la versión de sesión del token siga siendo la vigente.
 *
 * Un reset de contraseña sube `users.token_version`, y cualquier JWT firmado
 * antes queda sin efecto —incluso uno robado que aún no expirara. Es la
 * revocación que no existe en otro lado: los tokens duran 7 días y no hay
 * lista negra.
 *
 * Devuelve `false` si el usuario ya no existe (la cuenta se borró) o si el
 * token trae una versión vieja. Quien llama decide cómo responder.
 */
export async function isTokenVersionValid(userId: string, tokenVersion?: number): Promise<boolean> {
  const row = await queryOne<{ token_version: number }>(
    'SELECT token_version FROM users WHERE id = $1',
    [userId],
  )
  return !!row && row.token_version === (tokenVersion ?? 0)
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  try {
    const payload = verifyToken(header.slice(7))
    if (!(await isTokenVersionValid(payload.userId, payload.tokenVersion))) {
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
