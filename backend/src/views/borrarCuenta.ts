import { APP, escapar, envolverPagina, SOPORTE } from './legalLayout'

// ============================================================
// Página pública de borrado de cuenta (ciclo 66)
// ============================================================
// Google Play exige un enlace web donde se pueda pedir el borrado sin tener la
// app instalada, y que esa página nombre a la app y al desarrollador. Es la
// URL que se pega en la ficha de Play Console.

type Estado =
  | { estado: 'formulario' }
  | { estado: 'recibido' }
  | { estado: 'error'; mensaje: string }

/** Qué se borra y qué no. Play pide decirlo, y de todas formas hay que decirlo. */
const QUE_PASA = `
  <h2>Qué se borra</h2>
  <ul>
    <li>Tu nombre, correo, teléfono y foto de perfil.</li>
    <li>Tus documentos (DNI, licencia, SOAT) si eres repartidor.</li>
    <li>El historial de ubicaciones de tus entregas.</li>
    <li>Tus sesiones abiertas y las notificaciones a tu teléfono.</li>
  </ul>

  <h2>Qué se conserva, y por qué</h2>
  <ul>
    <li>Los pedidos, cobros y reembolsos ya ocurridos, sin tu nombre: son la
        contabilidad del servicio y hay que poder cuadrarla y declararla.</li>
    <li>Los reclamos del Libro de Reclamaciones, que la ley obliga a guardar
        con los datos con los que se presentaron.</li>
  </ul>
  <p>Nada de eso vuelve a estar asociado a ti dentro de la app: la cuenta
     queda sin datos personales y no puede volver a iniciar sesión. El detalle
     completo está en la <a href="/privacidad">política de privacidad</a>.</p>

  <h2>Antes de pedirlo</h2>
  <p>No podemos borrar una cuenta con un pedido o una entrega en curso, un
     reembolso en trámite o un reclamo abierto. Si tienes alguno, se resuelve
     primero.</p>
`

export function paginaBorrado(vista: Estado): string {
  const aviso =
    vista.estado === 'error'
      ? `<p class="aviso error">${escapar(vista.mensaje)}</p>`
      : ''

  const tarjeta =
    vista.estado === 'recibido'
      ? `<p class="aviso ok">Recibimos tu solicitud. Vamos a escribirte a ese correo para
           confirmar que la cuenta es tuya antes de borrarla.</p>
         <p>Si no tienes noticias en 72 horas, escríbenos a
           <a href="mailto:${SOPORTE}">${SOPORTE}</a>.</p>`
      : `${aviso}
         <p>Si todavía tienes la app instalada, es más rápido desde
            <strong>Perfil → Eliminar mi cuenta</strong>. Si ya la desinstalaste,
            déjanos tu correo aquí.</p>
         <form method="post" action="/borrar-cuenta">
           <label for="email">Correo de tu cuenta</label>
           <input id="email" name="email" type="email" required
                  autocomplete="email" placeholder="tucorreo@ejemplo.com" />
           <label for="notes">Algo que debamos saber (opcional)</label>
           <textarea id="notes" name="notes" maxlength="1000"
                     placeholder="Por ejemplo, con qué teléfono te registraste."></textarea>
           <button type="submit">Pedir el borrado de mi cuenta</button>
         </form>`

  return envolverPagina({
    titulo: `Borrar mi cuenta de ${APP}`,
    contenido: `<div class="tarjeta">${tarjeta}</div>${QUE_PASA}`,
  })
}
