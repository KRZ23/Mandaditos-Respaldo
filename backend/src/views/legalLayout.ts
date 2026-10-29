// ============================================================
// Armazón de las páginas legales (ciclo 67)
// ============================================================
// Las páginas públicas —borrado de cuenta y política de privacidad— son las
// que mira un revisor de Play y, en su día, la pantalla de consentimiento de
// Google. Comparten cabecera, estilos y pie para que se lean como lo que son:
// dos páginas de la misma empresa, no dos formularios sueltos.
//
// HTML a mano, sin motor de plantillas: son páginas que tienen que seguir
// funcionando dentro de dos años sin que nadie las mire. Sin dependencias no
// hay nada que se rompa al actualizar.

import { DOMICILIO_FISCAL, NOMBRE_COMERCIAL, identificacionLegal } from '../config/legal'

export const APP = NOMBRE_COMERCIAL
/**
 * Ciclo 74: la identificación real del proveedor, no una sociedad inventada.
 *
 * Ya escapada: sale de `LEGAL_NAME`, y los nombres con `&` existen. Las
 * plantillas la interpolan directo, así que el escape va acá una vez.
 * `escapar` es una declaración de función, hoisteada: se puede llamar antes.
 */
export const EMPRESA = escapar(identificacionLegal())
/** Ciclo 77. Vacío hasta que se defina `LEGAL_ADDRESS`. */
export const DOMICILIO = escapar(DOMICILIO_FISCAL)
export const SOPORTE = process.env.SUPPORT_EMAIL ?? 'soporte.mandaditos@codigma.pe'

/** Nada de lo que escribe un usuario entra al HTML sin pasar por acá. */
export function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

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
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #EDE7F0; vertical-align: top; }
  th { color: #6B6B8A; font-weight: 600; }
  footer { margin-top: 28px; font-size: 13px; color: #6B6B8A; }
  a { color: #F15A24; }
`

interface Pagina {
  /** Va en el <title> y como encabezado. */
  titulo: string
  /** HTML ya armado del cuerpo. */
  contenido: string
  /** Fecha de última actualización, para los documentos que la necesitan. */
  actualizado?: string
  /**
   * HTML extra para el `<head>`, ya armado. Ciclo 85: la página de
   * `/activar-cuenta` lo usa para intentar abrir la app sola.
   */
  cabecera?: string
  /** Ciclo 85: el logo encima del título (`/marca/logo-correo.png`). */
  logo?: boolean
}

export function envolverPagina({ titulo, contenido, actualizado, cabecera, logo }: Pagina): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escapar(titulo)} — ${APP}</title>
<style>${ESTILOS}</style>
${cabecera ?? ''}
</head>
<body>
<main>
  ${logo ? `<img src="/marca/logo-correo.png" width="63" height="80" alt="${APP}" style="display:block;margin:0 0 16px" />` : ''}
  <h1>${escapar(titulo)}</h1>
  <p class="marca">${EMPRESA}${DOMICILIO ? ` · ${DOMICILIO}` : ''}${actualizado ? ` · Actualizada el ${escapar(actualizado)}` : ''}</p>
  ${contenido}
  <footer>
    ¿Dudas? <a href="mailto:${SOPORTE}">${SOPORTE}</a>
    · <a href="/privacidad">Política de privacidad</a>
    · <a href="/borrar-cuenta">Borrar mi cuenta</a>
  </footer>
</main>
</body>
</html>`
}
