import path from 'path'
import { randomBytes } from 'crypto'

// ============================================================
// MANDADITOS SAC - Archivos subidos (ciclo 28)
// ============================================================
// `/uploads` se servía con `express.static`, o sea sin autenticación: quien
// viera o adivinara una URL veía la foto del encargo de otra persona. Y el
// nombre era adivinable —`receipt_<timestamp>_<6 chars>`—, así que "adivinar"
// no era una forma de hablar.
//
// Ahora los archivos no tienen URL pública. Se sirven por una ruta que
// comprueba que quien pide es parte del pedido, y de la base solo sale el
// NOMBRE del archivo, nunca una ruta.

/** Raíz de los archivos subidos. Nada se sirve desde fuera de acá. */
export const UPLOADS_DIR = path.join(__dirname, '../../uploads')

/**
 * Tipos aceptados, y la extensión que le corresponde a cada uno.
 *
 * La extensión sale de ACÁ, no del nombre que mandó el cliente. El filtro
 * anterior comprobaba `/jpeg|jpg|png|webp/` con `.test()` sobre el mimetype:
 * sin anclas, un `image/jpeg-cualquier-cosa` pasaba.
 */
export const RECEIPT_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024

/**
 * Nombres que se aceptan al leer.
 *
 * Anclado en los dos extremos y sin nada que pueda formar una ruta: ni barras,
 * ni puntos sueltos. Es lo que corta el `../../` que podría llegar por
 * `POST /offline/sync`, que escribe esta columna con lo que le manden.
 */
const RECEIPT_NAME_RE = /^receipt_[0-9a-f]{32}\.(jpg|png|webp)$/

/** Nombre nuevo, aleatorio. El del cliente se descarta entero. */
export function generateReceiptFilename(mimetype: string): string | null {
  const ext = RECEIPT_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `receipt_${randomBytes(16).toString('hex')}${ext}`
}

/**
 * Ruta absoluta del archivo, o `null` si el nombre no es de fiar.
 *
 * Dos comprobaciones, no una: el patrón, y que la ruta resuelta caiga dentro de
 * `UPLOADS_DIR`. La segunda sobra mientras el patrón sea este, y se queda
 * igual — es la que sigue en pie si alguien lo relaja algún día.
 */
export function resolveReceiptPath(filename: string): string | null {
  if (typeof filename !== 'string' || !RECEIPT_NAME_RE.test(filename)) return null

  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (resolved !== path.join(UPLOADS_DIR, filename)) return null
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null

  return resolved
}

// No hay `isValidReceiptFilename` a propósito. La tuvo `POST /offline/sync`
// para filtrar lo que le mandaba el cliente, y validar la FORMA no alcanzaba:
// un nombre bien formado de otro pedido pasa igual, y ahí la columna se
// convierte en un puntero libre a cualquier archivo del directorio. Ese evento
// dejó de escribir. El único que registra una foto es el que la recibe, con un
// nombre que genera este archivo.

// ── Documentos del repartidor (ciclo 39) ──
//
// Mismo mecanismo que los recibos y por la misma razón, pero el material es más
// delicado: acá hay DNI, licencias y SOAT. Un nombre adivinable en una carpeta
// pública sería una filtración de documentos de identidad, no de una foto de un
// paquete.
//
// El PDF se admite además de las imágenes porque el SOAT digital llega así.

export const DOCUMENT_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
}

export const DOCUMENT_MAX_BYTES = 8 * 1024 * 1024

const DOCUMENT_NAME_RE = /^doc_[0-9a-f]{32}\.(jpg|png|webp|pdf)$/

export function generateDocumentFilename(mimetype: string): string | null {
  const ext = DOCUMENT_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `doc_${randomBytes(16).toString('hex')}${ext}`
}

/** Ruta absoluta del documento, o `null` si el nombre no es de fiar. */
export function resolveDocumentPath(filename: string): string | null {
  if (typeof filename !== 'string' || !DOCUMENT_NAME_RE.test(filename)) return null

  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null
  return resolved
}
