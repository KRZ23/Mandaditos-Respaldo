// ============================================================
// Verificar el idToken de "Continuar con Google" (plan 90)
// ============================================================
// La app recibe un idToken del selector de cuentas del teléfono y lo manda
// tal cual. Aquí se comprueban firma, emisor, vencimiento y audiencia con la
// librería oficial: no se escribe criptografía a mano.

import { OAuth2Client } from 'google-auth-library'

export interface IdentidadGoogle {
  /** `sub`: la identidad estable. El correo puede cambiar; esto no. */
  sub: string
  /** En minúsculas, como se guardan los correos. */
  email: string
  firstName: string
  lastName: string
}

/** Cualquier motivo de rechazo. La app no recibe el detalle. */
export class TokenGoogleInvalido extends Error {
  constructor(motivo: string) {
    super(motivo)
  }
}

/** Sin `GOOGLE_CLIENT_IDS` el endpoint responde 503; no se inventa un valor. */
export function clientIdsGoogle(): string[] {
  return (process.env.GOOGLE_CLIENT_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

const cliente = new OAuth2Client()

async function verificarConGoogle(idToken: string): Promise<IdentidadGoogle> {
  const audiencias = clientIdsGoogle()
  let payload
  try {
    // Web + Android (+ iOS el día que exista): cada plataforma puede emitir
    // para su client ID, y los tres son nuestros.
    const ticket = await cliente.verifyIdToken({ idToken, audience: audiencias })
    payload = ticket.getPayload()
  } catch (err) {
    throw new TokenGoogleInvalido(`verifyIdToken: ${(err as Error).message}`)
  }
  // `email_verified` se exige aunque Google lo garantice para Gmail: una cuenta
  // de Workspace puede tener un correo sin verificar, y enlazar por un correo
  // que nadie comprobó es el agujero que el ciclo 76 cerró.
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new TokenGoogleInvalido('sin sub, sin correo o correo sin verificar')
  }
  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    firstName: (payload.given_name ?? '').trim(),
    lastName: (payload.family_name ?? '').trim(),
  }
}

let verificador: (idToken: string) => Promise<IdentidadGoogle> = verificarConGoogle

export function verificarIdTokenGoogle(idToken: string): Promise<IdentidadGoogle> {
  return verificador(idToken)
}

/** Solo para pruebas: reemplaza la llamada a Google por un doble. */
export function usarVerificadorGoogle(fn: ((idToken: string) => Promise<IdentidadGoogle>) | null): void {
  verificador = fn ?? verificarConGoogle
}
