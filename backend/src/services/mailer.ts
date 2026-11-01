// ============================================================
// MANDADITOS SAC - Envío de correo
// ============================================================
// Railway (donde vive el backend) bloquea SMTP saliente en Free/Trial/Hobby:
// solo lo permite en plan Pro. Por eso el correo va por la API HTTPS de Resend,
// y no por el Zoho Mail del dominio, que solo envía por SMTP. Zoho CPaaS (plan
// 76) se dejó: el envío transaccional no venía en el plan de Zoho Mail.

import { SOPORTE } from '../views/legalLayout'
import { plantillaCorreo } from './correoPlantilla'

const KEY_CRUDA = (process.env.RESEND_API_KEY ?? '').trim()
/**
 * El marcador que deja la configuración inicial cuenta como "sin clave": mejor
 * correo en consola que un 401 en cada envío.
 */
const API_KEY = !KEY_CRUDA || KEY_CRUDA.startsWith('PEGA_AQUI') ? null : KEY_CRUDA
const URL_API = 'https://api.resend.com/emails'
const FROM_ADDRESS = process.env.MAIL_FROM ?? 'no-reply.mandaditos@codigma.pe'
const FROM_NAME = process.env.MAIL_FROM_NAME ?? 'Mandaditos'

if (!API_KEY && process.env.NODE_ENV === 'production') {
  console.warn('[MAIL] Sin RESEND_API_KEY: los correos solo se imprimen en el log y nadie los recibe.')
}

/**
 * Sin clave (desarrollo): el "correo" se imprime en consola. Solo el texto: el
 * HTML se mira con `scripts/vista-correos.ts`.
 */
function logFallback(to: string, subject: string, body: string): void {
  console.log(`\n[MAIL] → ${to} (sin RESEND_API_KEY, correo solo en consola)`)
  console.log(`[MAIL] Asunto: ${subject}`)
  console.log(`[MAIL] ${body.replace(/\n/g, '\n[MAIL] ')}\n`)
}

/**
 * El único punto de envío. **Nunca lanza**: quien llama ya guardó lo suyo (el
 * token de recuperación, el reclamo) y un correo que no sale no puede
 * convertirse en un error para el usuario. Si falla, queda en el log y el
 * usuario pide otro.
 *
 * Ciclo 87: con `html` el correo sale con las dos versiones
 * (`multipart/alternative`). El texto se manda siempre: es lo que ve quien no
 * muestra HTML, y lo que leen los filtros de spam para decidir.
 *
 * @returns si Resend aceptó el correo. Lo usa el script de prueba.
 */
