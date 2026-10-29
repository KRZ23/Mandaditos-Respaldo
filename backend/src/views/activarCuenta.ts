import { APP, escapar, envolverPagina } from './legalLayout'

// ============================================================
// Página puente: del correo a la app (ciclo 85)
// ============================================================
// El botón del correo no puede apuntar a `mandaditos://` directamente: Gmail
// quita de los enlaces los esquemas que no son http(s), y WhatsApp no los
// vuelve tocables. Así que apunta acá, y esta página abre la app en la pantalla
// de crear contraseña. La contraseña se escribe en la app, no en la web.
//
// En Android se intenta abrir sola (un `intent://`, que si la app no está
// manda a esta misma página con `sinapp=1`). Si el navegador no la deja abrirse
// sin un toque, queda el botón.

/** El identificador de la app en Play (`mobile/app.json`). */
const PAQUETE = process.env.ANDROID_PACKAGE ?? 'pe.mandaditos.app'
const PLAY = `https://play.google.com/store/apps/details?id=${PAQUETE}`

type Vista =
  | {
      estado: 'abrir'
      token: string
      firstName: string
      invitacionPendiente: boolean
      /** Chrome en Android entiende `intent://`; el resto, solo el esquema. */
      android: boolean
      /** Volvió acá porque el intent no encontró la app. */
      sinApp: boolean
      /** La URL de esta página, para el regreso del intent. */
      urlPagina: string
    }
  | { estado: 'vencido' }
  | { estado: 'falla' }

/**
 * El enlace que abre la pantalla de nueva contraseña. Con `bienvenida=1` la app
 * la titula "Confirma tu cuenta" en vez de "Nueva contraseña".
 */
export function enlaceApp(token: string, bienvenida: boolean): string {
  return `mandaditos://reset?token=${encodeURIComponent(token)}${bienvenida ? '&bienvenida=1' : ''}`
}

/**
 * El mismo enlace en forma de intent de Android: abre la app si está y, si no,
 * vuelve a `fallback` en lugar de mostrar un error del navegador.
 */
function enlaceIntent(token: string, bienvenida: boolean, fallback: string): string {
  const ruta = enlaceApp(token, bienvenida).replace(/^mandaditos:\/\//, '')
  return (
    `intent://${ruta}#Intent;scheme=mandaditos;package=${PAQUETE};` +
    `S.browser_fallback_url=${encodeURIComponent(fallback)};end`
  )
}

const BOTON_SECUNDARIO =
  'display:block;margin-top:12px;padding:13px;text-align:center;border-radius:12px;' +
  'border:1px solid #F0E6F6;background:#FFFFFF;color:#1A1853;font-weight:700;text-decoration:none'
const BOTON_PRIMARIO =
  'display:block;margin-top:20px;padding:14px;text-align:center;border-radius:12px;' +
  'background:#F15A24;color:#FFFFFF;font-weight:700;font-size:16px;text-decoration:none'

export function paginaActivacion(vista: Vista): string {
  if (vista.estado === 'vencido') {
    return envolverPagina({
      titulo: 'Este enlace ya no sirve',
      logo: true,
      contenido: `<div class="tarjeta">
        <p>El enlace venció o ya se usó. Cada enlace sirve una sola vez.</p>
        <p>Si te invitaron a repartir, pídele a ${APP} un enlace nuevo. Si
           estabas cambiando tu contraseña, vuelve a pedirlo desde la app con
           <strong>¿Olvidaste tu contraseña?</strong></p>
      </div>`,
    })
  }

  if (vista.estado === 'falla') {
    return envolverPagina({
      titulo: 'Algo falló',
      logo: true,
      contenido: `<div class="tarjeta">
        <p class="aviso error">No pudimos abrir tu enlace. Sigue sirviendo: prueba de nuevo en un rato.</p>
      </div>`,
    })
  }

  const enlace = vista.android
    ? enlaceIntent(vista.token, vista.invitacionPendiente, `${vista.urlPagina}&sinapp=1`)
    : enlaceApp(vista.token, vista.invitacionPendiente)

  const titulo = vista.invitacionPendiente ? 'Confirma tu cuenta' : 'Cambia tu contraseña'
  const intro = vista.invitacionPendiente
    ? `Hola, ${escapar(vista.firstName)}. Toca el botón para abrir ${APP} y crear ahí la contraseña de tu cuenta de repartidor.`
    : `Hola, ${escapar(vista.firstName)}. Toca el botón para abrir ${APP} y elegir tu contraseña nueva.`

  const sinApp = vista.sinApp
    ? `<p class="aviso error">No encontramos la app en este teléfono. Instálala y vuelve a tocar el enlace del correo.</p>`
    : ''

  return envolverPagina({
    titulo,
    // Solo en Android y solo la primera vez: tras volver con `sinapp=1`,
    // intentarlo de nuevo sería un bucle.
    cabecera:
      vista.android && !vista.sinApp
        ? `<meta http-equiv="refresh" content="0;url=${escapar(enlace)}" />`
        : undefined,
    logo: true,
      contenido: `<div class="tarjeta">
      ${sinApp}
      <p>${intro}</p>
      <a href="${escapar(enlace)}" style="${BOTON_PRIMARIO}">Abrir ${APP}</a>
      <a href="${escapar(PLAY)}" style="${BOTON_SECUNDARIO}">¿No tienes la app? Descárgala</a>
      <p style="margin-top:16px;font-size:13px;color:#64748B">Abre este enlace en el teléfono
         donde vas a usar ${APP}. El enlace sirve una sola vez.</p>
    </div>`,
  })
}
