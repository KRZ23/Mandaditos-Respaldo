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

/**
 * Enlace que abre la app directamente en la pantalla de recuperación.
 *
 * El scheme (`mandaditos`) está en `mobile/app.json` y queda grabado en el
 * binario al compilar. Un usuario normal no puede copiar el token a mano —son
 * 64 caracteres hex—, así que el correo manda este enlace como vía principal:
 * un toque abre la app, que lo lee con `Linking` y autocompleta el código.
 */
const APP_RESET_SCHEME = 'mandaditos://reset'

export interface PasswordResetMail {
  to: string
  token: string
}

/**
 * Manda el correo de recuperación.
 *
 * Cuerpo con dos caminos: el enlace `mandaditos://` para el teléfono (un toque
 * y la app se abre con el código puesto), y el código en texto como respaldo
 * para quien abre el correo en la web o en un teléfono sin la app instalada.
 *
 * No lanza: un fallo de email no puede tumbar el endpoint que lo llamó —si el
 * correo no sale, el usuario solo vuelve a pedir otro, y el token creado
 * caduca solo a los 30 minutos.
 */
export async function sendPasswordResetEmail({ to, token }: PasswordResetMail): Promise<void> {
  const subject = 'Recupera tu contraseña en Mandaditos'
  const deepLink = `${APP_RESET_SCHEME}?token=${token}`
  const body =
    `Recibimos una solicitud para cambiar tu contraseña.\n\n` +
    `Para restablecerla desde tu teléfono, abre este enlace:\n\n` +
    `${deepLink}\n\n` +
    `Si el enlace no abre la app (estás en la web o el teléfono no tiene la ` +
    `app instalada), ingresa este código en la pantalla de recuperación:\n\n` +
    `${token}\n\n` +
    `El enlace y el código expiran en 30 minutos. Si no fuiste tú, ignora este correo.`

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
