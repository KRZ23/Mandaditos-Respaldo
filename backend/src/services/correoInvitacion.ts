import { enviarCorreo } from './mailer'

// ============================================================
// MANDADITOS SAC - Invitación de repartidor (ciclo 85)
// ============================================================
// Va en su propio archivo y no en `mailer.ts` para que la rama de correos con
// diseño (plan 87), que reescribe ese archivo, no choque con esta. Cuando las
// dos estén en `main`, este correo pasa a la plantilla HTML.

/**
 * El enlace que abre la página para crear la contraseña.
 *
 * Es `https` y no `mandaditos://` a propósito: WhatsApp solo vuelve tocable lo
 * que empieza con `http(s)`, y quien abre el correo en la computadora no tiene
 * la app ahí. La página ofrece abrir la app a quien ya la tiene.
 *
 * `base` sale de `APP_URL` o, si falta, de la petición del admin — el mismo
 * criterio que usan los enlaces de imágenes y de pago.
 */
export function enlaceActivacion(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/activar-cuenta?token=${token}`
}

const fechaLima = (d: Date) =>
  d.toLocaleString('es-PE', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Lima' })

/**
 * Manda la invitación. No lanza, como todo correo (`enviarCorreo`).
 *
 * Firma "Mandaditos" y no el nombre del admin: quien invita es la empresa, y el
 * nombre de una persona del equipo no le sirve de nada al repartidor.
 *
 * @returns si el correo salió. Sin `RESEND_API_KEY` es `false`, y el panel lo
 *   dice para que el admin comparta el enlace por otro medio.
 */
export async function sendDriverInvitationEmail(m: {
  to: string
  firstName: string
  link: string
  expiresAt: Date
}): Promise<boolean> {
  const subject = 'Te invitamos a repartir con Mandaditos'
  const body =
    `Hola, ${m.firstName}:\n\n` +
    `Mandaditos creó tu cuenta de repartidor con este correo. Para entrar, ` +
    `primero crea tu contraseña en este enlace:\n\n` +
    `${m.link}\n\n` +
    `El enlace vence el ${fechaLima(m.expiresAt)} (hora de Perú). Si se te pasa, pídenos uno nuevo.\n\n` +
    `Después:\n` +
    `1. Instala la app de Mandaditos e inicia sesión con este correo y tu contraseña.\n` +
    `2. Acepta los términos para repartidores.\n` +
    `3. Sube tus documentos (DNI, licencia, SOAT, tarjeta de propiedad y registro MTC).\n\n` +
    `Si no esperabas este correo, ignóralo: sin crear la contraseña nadie puede usar la cuenta.`

  return enviarCorreo(m.to, subject, body, 'invitación de repartidor')
}
