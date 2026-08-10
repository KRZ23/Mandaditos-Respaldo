import { File, Paths } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { encryptBytes, decryptBytes, generateFileKey, type AttachmentRef } from '../lib/e2ee'

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.8:3000'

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

export function base64ToBytes(base64: string): Uint8Array {
  const limpio = base64.replace(/[^A-Za-z0-9+/]/g, '')
  const bytes = new Uint8Array((limpio.length * 3) / 4)
  let p = 0
  for (let i = 0; i < limpio.length; i += 4) {
    const n =
      (B64.indexOf(limpio[i]) << 18) |
      (B64.indexOf(limpio[i + 1]) << 12) |
      (B64.indexOf(limpio[i + 2]) << 6) |
      B64.indexOf(limpio[i + 3])
    bytes[p++] = (n >> 16) & 0xff
    bytes[p++] = (n >> 8) & 0xff
    bytes[p++] = n & 0xff
  }
  // El relleno `=` produjo bytes de más al final.
  const sobra = (base64.match(/=+$/) ?? [''])[0].length
  return sobra ? bytes.slice(0, p - sobra) : bytes.slice(0, p)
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

  // El blob cifrado va a un temporal para poder subirlo como archivo: `FormData`
  // en React Native sube por `uri`, no acepta bytes en memoria.
  const temporal = new File(Paths.cache, `enviar_${Date.now()}.bin`)
  temporal.write(bytesToBase64(ciphertext), { encoding: 'base64' })

  try {
    const form = new FormData()
    form.append('blob', {
      uri: temporal.uri,
      name: 'blob.bin',
      type: 'application/octet-stream',
    } as unknown as Blob)

    const res = await fetch(`${API_BASE_URL}/orders/${input.orderId}/attachments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.token}`,
        'ngrok-skip-browser-warning': 'true',
      },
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
    headers: {
      Authorization: `Bearer ${input.token}`,
      'ngrok-skip-browser-warning': 'true',
    },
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
  return cacheado.uri
}
