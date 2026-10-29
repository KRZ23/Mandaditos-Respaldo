import { enviarCorreo } from './mailer'
import { plantillaCorreo } from './correoPlantilla'

// ============================================================
// MANDADITOS SAC - Invitación de repartidor (ciclo 85)
// ============================================================
// En su propio archivo y no en `mailer.ts`: nació en otra rama que la
// plantilla (plan 87), y así las dos no se pisaban.
//
// El correo no pide la contraseña: tiene un botón que abre la app, y la
// contraseña se crea ahí (decisión del dueño, 2026-10-29).

/**
 * El enlace del botón: una página que abre la app en la pantalla de crear
 * contraseña.
 *
 * Es `https` y no `mandaditos://` a propósito: Gmail quita los esquemas que no
 * son http(s) de los enlaces, y WhatsApp solo vuelve tocable lo que empieza con
 * `http(s)`.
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
  const subject = 'Confirma tu cuenta de repartidor en Mandaditos'
  const vence = fechaLima(m.expiresAt)
  const pasos = [
    'Toca el botón desde tu teléfono: se abre la app de Mandaditos y ahí creas tu contraseña.',
    'Inicia sesión con este correo y acepta los términos para repartidores.',
    'Sube tus documentos: DNI, licencia, SOAT, tarjeta de propiedad y registro MTC.',
  ]
  const body =
    `Hola, ${m.firstName}:\n\n` +
    `Mandaditos creó tu cuenta de repartidor con este correo. Confírmala desde ` +
    `tu teléfono abriendo este enlace:\n\n` +
    `${m.link}\n\n` +
    pasos.map((p, i) => `${i + 1}. ${p}`).join('\n') +
    `\n\nSi todavía no tienes la app, el enlace te lleva a descargarla.\n\n` +
    `El enlace vence el ${vence} (hora de Perú) y sirve una sola vez. Si se te pasa, pídenos uno nuevo.\n\n` +
    `Si no esperabas este correo, ignóralo: sin confirmar, nadie puede usar la cuenta.`

  const html = plantillaCorreo({
    preencabezado: 'Confirma tu cuenta desde tu teléfono para empezar a repartir.',
    titulo: 'Confirma tu cuenta',
    parrafos: [
      `Hola, ${m.firstName}. Mandaditos creó tu cuenta de repartidor con este correo.`,
      'Toca el botón desde tu teléfono: se abre la app y ahí creas tu contraseña. Si todavía no la tienes, te lleva a descargarla.',
    ],
    boton: { texto: 'Confirmar mi cuenta', url: m.link },
    tabla: [
      ['Después', 'Inicia sesión con este correo y acepta los términos para repartidores.'],
      ['Documentos', 'DNI, licencia, SOAT, tarjeta de propiedad y registro MTC. Los subes desde la app.'],
    ],
    notas: [
      `El botón vence el ${vence} (hora de Perú) y sirve una sola vez. Si se te pasa, pídenos uno nuevo.`,
      'Si no esperabas este correo, ignóralo: sin confirmar, nadie puede usar la cuenta.',
    ],
    motivo: 'Te escribimos porque Mandaditos te dio de alta como repartidor.',
  })

  return enviarCorreo(m.to, subject, body, 'invitación de repartidor', html)
}
