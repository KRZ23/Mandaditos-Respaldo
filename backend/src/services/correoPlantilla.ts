import { APP, EMPRESA, SOPORTE, escapar } from '../views/legalLayout'

// ============================================================
// MANDADITOS SAC - Plantilla de los correos (ciclo 87)
// ============================================================
// Una sola plantilla para todos los correos, con la paleta de la app
// (`mobile/src/theme/colors.ts`) y nada más: sin imágenes, sin emojis, sin
// degradados. Cada correo le pasa su contenido y la plantilla lo acomoda.
//
// Tablas y estilos en línea a propósito: es lo único que Gmail, Outlook y los
// clientes de Android respetan. Un `<style>` en la cabecera Gmail lo descarta
// en parte, y Outlook pinta los `div` como le parece.
//
// El logo se pide por URL (`/marca/logo-correo.png`): Gmail no muestra imágenes
// incrustadas. Con las imágenes bloqueadas se lee su `alt`, que es la marca.

/** La paleta de la app. Si cambia allá, cambia acá. */
const C = {
  fondo: '#FFF5F0', // background
  tarjeta: '#FFFFFF', // surface
  texto: '#1A1853', // textPrimary
  secundario: '#64748B', // textSecondary
  primario: '#F15A24', // primary
  borde: '#F0E6F6', // border
  chip: '#FEF0E8', // chipBg
}

/**
 * El logo, servido por `routes/marca.ts`. Sin `APP_URL` no hay una dirección
 * pública que el cliente de correo pueda pedir, y el encabezado cae al nombre
 * en texto.
 */
function urlLogo(): string | null {
  const base = process.env.APP_URL?.trim().replace(/\/$/, '')
  return base ? `${base}/marca/logo-correo.png` : null
}

/**
 * Logo centrado, a 80 px de alto (el archivo es el doble, para pantallas
 * densas). El `alt` es la marca: con las imágenes bloqueadas, que es lo que
 * hace Outlook por defecto, se lee "Mandaditos" en vez de un hueco.
 */
function encabezado(): string {
  const logo = urlLogo()
  if (!logo) {
    return `<td style="padding:0 8px 18px;font-family:${FUENTE};font-size:20px;font-weight:800;color:${C.primario}">${APP}</td>`
  }
  return `<td align="center" style="padding:0 8px 20px">
        <img src="${logo}" width="63" height="80" alt="${APP}" style="display:block;border:0;outline:none;width:63px;height:80px;font-family:${FUENTE};font-size:20px;font-weight:800;color:${C.primario}">
      </td>`
}

const FUENTE = `'Nunito Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`

export interface ContenidoCorreo {
  /** Lo que el cliente de correo muestra junto al asunto, antes de abrirlo. */
  preencabezado: string
  titulo: string
  /** Texto plano: la plantilla lo escapa. Un elemento por párrafo. */
  parrafos: string[]
  /** Un código para copiar (verificación, reclamo). Va en caja propia. */
  codigo?: { valor: string; etiqueta?: string; chico?: boolean }
  /** Campo y valor, para la constancia del reclamo. */
  tabla?: [string, string][]
  boton?: { texto: string; url: string }
  /** Párrafos en gris después de la acción: plazos, "si no fuiste tú". */
  notas?: string[]
  /** Por qué le llega este correo. Va en el pie. */
  motivo: string
}

const parrafo = (texto: string, color = C.texto, tam = 15) =>
  `<p style="margin:0 0 14px;font-family:${FUENTE};font-size:${tam}px;line-height:1.55;color:${color}">${escapar(texto)}</p>`

function cajaCodigo(c: NonNullable<ContenidoCorreo['codigo']>): string {
  // El código de 6 dígitos va grande y espaciado para leerlo de un vistazo; el
  // token largo de recuperación, chico y partido donde haga falta.
  // Uno corto de reclamo (`LR-2026-000123`) va mediano para que no se parta
  // en dos renglones en un teléfono.
  const estilo = c.chico
    ? `font-size:13px;letter-spacing:0;word-break:break-all;font-family:Menlo,Consolas,monospace`
    : c.valor.length > 8
      ? `font-size:22px;letter-spacing:1px;font-weight:800;font-family:${FUENTE}`
      : `font-size:30px;letter-spacing:6px;font-weight:800;font-family:${FUENTE}`
  const etiqueta = c.etiqueta
    ? `<p style="margin:0 0 6px;font-family:${FUENTE};font-size:12px;color:${C.secundario};text-transform:uppercase;letter-spacing:1px">${escapar(c.etiqueta)}</p>`
    : ''
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px">
  <tr><td style="background:${C.chip};border-radius:12px;padding:16px 18px;text-align:center">
    ${etiqueta}
    <p style="margin:0;color:${C.texto};${estilo}">${escapar(c.valor)}</p>
  </td></tr>
</table>`
}

function tablaDatos(filas: [string, string][]): string {
  const celdas = filas
    .map(
      ([k, v]) => `<tr>
    <td style="padding:9px 12px 9px 0;border-bottom:1px solid ${C.borde};font-family:${FUENTE};font-size:13px;color:${C.secundario};vertical-align:top;width:38%">${escapar(k)}</td>
    <td style="padding:9px 0;border-bottom:1px solid ${C.borde};font-family:${FUENTE};font-size:14px;color:${C.texto};vertical-align:top">${escapar(v)}</td>
  </tr>`,
    )
    .join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;border-top:1px solid ${C.borde}">${celdas}</table>`
}

/**
 * El botón es una tabla con el enlace dentro: Outlook no respeta `padding` ni
 * `border-radius` en un `<a>` suelto, pero sí el fondo de una celda.
 */
function boton(b: NonNullable<ContenidoCorreo['boton']>): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px">
  <tr><td style="background:${C.primario};border-radius:12px">
    <a href="${escapar(b.url)}" style="display:inline-block;padding:14px 26px;font-family:${FUENTE};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px">${escapar(b.texto)}</a>
  </td></tr>
</table>`
}

export function plantillaCorreo(c: ContenidoCorreo): string {
  const cuerpo = [
    `<h1 style="margin:0 0 16px;font-family:${FUENTE};font-size:22px;line-height:1.3;font-weight:800;color:${C.texto}">${escapar(c.titulo)}</h1>`,
    ...c.parrafos.map((p) => parrafo(p)),
    // El botón antes que el código: cuando hay los dos, el código es el
    // respaldo del botón (recuperar contraseña), no al revés.
    c.boton ? boton(c.boton) : '',
    c.codigo ? cajaCodigo(c.codigo) : '',
    c.tabla?.length ? tablaDatos(c.tabla) : '',
    ...(c.notas ?? []).map((n) => parrafo(n, C.secundario, 14)),
  ].join('\n')

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;700;800&display=swap" rel="stylesheet">
<title>${escapar(c.titulo)}</title>
</head>
<body style="margin:0;padding:0;background:${C.fondo};color-scheme:light">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.fondo}">${escapar(c.preencabezado)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.fondo}">
  <tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
      <tr>${encabezado()}</tr>
      <tr><td style="background:${C.tarjeta};border-radius:16px;padding:28px 26px;border:1px solid ${C.borde}">
${cuerpo}
      </td></tr>
      <tr><td style="padding:18px 8px 0;font-family:${FUENTE};font-size:12px;line-height:1.6;color:${C.secundario}">
        ${escapar(c.motivo)}<br>
        ¿Dudas? Escríbenos a <a href="mailto:${SOPORTE}" style="color:${C.primario};text-decoration:none">${SOPORTE}</a><br>
        ${EMPRESA}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}
