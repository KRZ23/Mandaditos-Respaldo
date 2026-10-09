// ============================================================
// MANDADITOS SAC - Envío de correo
// ============================================================
// Railway (donde vive el backend) bloquea SMTP saliente en Free/Trial/Hobby:
// solo lo permite en plan Pro. Por eso el correo va por la API HTTPS de Zoho
// CPaaS —antes ZeptoMail— (plan 76), y no por el Zoho Mail del dominio, que
// solo envía por SMTP. Resend quedó fuera: nunca se configuró, y dos
// proveedores son dos lugares donde mirar cuando un correo no llega.

const TOKEN_CRUDO = (process.env.ZEPTOMAIL_TOKEN ?? '').trim()
/**
 * La consola de CPaaS muestra la clave con el prefijo `Zoho-enczapikey`; se
 * acepta con o sin él. El marcador que deja la configuración inicial cuenta
 * como "sin clave": mejor correo en consola que un 401 en cada envío.
 */
const TOKEN =
  !TOKEN_CRUDO || TOKEN_CRUDO.startsWith('PEGA_AQUI')
    ? null
    : TOKEN_CRUDO.replace(/^Zoho-enczapikey\s+/i, '')
const URL_API = process.env.ZEPTOMAIL_URL ?? 'https://cpaas.zoho.com/v1.1/email'
const FROM_ADDRESS = process.env.MAIL_FROM ?? 'no-reply@codigma.pe'
const FROM_NAME = process.env.MAIL_FROM_NAME ?? 'Mandaditos'

if (!TOKEN && process.env.NODE_ENV === 'production') {
  console.warn('[MAIL] Sin ZEPTOMAIL_TOKEN: los correos solo se imprimen en el log y nadie los recibe.')
}

/** Sin clave (desarrollo): el "correo" se imprime en consola. */
function logFallback(to: string, subject: string, body: string): void {
  console.log(`\n[MAIL] → ${to} (sin ZEPTOMAIL_TOKEN, correo solo en consola)`)
  console.log(`[MAIL] Asunto: ${subject}`)
  console.log(`[MAIL] ${body.replace(/\n/g, '\n[MAIL] ')}\n`)
}

/**
 * El único punto de envío. **Nunca lanza**: quien llama ya guardó lo suyo (el
 * token de recuperación, el reclamo) y un correo que no sale no puede
 * convertirse en un error para el usuario. Si falla, queda en el log y el
 * usuario pide otro.
 *
 * @returns si Zoho aceptó el correo. Lo usa el script de prueba.
 */
export async function enviarCorreo(to: string, subject: string, textbody: string, contexto: string): Promise<boolean> {
  if (!TOKEN) {
    logFallback(to, subject, textbody)
    return false
  }
  try {
    const res = await fetch(URL_API, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Zoho-enczapikey ${TOKEN}`,
      },
      body: JSON.stringify({
        from: { address: FROM_ADDRESS, name: FROM_NAME },
        to: [{ email_address: { address: to } }],
        subject,
        textbody,
      }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      // El cuerpo de error de Zoho dice qué falló (remitente no verificado,
      // clave inválida, sin créditos). No trae datos del destinatario.
      console.error(`[MAIL] ${contexto}: Zoho respondió ${res.status}`, (await res.text()).slice(0, 500))
      return false
    }
    return true
  } catch (err) {
    console.error(`[MAIL] ${contexto}: no se pudo contactar a Zoho`, err)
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

  await enviarCorreo(to, subject, body, 'recuperación de contraseña')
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

  await enviarCorreo(m.to, subject, body, 'constancia de reclamo')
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
  await enviarCorreo(to, subject, body, 'código de verificación')
}

/**
 * Alguien intentó registrarse con un correo que ya tiene cuenta.
 *
 * El registro responde igual que si fuera nuevo —para no revelar qué correos
 * existen—, así que la única forma de que el dueño real sepa qué pasó es
 * decírselo a él. No lleva código: la cuenta ya es suya.
 */
export async function sendAccountExistsEmail(to: string): Promise<void> {
  const subject = 'Ya tienes una cuenta en Mandaditos'
  const body =
    `Hola,\n\n` +
    `Alguien intentó crear una cuenta en Mandaditos con este correo, pero ya tienes una.\n\n` +
    `Si fuiste tú, inicia sesión en la app. Si no recuerdas tu contraseña, usa ` +
    `"¿Olvidaste tu contraseña?" en la pantalla de inicio.\n\n` +
    `Si no fuiste tú, no tienes que hacer nada: tu cuenta sigue igual.`
  await enviarCorreo(to, subject, body, 'aviso de cuenta existente')
}
