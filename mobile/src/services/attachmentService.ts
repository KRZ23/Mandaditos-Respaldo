import { File, Directory, Paths } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { API_BASE_URL } from '../config/api'
import { encryptBytes, decryptBytes, generateFileKey, type AttachmentRef } from '../lib/e2ee'

// ============================================================
// MANDADITOS SAC - Fotos del chat, cifradas (ciclo 41)
// ============================================================
// El servidor guarda bytes que no puede leer. Todo el trabajo —cifrar antes de
// subir, descifrar después de bajar, y comprobar que lo que llegó es de verdad
// una imagen— ocurre acá, en el teléfono.

/**
 * Firmas de los tipos que aceptamos.
 *
 * Se comprueban **dos veces**: antes de cifrar, sobre lo que el usuario eligió,
 * y después de descifrar, sobre lo que llegó. La segunda no es paranoia: el
 * emisor podría meter cualquier cosa dentro del sobre, y como el servidor no
 * puede mirar, este es el único filtro que queda.
 */
const FIRMAS: { mime: string; offset: number; bytes: number[] }[] = [
  { mime: 'image/jpeg', offset: 0, bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/webp', offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
  { mime: 'image/webp', offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
]

/** Qué es de verdad este contenido, o `null` si no es una imagen conocida. */
export function detectarImagen(bytes: Uint8Array): string | null {
  for (const mime of ['image/jpeg', 'image/png', 'image/webp']) {
    const esperadas = FIRMAS.filter((f) => f.mime === mime)
    const coincide = esperadas.every((firma) =>
      firma.bytes.every((b, i) => bytes[firma.offset + i] === b),
    )
    if (coincide) return mime
  }
  return null
}

// ── base64 ↔ bytes ──
//
// `expo-file-system` lee y escribe en base64, y el cifrado trabaja con bytes.
// Se convierte a mano para no arrastrar una dependencia por dos funciones.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * base64 → bytes.
 *
 * El tamaño se calcula ANTES de decodificar y a partir de los caracteres reales,
 * no con `(largo * 3) / 4`. Esa fórmula solo da un entero cuando el largo es
 * múltiplo de 4; con padding —que es el caso de dos de cada tres archivos— daba
 * un decimal, `new Uint8Array` lo truncaba, y el último grupo se decodificaba
 * con `indexOf(undefined) === -1` envenenando los bytes finales a 0xFF.
 *
 * El daño pasaba callado: `detectarImagen` solo mira la cabecera, así que una
 * foto con la cola corrupta seguía pareciendo un JPEG válido.
 *
 * Los caracteres que faltan en el último grupo se leen como 'A' (valor 0), que
 * es lo que el padding representa; los bytes sobrantes no se escriben porque el
 * array ya tiene el tamaño exacto.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const limpio = base64.replace(/[^A-Za-z0-9+/]/g, '')
  const grupos = Math.floor(limpio.length / 4)
  // Un grupo final de 2 caracteres son 1 byte; de 3, son 2. De 1 es inválido y
  // no aporta ninguno.
  const resto = limpio.length % 4
  const total = grupos * 3 + (resto > 1 ? resto - 1 : 0)

  const bytes = new Uint8Array(total)
  let p = 0
  for (let i = 0; i < limpio.length; i += 4) {
    const n =
      (B64.indexOf(limpio[i] ?? 'A') << 18) |
      (B64.indexOf(limpio[i + 1] ?? 'A') << 12) |
      (B64.indexOf(limpio[i + 2] ?? 'A') << 6) |
      B64.indexOf(limpio[i + 3] ?? 'A')

    if (p < total) bytes[p++] = (n >> 16) & 0xff
    if (p < total) bytes[p++] = (n >> 8) & 0xff
    if (p < total) bytes[p++] = n & 0xff
  }
  return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '='
    out += i + 2 < bytes.length ? B64[n & 63] : '='
  }
  return out
}

/**
 * La cabecera de ngrok solo tiene sentido en desarrollo.
 *
 * Se manda para saltarse su pantalla intermedia cuando el backend está detrás
 * de un túnel. En producción es una cabecera inventada que viaja en cada
 * petición sin que nadie la lea.
 */
async function cabeceras(token: string): Promise<Record<string, string>> {
  // Ciclo 80: el token que trae la pantalla puede haber vencido (dura 15 min).
  // Import diferido porque `services/index` importa servicios que llegan acá.
  const { apiService } = await import('./index')
  const vigente = (await apiService.getValidToken()) ?? token
  return {
    Authorization: `Bearer ${vigente}`,
    ...(__DEV__ ? { 'ngrok-skip-browser-warning': 'true' } : {}),
  }
}

/**
 * Ancho máximo de una foto del chat.
 *
 * Una foto de móvil ronda los 4 MB y 4000 px de ancho. Nada de eso hace falta
 * para leer una dirección escrita a mano o comprobar que un paquete llegó
 * entero, y sí hace falta que suba por el 3G de una moto en movimiento. A 1600
 * px con calidad 0.7 baja a unos 300 KB.
 *
 * Se redimensiona ANTES de cifrar, que es la única forma: después son bytes
 * opacos y no hay imagen que tocar.
 */
const ANCHO_MAXIMO = 1600
const CALIDAD = 0.7

/**
 * Cifra una foto y la sube.
 *
 * Devuelve lo que hay que meter dentro del mensaje cifrado para que el otro
 * pueda abrirla. Esa referencia —con la clave dentro— **nunca puede viajar sin
 * cifrar**: es la llave de la caja fuerte.
 */
