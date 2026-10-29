import { APP, escapar, envolverPagina } from './legalLayout'

// ============================================================
// Página pública para crear o cambiar la contraseña (ciclo 85)
// ============================================================
// La abre el enlace de invitación del repartidor y, más adelante, también el de
// "olvidé mi contraseña" (plan 87). Es una página web y no solo el enlace
// `mandaditos://` porque ese no se puede tocar desde WhatsApp ni sirve en una
// computadora. A quien ya tiene la app se le ofrece abrirla desde acá.

type Vista =
  | {
      estado: 'formulario'
      token: string
      email: string
      firstName: string
      invitacionPendiente: boolean
      error?: string
    }
  | { estado: 'listo'; email: string; invitacionPendiente: boolean }
  | { estado: 'vencido' }
  | { estado: 'limite' }
  | { estado: 'falla' }

/** El enlace que abre la app en la pantalla de nueva contraseña. */
const enlaceApp = (token: string) => `mandaditos://reset?token=${encodeURIComponent(token)}`

/**
 * El botón secundario va con estilo en línea: las páginas públicas comparten
 * hoja de estilos (`legalLayout.ts`), y un estilo que solo usa esta página no
 * tiene por qué vivir ahí.
 */
const BOTON_SECUNDARIO =
  'display:block;margin-top:12px;padding:13px;text-align:center;border-radius:12px;' +
  'border:1px solid #F0E6F6;background:#FFFFFF;color:#1A1853;font-weight:700;text-decoration:none'

export function paginaActivacion(vista: Vista): string {
  if (vista.estado === 'vencido') {
    return envolverPagina({
      titulo: 'Este enlace ya no sirve',
      contenido: `<div class="tarjeta">
        <p>El enlace venció o ya se usó. Cada enlace sirve una sola vez.</p>
        <p>Si te invitaron a repartir, pídele a ${APP} un enlace nuevo. Si
           estabas cambiando tu contraseña, vuelve a pedirlo desde la app con
           <strong>¿Olvidaste tu contraseña?</strong></p>
      </div>`,
    })
  }

  if (vista.estado === 'limite' || vista.estado === 'falla') {
    const mensaje =
      vista.estado === 'limite'
        ? 'Hubo demasiados intentos seguidos. Espera unos minutos y vuelve a abrir el enlace.'
        : 'No pudimos guardar tu contraseña. Tu enlace sigue sirviendo: prueba de nuevo en un rato.'
    return envolverPagina({
      titulo: vista.estado === 'limite' ? 'Demasiados intentos' : 'Algo falló',
      contenido: `<div class="tarjeta"><p class="aviso error">${mensaje}</p></div>`,
    })
  }

  if (vista.estado === 'listo') {
    const siguiente = vista.invitacionPendiente
      ? `<ol>
           <li>Instala la app de ${APP} en tu teléfono.</li>
           <li>Inicia sesión con <strong>${escapar(vista.email)}</strong> y la contraseña que acabas de crear.</li>
           <li>Acepta los términos para repartidores y sube tus documentos.</li>
         </ol>`
      : `<p>Ya puedes iniciar sesión en la app con <strong>${escapar(vista.email)}</strong>
           y tu contraseña nueva. Las sesiones que tenías abiertas se cerraron.</p>`
    return envolverPagina({
      titulo: 'Contraseña guardada',
      contenido: `<div class="tarjeta">
        <p class="aviso ok">Listo, tu contraseña quedó guardada.</p>
        ${siguiente}
      </div>`,
    })
  }

  const titulo = vista.invitacionPendiente
    ? `Te damos la bienvenida a ${APP}`
    : 'Cambia tu contraseña'
  const intro = vista.invitacionPendiente
    ? `<p>Hola, ${escapar(vista.firstName)}. Creamos tu cuenta de repartidor con el correo
         <strong>${escapar(vista.email)}</strong>. Para entrar, primero crea tu contraseña.</p>`
    : `<p>Hola, ${escapar(vista.firstName)}. Elige una contraseña nueva para
         <strong>${escapar(vista.email)}</strong>.</p>`
  const aviso = vista.error ? `<p class="aviso error">${escapar(vista.error)}</p>` : ''

  return envolverPagina({
    titulo,
    contenido: `<div class="tarjeta">
      ${intro}
      ${aviso}
      <form method="post" action="/activar-cuenta">
        <input type="hidden" name="token" value="${escapar(vista.token)}" />
        <label for="password">Contraseña</label>
        <input id="password" name="password" type="password" required minlength="8"
               autocomplete="new-password" placeholder="Mínimo 8 caracteres" />
        <label for="confirm">Repite la contraseña</label>
        <input id="confirm" name="confirm" type="password" required minlength="8"
               autocomplete="new-password" />
        <button type="submit">Guardar contraseña</button>
      </form>
      <a href="${escapar(enlaceApp(vista.token))}" style="${BOTON_SECUNDARIO}">Ya tengo la app: abrirla</a>
    </div>`,
  })
}
