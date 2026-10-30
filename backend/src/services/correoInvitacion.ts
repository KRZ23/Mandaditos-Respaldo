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

/**
 * El enlace del correo de un comercio: el login del panel web con el token, que
 * lo abre directo en "Nueva contraseña".
 *
 * Al panel y no a `/activar-cuenta`: esa página abre la app móvil, y la cuenta
 * de un comercio se usa en el panel. Sin `MERCHANT_PANEL_URL` no hay a dónde
 * mandar el botón y el correo lleva solo el código.
 */
export function enlacePanelComercio(token: string): string | null {
  const panel = process.env.MERCHANT_PANEL_URL?.trim().replace(/\/$/, '')
  return panel ? `${panel}/login?token=${token}` : null
}

/**
 * Bienvenida del comercio que da de alta el admin, con un enlace para que el
 * dueño cree SU contraseña.
 *
 * Existe porque la contraseña que escribía el admin en la app llegaba alterada
 * o con un error que nadie podía ver —el campo la ocultaba, sin repetirla ni
 * mostrarla—, y el comercio recibía "credenciales inválidas" el primer día
 * sin forma de saber por qué. Con el enlace, lo que haya escrito el admin deja
 * de importar.
 *
 * @returns si el correo salió. Sin `RESEND_API_KEY` es `false`.
 */
export async function sendMerchantInvitationEmail(m: {
  to: string
  firstName: string
  merchantName: string
  token: string
  expiresAt: Date
}): Promise<boolean> {
  const subject = `Tu panel de ${m.merchantName} en Mandaditos`
  const vence = fechaLima(m.expiresAt)
  const link = enlacePanelComercio(m.token)
  const body =
    `Hola, ${m.firstName}:\n\n` +
    `Mandaditos creó la cuenta de ${m.merchantName} con este correo. ` +
    `Crea tu contraseña para entrar al panel de comercios:\n\n` +
    (link ? `${link}\n\n` : '') +
    `Si el enlace no abre, entra al panel, toca "Olvidé mi contraseña" > ` +
    `"Ya tengo un código" y pega este código:\n\n${m.token}\n\n` +
    `Vence el ${vence} (hora de Perú) y sirve una sola vez. Si se te pasa, ` +
    `usa "Olvidé mi contraseña" en el panel.\n\n` +
    `Si no esperabas este correo, ignóralo.`

  const html = plantillaCorreo({
    preencabezado: `Crea tu contraseña para entrar al panel de ${m.merchantName}.`,
    titulo: 'Crea tu contraseña',
    parrafos: [
      `Hola, ${m.firstName}. Mandaditos creó la cuenta de ${m.merchantName} con este correo.`,
      'Toca el botón para crear tu contraseña. Después entras al panel de comercios con este correo y esa contraseña.',
    ],
    ...(link ? { boton: { texto: 'Crear mi contraseña', url: link } } : {}),
    codigo: { valor: m.token, etiqueta: 'Si el botón no abre, pega este código en el panel', chico: true },
    notas: [
      `El botón y el código vencen el ${vence} (hora de Perú) y sirven una sola vez.`,
      'Si se te pasa, usa "Olvidé mi contraseña" en el panel.',
    ],
    motivo: 'Te escribimos porque Mandaditos dio de alta tu comercio.',
  })

  return enviarCorreo(m.to, subject, body, 'invitación de comercio', html)
}
