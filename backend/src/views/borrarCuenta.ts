// ============================================================
// Página pública de borrado de cuenta (ciclo 66)
// ============================================================
// Google Play exige un enlace web donde se pueda pedir el borrado sin tener la
// app instalada, y que esa página nombre a la app y al desarrollador. Es la
// URL que se pega en la ficha de Play Console.
//
// HTML escrito a mano y sin motor de plantillas: es una página con un
// formulario y tiene que seguir funcionando cuando nadie la mire en dos años.
// Sin dependencias no hay nada que se pueda romper al actualizar.

const APP = 'Mandaditos'
const EMPRESA = 'Mandaditos SAC'
const SOPORTE = process.env.SUPPORT_EMAIL ?? 'soporte@mandaditos.pe'

/** Nada de lo que escribe el usuario entra al HTML sin pasar por acá. */
function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

type Estado =
  | { estado: 'formulario' }
  | { estado: 'recibido' }
  | { estado: 'error'; mensaje: string }

const ESTILOS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px 16px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: #FDF3EE; color: #1A1853; line-height: 1.55;
  }
  main { max-width: 640px; margin: 0 auto; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 28px 0 8px; }
  p, li { font-size: 15px; }
  .marca { color: #6B6B8A; margin: 0 0 24px; font-size: 14px; }
  .tarjeta {
    background: #fff; border-radius: 16px; padding: 24px;
    box-shadow: 0 2px 12px rgba(26, 24, 83, .08);
  }
  label { display: block; font-weight: 600; font-size: 14px; margin: 16px 0 6px; }
  input, textarea {
    width: 100%; padding: 12px 14px; font: inherit; font-size: 15px;
    border: 1px solid #E3DDE8; border-radius: 10px; background: #FDFBFC; color: inherit;
  }
  input:focus, textarea:focus { outline: 2px solid #F15A24; outline-offset: 1px; }
  textarea { min-height: 96px; resize: vertical; }
  button {
    margin-top: 20px; width: 100%; padding: 14px; font: inherit; font-size: 16px;
    font-weight: 700; color: #fff; background: #F15A24;
    border: 0; border-radius: 12px; cursor: pointer;
  }
  button:hover { background: #D94E1C; }
  .aviso { padding: 14px 16px; border-radius: 12px; font-size: 14px; }
  .aviso.error { background: #FDECEC; color: #A32020; }
  .aviso.ok { background: #E7F7EF; color: #12613C; }
  ul { padding-left: 20px; }
  footer { margin-top: 28px; font-size: 13px; color: #6B6B8A; }
  a { color: #F15A24; }
`

/** Qué se borra y qué no. Play pide decirlo, y de todas formas hay que decirlo. */
const QUE_PASA = `
  <h2>Qué se borra</h2>
  <ul>
    <li>Tu nombre, correo, teléfono y foto de perfil.</li>
    <li>Tus documentos (DNI, licencia, SOAT) si sos repartidor.</li>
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
  <p>Nada de eso vuelve a estar asociado a vos dentro de la app: la cuenta
     queda sin datos personales y no puede volver a iniciar sesión.</p>

  <h2>Antes de pedirlo</h2>
  <p>No podemos borrar una cuenta con un pedido o una entrega en curso, un
     reembolso en trámite o un reclamo abierto. Si tenés alguno, se resuelve
     primero.</p>
`

export function paginaBorrado(vista: Estado): string {
  const aviso =
    vista.estado === 'error'
      ? `<p class="aviso error">${escapar(vista.mensaje)}</p>`
      : ''

  const cuerpo =
    vista.estado === 'recibido'
      ? `<p class="aviso ok">Recibimos tu solicitud. Vamos a escribirte a ese correo para
           confirmar que la cuenta es tuya antes de borrarla.</p>
         <p>Si no tenés noticias en 72 horas, escribinos a
           <a href="mailto:${SOPORTE}">${SOPORTE}</a>.</p>`
      : `${aviso}
         <p>Si todavía tenés la app instalada, es más rápido desde
            <strong>Perfil → Eliminar mi cuenta</strong>. Si ya la desinstalaste,
            dejanos tu correo acá.</p>
         <form method="post" action="/borrar-cuenta">
           <label for="email">Correo de tu cuenta</label>
           <input id="email" name="email" type="email" required
                  autocomplete="email" placeholder="tucorreo@ejemplo.com" />
           <label for="notes">Algo que debamos saber (opcional)</label>
           <textarea id="notes" name="notes" maxlength="1000"
                     placeholder="Por ejemplo, con qué teléfono te registraste."></textarea>
           <button type="submit">Pedir el borrado de mi cuenta</button>
         </form>`

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Borrar mi cuenta — ${APP}</title>
<style>${ESTILOS}</style>
</head>
<body>
<main>
  <h1>Borrar mi cuenta de ${APP}</h1>
  <p class="marca">${APP}, de ${EMPRESA}</p>
  <div class="tarjeta">
    ${cuerpo}
  </div>
  ${QUE_PASA}
  <footer>
    ¿Dudas? <a href="mailto:${SOPORTE}">${SOPORTE}</a>
  </footer>
</main>
</body>
</html>`
}
