import { Resend } from 'resend'

// ============================================================
// MANDADITOS SAC - Envío de correo
// ============================================================
// Railway (donde vive el backend) bloquea SMTP saliente en Free/Trial/Hobby:
// solo lo permite en plan Pro. Por eso el correo va por Resend, que es una API
// HTTPS (puerto 443, nunca bloqueado) y además es la opción que Railway
// recomienda. 3,000 emails/mes en el plan gratis.

const API_KEY = process.env.RESEND_API_KEY
const FROM = process.env.RESEND_FROM_EMAIL ?? 'Mandaditos <onboarding@resend.dev>'

let client: Resend | null = null
if (API_KEY) client = new Resend(API_KEY)

/** En desarrollo no hay API key: el "correo" se imprime en consola. */
function logFallback(to: string, subject: string, body: string): void {
  console.log(`\n[MAIL] → ${to} (sin RESEND_API_KEY, correo solo en consola)`)
  console.log(`[MAIL] Asunto: ${subject}`)
  console.log(`[MAIL] ${body.replace(/\n/g, '\n[MAIL] ')}\n`)
}

export interface PasswordResetMail {
  to: string
  token: string
  resetUrl?: string
}

/**
 * Manda el correo de recuperación.
 *
 * `resetUrl` es opcional: el token es lo que el móvil necesita. Si `APP_URL`
 * está configurado, se arma un enlace clicable en el cuerpo además del token.
 * No lanza: un fallo de email no puede tumbar el endpoint que lo llamó —si el
 * correo no sale, el usuario solo vuelve a pedir otro, y el token creado
 * caduca solo a los 30 minutos.
 */
export async function sendPasswordResetEmail({ to, token, resetUrl }: PasswordResetMail): Promise<void> {
  const subject = 'Recupera tu contraseña en Mandaditos'
  const body = resetUrl
    ? `Recibimos una solicitud para cambiar tu contraseña.\n\n` +
      `Tu código de recuperación: ${token}\n\n` +
      `Si estás en la app, ingresa ese código en la pantalla de recuperación. ` +
      `Si estás en la web, abre este enlace:\n${resetUrl}\n\n` +
      `Este código expira en 30 minutos. Si no fuiste tú, ignora este correo.`
    : `Recibimos una solicitud para cambiar tu contraseña.\n\n` +
      `Tu código de recuperación: ${token}\n\n` +
      `Ingrésalo en la app de Mandaditos junto con tu contraseña nueva. ` +
      `Este código expira en 30 minutos. Si no fuiste tú, ignora este correo.`

  if (!client) {
    logFallback(to, subject, body)
    return
  }

  const { error } = await client.emails.send({
    from: FROM,
    to,
    subject,
    text: body,
  })
  if (error) console.error('[MAIL] error enviando correo de recuperación:', error)
}