export async function enviarCorreo(
  to: string,
  subject: string,
  textbody: string,
  contexto: string,
  html?: string,
): Promise<boolean> {
  if (!API_KEY) {
    logFallback(to, subject, textbody)
    return false
  }
  try {
    const res = await fetch(URL_API, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        from: `${FROM_NAME} <${FROM_ADDRESS}>`,
        to: [to],
        // El remitente no tiene buzón: quien responde llega a soporte, el
        // mismo correo que publican la política y el Libro de Reclamaciones.
        reply_to: SOPORTE,
        subject,
        text: textbody,
        ...(html ? { html } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      // El cuerpo de error de Resend dice qué falló (dominio no verificado,
      // clave inválida, límite diario). No trae datos del destinatario.
      console.error(`[MAIL] ${contexto}: Resend respondió ${res.status}`, (await res.text()).slice(0, 500))
      return false
    }
    return true
  } catch (err) {
    console.error(`[MAIL] ${contexto}: no se pudo contactar a Resend`, err)
    return false
  }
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

  // Ciclo 85: el botón va a la página puente `/activar-cuenta`, que abre la
  // app. Un botón `mandaditos://` no hace nada en Gmail —quita de los enlaces
  // los esquemas que no son http(s)—. Sin `APP_URL` no hay página pública y
  // queda el esquema. El código sigue debajo como respaldo.
  const base = process.env.APP_URL?.trim().replace(/\/$/, '')
  const botonUrl = base ? `${base}/activar-cuenta?token=${token}` : deepLink
  const html = plantillaCorreo({
    preencabezado: 'Tu enlace para cambiar la contraseña vence en 30 minutos.',
    titulo: 'Cambia tu contraseña',
    parrafos: [
      'Recibimos una solicitud para cambiar la contraseña de tu cuenta.',
      'Abre este correo en el teléfono donde tienes la app y toca el botón.',
    ],
    boton: { texto: 'Cambiar contraseña en la app', url: botonUrl },
    codigo: { valor: token, etiqueta: 'Si el botón no abre la app, copia este código', chico: true },
    notas: [
      'El botón y el código vencen en 30 minutos y sirven una sola vez.',
      'Si no fuiste tú, ignora este correo: tu contraseña sigue igual.',
    ],
    motivo: 'Te escribimos porque alguien pidió cambiar la contraseña de esta cuenta.',
  })

  await enviarCorreo(to, subject, body, 'recuperación de contraseña', html)
}

// ============================================================
// Constancia del Libro de Reclamaciones (ciclo 77)
// ============================================================

export interface ClaimReceiptMail {
  to: string
  code: string
  kind: 'RECLAMO' | 'QUEJA'
  proveedor: string
  registradoEl: Date
  respondeAntesDe: Date
  resumen: [string, string][]
}

const fechaLima = (d: Date) =>
  d.toLocaleString('es-PE', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Lima' })

/**
 * Manda al reclamante la constancia con el código único.
 *
 * El reglamento del Libro obliga a entregarla; la web la muestra en pantalla,
 * pero sin el correo no queda prueba de que llegó. No lanza, por lo mismo que
 * la recuperación de contraseña: el reclamo ya está guardado y un fallo del
 * correo no puede convertirlo en un error para quien reclamó.
 */
export async function sendClaimReceiptEmail(m: ClaimReceiptMail): Promise<void> {
  const tipo = m.kind === 'RECLAMO' ? 'reclamo' : 'queja'
  const subject = `Constancia de tu ${tipo} ${m.code} · Libro de Reclamaciones`
  const body =
    `Registramos tu ${tipo} en el Libro de Reclamaciones de ${m.proveedor}.\n\n` +
    `Código: ${m.code}\n` +
    `Fecha de registro: ${fechaLima(m.registradoEl)}\n` +
    `Te respondemos a este correo a más tardar el ${m.respondeAntesDe.toLocaleDateString('es-PE', { dateStyle: 'long', timeZone: 'America/Lima' })}.\n\n` +
    m.resumen.map(([k, v]) => `${k}: ${v}`).join('\n') +
    `\n\nPresentar un reclamo no te impide acudir a otras vías de solución de controversias ` +
    `ni es requisito previo para denunciar ante el INDECOPI.`

  const respondeAntes = m.respondeAntesDe.toLocaleDateString('es-PE', {
    dateStyle: 'long',
    timeZone: 'America/Lima',
  })
  const html = plantillaCorreo({
    preencabezado: `Código ${m.code}. Te respondemos a más tardar el ${respondeAntes}.`,
    titulo: m.kind === 'RECLAMO' ? 'Registramos tu reclamo' : 'Registramos tu queja',
    parrafos: [`Tu ${tipo} quedó registrado en el Libro de Reclamaciones de ${m.proveedor}. Guarda este correo: es tu constancia.`],
    codigo: { valor: m.code, etiqueta: `Código de tu ${tipo}` },
    tabla: [
      ['Fecha de registro', fechaLima(m.registradoEl)],
      ['Respuesta a más tardar', respondeAntes],
      ...m.resumen,
    ],
    notas: [
      'Te respondemos a este mismo correo.',
      'Presentar un reclamo no te impide acudir a otras vías de solución de controversias ni es requisito previo para denunciar ante el INDECOPI.',
    ],
    motivo: 'Te escribimos porque registraste un reclamo o una queja con este correo.',
  })

  await enviarCorreo(m.to, subject, body, 'constancia de reclamo', html)
}

// ============================================================
// Verificación de correo (ciclo 76)
// ============================================================

/** El código de 6 dígitos que confirma que el buzón es de quien se registra. */
export async function sendVerificationCodeEmail(to: string, codigo: string): Promise<void> {
  const subject = `Tu código de Mandaditos: ${codigo}`
  const body =
    `Hola,\n\n` +
    `Tu código para confirmar tu correo en Mandaditos es:\n\n` +
    `${codigo}\n\n` +
    `Vence en 10 minutos. Si no fuiste tú quien creó la cuenta, ignora este correo: ` +
    `sin el código nadie puede usarla.`
  const html = plantillaCorreo({
    preencabezado: `Tu código es ${codigo}. Vence en 10 minutos.`,
    titulo: 'Confirma tu correo',
    parrafos: ['Escribe este código en la app para terminar de crear tu cuenta.'],
    codigo: { valor: codigo },
    notas: [
      'Vence en 10 minutos.',
      'Si no fuiste tú quien creó la cuenta, ignora este correo: sin el código nadie puede usarla.',
    ],
    motivo: 'Te escribimos porque alguien creó una cuenta de Mandaditos con este correo.',
  })
  await enviarCorreo(to, subject, body, 'código de verificación', html)
}

/**
 * Alguien intentó registrarse con un correo que ya tiene cuenta.
 *
 * El registro responde igual que si fuera nuevo —para no revelar qué correos
 * existen—, así que la única forma de que el dueño real sepa qué pasó es
 * decírselo a él. No lleva código: la cuenta ya es suya.
 */
export async function sendAccountExistsEmail(
  to: string,
  { esComercio = false }: { esComercio?: boolean } = {},
): Promise<void> {
  const subject = 'Ya tienes una cuenta en Mandaditos'
  // La cuenta de un comercio también sirve para pedir: no hace falta otra.
  const comoEntrar = esComercio
    ? [
        'Este correo ya es la cuenta de tu comercio, y esa misma cuenta sirve para pedir como cliente.',
        'Inicia sesión en la app con tu correo y contraseña del panel, abre el menú y toca “Pasar a modo cliente”. Para volver, “Pasar a modo comercio” en tu perfil. El panel web sigue abierto mientras tanto.',
      ]
    : [
        'Si fuiste tú, inicia sesión en la app. Si no recuerdas tu contraseña, usa “¿Olvidaste tu contraseña?” en la pantalla de inicio.',
      ]
  const body =
    `Hola,\n\n` +
    `Alguien intentó crear una cuenta en Mandaditos con este correo, pero ya tienes una.\n\n` +
    comoEntrar.map((p) => p.replace(/[“”]/g, '"')).join('\n\n') +
    `\n\nSi no fuiste tú, no tienes que hacer nada: tu cuenta sigue igual.`
  const html = plantillaCorreo({
    preencabezado: 'Alguien intentó registrarse con tu correo. Tu cuenta sigue igual.',
    titulo: 'Ya tienes una cuenta',
    parrafos: [
      'Alguien intentó crear una cuenta en Mandaditos con este correo, pero ya tienes una.',
      ...comoEntrar,
    ],
    notas: ['Si no fuiste tú, no tienes que hacer nada: tu cuenta sigue igual.'],
    motivo: 'Te escribimos porque se intentó registrar una cuenta con este correo.',
  })
  await enviarCorreo(to, subject, body, 'aviso de cuenta existente', html)
}