export async function subirFotoCifrada(input: {
  orderId: string
  fileUri: string
  token: string
  /** Ciclo 19 fase 7: marca la foto como prueba del recojo. */
  proof?: boolean
}): Promise<AttachmentRef> {
  // `height: null` mantiene la proporción. Si la foto ya es más estrecha, el
  // resize la deja igual — no la estira.
  const contexto = ImageManipulator.manipulate(input.fileUri)
  contexto.resize({ width: ANCHO_MAXIMO, height: null })
  const renderizada = await contexto.renderAsync()
  const reducida = await renderizada.saveAsync({ format: SaveFormat.JPEG, compress: CALIDAD })

  const origen = new File(reducida.uri)
  const bytes = base64ToBytes(await origen.base64())

  // Antes de cifrar: que lo elegido sea de verdad una imagen. Después será
  // ruido y ya no habrá nada que comprobar.
  const mime = detectarImagen(bytes)
  if (!mime) throw new Error('Ese archivo no es una imagen')

  const fileKeyHex = generateFileKey()
  const { ciphertext, nonce } = encryptBytes({ fileKeyHex, data: bytes, orderId: input.orderId })

  // El blob cifrado va a un temporal para poder subirlo como archivo: el
  // multipart no acepta bytes en memoria.
  const temporal = new File(Paths.cache, `enviar_${Date.now()}.bin`)
  temporal.write(bytesToBase64(ciphertext), { encoding: 'base64' })

  try {
    const form = new FormData()
    // `File` de expo-file-system, como la foto de perfil: desde SDK 54 el
    // `fetch` global es el de Expo y con el `{ uri, name, type }` de React
    // Native tira "Unsupported FormDataPart implementation".
    form.append('blob', temporal as unknown as Blob)

    const res = await fetch(`${API_BASE_URL}/orders/${input.orderId}/attachments`, {
      method: 'POST',
      headers: await cabeceras(input.token),
      body: form,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'No se pudo subir la foto' }))
      throw new Error(err.error || 'No se pudo subir la foto')
    }
    const { id } = (await res.json()) as { id: string }

    return {
      t: 'img',
      id,
      k: fileKeyHex,
      n: nonce,
      mime,
      w: reducida.width,
      h: reducida.height,
      ...(input.proof ? { proof: true as const } : {}),
    }
  } finally {
    // Ni el temporal cifrado ni la copia reducida hacen falta para nada más.
    temporal.delete()
    new File(reducida.uri).delete()
  }
}

/**
 * Baja una foto y la descifra.
 *
 * Devuelve la `uri` de un archivo local listo para `<Image>`. Se guarda en
 * caché con el id del adjunto: la segunda vez que se mire la conversación no
 * hay que volver a bajar ni descifrar nada.
 */
export async function bajarFotoDescifrada(input: {
  ref: AttachmentRef
  orderId: string
  token: string
}): Promise<string> {
  const extension = input.ref.mime === 'image/png' ? 'png' : input.ref.mime === 'image/webp' ? 'webp' : 'jpg'
  const cacheado = new File(Paths.cache, `adj_${input.ref.id}.${extension}`)
  if (cacheado.exists) return cacheado.uri

  const res = await fetch(`${API_BASE_URL}/attachments/${input.ref.id}`, {
    headers: await cabeceras(input.token),
  })
  if (!res.ok) throw new Error('No se pudo descargar la foto')

  const cifrado = new Uint8Array(await res.arrayBuffer())
  // Lanza si la clave no corresponde o si alguien tocó el blob: Poly1305
  // autentica además de cifrar.
  const claro = decryptBytes({
    fileKeyHex: input.ref.k,
    ciphertext: cifrado,
    nonce: input.ref.n,
    orderId: input.orderId,
  })

  // Segunda comprobación, sobre lo que de verdad venía dentro. El emisor pudo
  // haber cifrado cualquier cosa, y el servidor no pudo mirar.
  if (!detectarImagen(claro)) throw new Error('El archivo recibido no es una imagen')

  cacheado.write(bytesToBase64(claro), { encoding: 'base64' })
  // Sin esperar: que la foto se muestre no depende de haber hecho sitio.
  limpiarCacheDeFotos().catch(() => {})
  return cacheado.uri
}

/**
 * Tope de la caché de fotos descifradas.
 *
 * `Paths.cache` lo puede vaciar el sistema cuando le falte espacio, pero no
 * antes: sin un tope propio, la carpeta crece con cada foto que se mira y no la
 * limpia nadie. Al pasarse, se borran las más viejas primero — las de las
 * conversaciones que ya no se abren.
 *
 * Son fotos ya descifradas, así que además del disco esto limita cuánto tiempo
 * queda material legible fuera del sobre.
 */
const CACHE_MAX_ARCHIVOS = 60

export async function limpiarCacheDeFotos(): Promise<number> {
  const cache = new Directory(Paths.cache)
  const fotos = cache
    .list()
    .filter((e): e is File => e instanceof File && e.name.startsWith('adj_'))
  if (fotos.length <= CACHE_MAX_ARCHIVOS) return 0

  // Más viejas primero. `modificationTime` puede no estar en algún sistema; sin
  // él el orden es arbitrario, y borrar algo de más solo cuesta una descarga.
  const porEdad = [...fotos].sort(
    (a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0),
  )
  const sobran = porEdad.slice(0, porEdad.length - CACHE_MAX_ARCHIVOS)
  for (const f of sobran) {
    try {
      f.delete()
    } catch {
      // Si otro proceso ya lo borró, mejor.
    }
  }
  return sobran.length
}
