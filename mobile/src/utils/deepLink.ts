/**
 * Extrae el token de `mandaditos://reset?token=…`, el enlace que manda el
 * correo de recuperación. Sin match devuelve `undefined`: quien llama decide.
 *
 * El `URL` global funciona con schemes propios en Hermes.
 */
export function extractResetToken(url: string | null): string | undefined {
  if (!url) return undefined
  try {
    const { searchParams } = new URL(url)
    const token = searchParams.get('token')
    return token && token.length > 0 ? token : undefined
  } catch {
    return undefined
  }
}

/**
 * Ciclo 85: el enlace de invitación de un repartidor lleva `bienvenida=1`. Es el
 * mismo token de un solo uso que el de recuperación —crear la primera
 * contraseña y cambiarla son la misma operación—, pero la pantalla tiene que
 * decir "Confirma tu cuenta" y no "Nueva contraseña".
 */
export function isWelcomeLink(url: string | null): boolean {
  if (!url) return false
  try {
    return new URL(url).searchParams.get('bienvenida') === '1'
  } catch {
    return false
  }
}
