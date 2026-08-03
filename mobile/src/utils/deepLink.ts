/**
 * Extrae el token de `mandaditos://reset?token=…`, el enlace que manda el
 * correo de recuperación. Sin match devuelve `undefined`: quien llama decide.
 *
 * El `URL` global funciona con schemes propios en Hermes —ya se usa igual en
 * PaymentScreen para parsear la respuesta de Stripe—.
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
