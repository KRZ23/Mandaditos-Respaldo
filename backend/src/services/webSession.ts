// ============================================================
// Sesión del panel web: el refresh en una cookie HttpOnly
// ============================================================
// El panel de comercios guardaba el access y el refresh en `localStorage`, que
// cualquier script de la página puede leer: un XSS se llevaba una sesión de
// 30 días. En el navegador no hay Keystore; lo equivalente es una cookie
// `HttpOnly`, que el JavaScript no ve.
//
// Solo cambia para quien se anuncia con `X-Mandaditos-Client: web`. La app
// móvil sigue recibiendo el refresh en el JSON y lo guarda en SecureStore.
//
// - `SameSite=Strict`: el navegador no la manda desde otro sitio, así que una
//   página hostil no puede disparar `/auth/refresh` con ella (CSRF). El panel
//   (comercios.*) y la API (api.*) son el mismo sitio, así que a ellos sí.
// - `Path=/auth`: no viaja en el resto de peticiones.
// - La cabecera propia obliga a un preflight de CORS: solo los orígenes de
//   `CORS_ORIGINS` pasan.

import type { Request, Response } from 'express'
import { REFRESH_TTL_SEGUNDOS } from './refreshTokens'

const COOKIE = 'mdt_refresh'
const CABECERA = 'x-mandaditos-client'

export function esClienteWeb(req: Request): boolean {
  return req.get(CABECERA) === 'web'
}

/** El refresh que mandó el navegador en su cookie, o null. */
export function refreshDeCookie(req: Request): string | null {
  const crudo = req.headers.cookie
  if (!crudo) return null
  for (const parte of crudo.split(';')) {
    const [nombre, ...valor] = parte.trim().split('=')
    if (nombre === COOKIE) return decodeURIComponent(valor.join('=')) || null
  }
  return null
}

const opciones = {
  httpOnly: true,
  // Chrome y Firefox aceptan `Secure` en http://localhost, así que vale
  // también en desarrollo.
  secure: true,
  sameSite: 'strict' as const,
  path: '/auth',
}

export function ponerCookieRefresh(res: Response, refreshToken: string): void {
  res.cookie(COOKIE, refreshToken, { ...opciones, maxAge: REFRESH_TTL_SEGUNDOS * 1000 })
}

export function borrarCookieRefresh(res: Response): void {
  res.clearCookie(COOKIE, opciones)
}

/**
 * Responde con una sesión nueva. Al panel web le pone el refresh en la cookie
 * y lo saca del cuerpo, para que nunca llegue al JavaScript de la página.
 */
export function responderSesion<T extends { refreshToken: string }>(
  req: Request,
  res: Response,
  sesion: T,
): void {
  if (!esClienteWeb(req)) {
    res.json(sesion)
    return
  }
  const { refreshToken, ...sinRefresh } = sesion
  ponerCookieRefresh(res, refreshToken)
  res.json(sinRefresh)
}
