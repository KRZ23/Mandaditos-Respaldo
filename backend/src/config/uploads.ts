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

// ── Qué es de verdad el archivo (ciclo 41) ──
//
// `file.mimetype` de multer es el `Content-Type` que **declara quien sube**, no
// lo que el archivo contiene. El filtro que había —`file.mimetype in
// RECEIPT_MIME_TO_EXT`— aceptaba cualquier cosa con la etiqueta correcta: un
// ejecutable, un HTML o un SVG con scripts anunciados como `image/jpeg` pasaban
// y quedaban guardados con extensión `.jpg`.
//
// Los primeros bytes de un archivo sí dicen la verdad, y no los controla la
// cabecera HTTP. Se comprueban DESPUÉS de que multer escriba —con
// `diskStorage` no hay forma de verlos antes— y el archivo se borra si mintió.

/** Firmas de los tipos que aceptamos. `offset` porque WebP no empieza por la suya. */
const FIRMAS: { mime: string; offset: number; bytes: number[] }[] = [
  { mime: 'image/jpeg', offset: 0, bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  // WebP es un contenedor RIFF: "RIFF" en 0, el tamaño en 4-7, y "WEBP" en 8.
  { mime: 'image/webp', offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
  { mime: 'image/webp', offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  { mime: 'application/pdf', offset: 0, bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
]

/** Cuántos bytes hay que leer para decidir. */
export const MAGIC_BYTES_LENGTH = 12

/**
 * ¿El contenido corresponde al tipo declarado?
 *
 * WebP necesita las dos firmas —el contenedor RIFF y la marca WEBP— porque
 * `RIFF` solo también lo cumplen los `.wav` y los `.avi`.
 */
export function contenidoCoincideConTipo(cabecera: Buffer, mimeDeclarado: string): boolean {
  const esperadas = FIRMAS.filter((f) => f.mime === mimeDeclarado)
  if (esperadas.length === 0) return false

  return esperadas.every((firma) =>
    firma.bytes.every((b, i) => cabecera[firma.offset + i] === b),
  )
}

/**
 * Lee la cabecera de un archivo ya escrito y comprueba que no mintió.
 *
 * Devuelve `true` si el contenido corresponde. Si no, **borra el archivo** y
 * devuelve `false`: dejarlo en disco sería guardar exactamente lo que se acaba
 * de rechazar.
 */
export async function verificarArchivoSubido(
  rutaAbsoluta: string,
  mimeDeclarado: string,
): Promise<boolean> {
  const fs = await import('fs/promises')
  let handle
  try {
    handle = await fs.open(rutaAbsoluta, 'r')
    const buffer = Buffer.alloc(MAGIC_BYTES_LENGTH)
    await handle.read(buffer, 0, MAGIC_BYTES_LENGTH, 0)
    await handle.close()
    handle = undefined

    if (contenidoCoincideConTipo(buffer, mimeDeclarado)) return true
    await fs.unlink(rutaAbsoluta).catch(() => {})
    return false
  } catch {
    await handle?.close().catch(() => {})
    return false
  }
}

// ── Adjuntos del chat (ciclo 41) ──
//
// Estos son BYTES CIFRADOS: el servidor no sabe qué contienen y no puede
// validarlos. Por eso no hay lista de tipos ni firmas que comprobar — la
// extensión es `.bin` para todos, porque decir `.jpg` sería afirmar algo que
// nadie ha verificado de este lado.

/** 5 MB del blob YA cifrado. La app redimensiona antes, así que sobra. */
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024

/** Sin tope, el chat de un pedido es almacenamiento gratis e ilimitado. */
export const MAX_ATTACHMENTS_PER_ORDER = 20

const ATTACHMENT_NAME_RE = /^att_[0-9a-f]{32}\.bin$/

export function generateAttachmentFilename(): string {
  return `att_${randomBytes(16).toString('hex')}.bin`
}

export function resolveAttachmentPath(filename: string): string | null {
  if (typeof filename !== 'string' || !ATTACHMENT_NAME_RE.test(filename)) return null

  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null
  return resolved
}

// ── Foto de perfil (ciclo 64) ──
//
// Mismo mecanismo, material distinto. La foto de perfil se ve entre las partes
// de un mandado —el cliente ve a quién le va a abrir la puerta, el repartidor a
// quién le entrega— así que es menos delicada que un DNI, pero sigue siendo la
// cara de alguien: nombre aleatorio y servida detrás de autenticación, nunca
// desde una carpeta pública.
//
// Sin PDF: una foto de perfil es una imagen.

export const AVATAR_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/**
 * Tope de 2 MB. La foto se muestra a 100 px de lado; más que esto es gastar
 * datos del usuario y disco del servidor para píxeles que nadie va a ver. La
 * app además la reescala antes de subirla.
 */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024

const AVATAR_NAME_RE = /^avatar_[0-9a-f]{32}\.(jpg|png|webp)$/

export function generateAvatarFilename(mimetype: string): string | null {
  const ext = AVATAR_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `avatar_${randomBytes(16).toString('hex')}${ext}`
}

/** Ruta absoluta de la foto, o `null` si el nombre no es de fiar. */
export function resolveAvatarPath(filename: string): string | null {
  if (typeof filename !== 'string' || !AVATAR_NAME_RE.test(filename)) return null

  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null

  return resolved
}

// ── Imágenes de comercio: logo y fotos de carta ──
//
// A diferencia de un DNI o la cara de alguien, esto es material de escaparate:
// la foto del pollo a la brasa está para que la vea cualquiera que abra la app.
// Por eso se sirven SIN autenticación, desde `GET /merchant-images/:archivo`.
// Que sean públicas es la decisión, no un descuido: un `<img>` del panel y un
// `<Image>` de la app no pueden mandar cabeceras de sesión, y esconder un menú
// detrás de un token solo complica sin proteger nada.
//
// Lo que sí se mantiene del resto: el nombre lo pone el servidor y es
// aleatorio, la extensión sale del mimetype y no del nombre que mandó el
// cliente, y al leer se comprueba que la ruta no se escape de UPLOADS_DIR.

export const MERCHANT_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/** 3 MB. La foto de un plato se muestra a 400 px; más es gastar datos del comercio. */
export const MERCHANT_IMAGE_MAX_BYTES = 3 * 1024 * 1024

const MERCHANT_IMAGE_NAME_RE = /^merchant_[0-9a-f]{32}\.(jpg|png|webp)$/

export function generateMerchantImageFilename(mimetype: string): string | null {
  const ext = MERCHANT_IMAGE_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `merchant_${randomBytes(16).toString('hex')}${ext}`
}

/** Ruta absoluta de la imagen, o `null` si el nombre no es de fiar. */
export function resolveMerchantImagePath(filename: string): string | null {
  if (typeof filename !== 'string' || !MERCHANT_IMAGE_NAME_RE.test(filename)) return null

  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null

  return resolved
}

/** El nombre de archivo dentro de una URL que servimos nosotros, si lo es. */
export function merchantImageFilenameFromUrl(url: string | null): string | null {
  if (!url) return null
  const m = url.match(/\/merchant-images\/(merchant_[0-9a-f]{32}\.(?:jpg|png|webp))$/)
  return m ? m[1] : null
}

// ── Comprobantes de pago con QR manual (ciclo 81) ──
//
// La captura que sube el cliente al pagar al Yape del comercio. NO es material
// de escaparate como `merchant-images`: trae nombres, números y montos, así que
// se sirve con sesión y solo a quien le toca (el cliente, el comercio, el admin).

export const PAYPROOF_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/** 5 MB: una captura de pantalla de celular cabe de sobra. */
export const PAYPROOF_MAX_BYTES = 5 * 1024 * 1024

const PAYPROOF_NAME_RE = /^payproof_[0-9a-f]{32}\.(jpg|png|webp)$/

export function generatePayproofFilename(mimetype: string): string | null {
  const ext = PAYPROOF_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `payproof_${randomBytes(16).toString('hex')}${ext}`
}

export function resolvePayproofPath(filename: string): string | null {
  if (typeof filename !== 'string' || !PAYPROOF_NAME_RE.test(filename)) return null
  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null
  return resolved
}

// ── Comprobantes de devolución manual (ciclo 81) ──
// El refunds del ciclo 44 ya tenía `proof_file_name`; nada lo escribía.
const REFUNDPROOF_NAME_RE = /^refundproof_[0-9a-f]{32}\.(jpg|png|webp)$/

export function generateRefundproofFilename(mimetype: string): string | null {
  const ext = PAYPROOF_MIME_TO_EXT[mimetype]
  if (!ext) return null
  return `refundproof_${randomBytes(16).toString('hex')}${ext}`
}

export function resolveRefundproofPath(filename: string): string | null {
  if (typeof filename !== 'string' || !REFUNDPROOF_NAME_RE.test(filename)) return null
  const resolved = path.resolve(UPLOADS_DIR, filename)
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return null
  return resolved
}
