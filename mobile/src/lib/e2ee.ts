// E2EE chat (Ciclo 15, Parte 2): X25519 + HKDF-SHA256 + XChaCha20-Poly1305.
// Todo JS puro (@noble) — sin módulos nativos nuevos.
//
// Clave privada NUNCA sale del device (la guarda keyService en expo-secure-store).
// El servidor solo ve: public_key, ciphertext, nonce y sender_public_key.

import './cryptoPolyfill'

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'

export const KEY_LENGTH = 32
export const NONCE_LENGTH = 24

// Salt fijo del protocolo (no es secreto; solo evita precomputación de HKDF).
const HKDF_SALT = 'mandaditos-e2ee-v1'

// ── Hex helpers (evitan una dependencia de codificación extra) ──
export function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error('Invalid hex length')
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

const utf8 = new TextEncoder()
const utf8Decode = new TextDecoder()

// ── Par de claves X25519 ──
export function generateKeyPair(): { privateKeyHex: string; publicKeyHex: string } {
  const privateKey = x25519.utils.randomSecretKey()
  const publicKey = x25519.getPublicKey(privateKey)
  return { privateKeyHex: bytesToHex(privateKey), publicKeyHex: bytesToHex(publicKey) }
}

export function getPublicKeyFromPrivate(privateKeyHex: string): string {
  return bytesToHex(x25519.getPublicKey(hexToBytes(privateKeyHex)))
}

// ── Secreto compartido → clave simétrica (HKDF-SHA256) ──
export function deriveSharedKey(privateKeyHex: string, peerPublicKeyHex: string): Uint8Array {
  const shared = x25519.getSharedSecret(hexToBytes(privateKeyHex), hexToBytes(peerPublicKeyHex))
  return hkdf(sha256, shared, new TextEncoder().encode(HKDF_SALT), undefined, KEY_LENGTH)
}

// ── Cifrado ──
// AAD = `${orderId}:${senderId}`: un ciphertext no se puede reubicar en otra
// conversación ni pasar por un mensaje de otro emisor.
export function encryptMessage(input: {
  privateKeyHex: string
  peerPublicKeyHex: string
  plaintext: string
  orderId: string
  senderId: string
}): { ciphertext: string; nonce: string; senderPublicKey: string } {
  const key = deriveSharedKey(input.privateKeyHex, input.peerPublicKeyHex)
  const nonce = randomBytes(NONCE_LENGTH)
  const aad = utf8.encode(`${input.orderId}:${input.senderId}`)
  const cipher = xchacha20poly1305(key, nonce, aad)
  const ciphertext = cipher.encrypt(utf8.encode(input.plaintext))
  return {
    ciphertext: bytesToHex(ciphertext),
    nonce: bytesToHex(nonce),
    senderPublicKey: getPublicKeyFromPrivate(input.privateKeyHex),
  }
}

// ── Descifrado ──
// El receptor deriva con `senderPublicKey` del mensaje (la clave con la que el
// emisor rotó), nunca con la clave actual del emisor. Si falla (clave rotada /
// reubicación), lanza — la UI muestra "Mensaje no disponible".
export function decryptMessage(input: {
  privateKeyHex: string
  peerPublicKeyHex: string
  ciphertext: string
  nonce: string
  orderId: string
  senderId: string
}): string {
  const key = deriveSharedKey(input.privateKeyHex, input.peerPublicKeyHex)
  const aad = utf8.encode(`${input.orderId}:${input.senderId}`)
  const cipher = xchacha20poly1305(key, hexToBytes(input.nonce), aad)
  const plaintext = cipher.decrypt(hexToBytes(input.ciphertext))
  return utf8Decode.decode(plaintext)
}

// ── Adjuntos (ciclo 41) ──
//
// Una foto no cabe en `order_messages.ciphertext` —CHECK de 4000 caracteres— ni
// tendría sentido mandarla por el socket. Va aparte, y sigue el patrón de
// Signal:
//
//   1. Se genera una clave de UN SOLO USO para ese archivo.
//   2. Se cifra el archivo con ella y se sube el resultado. El servidor guarda
//      bytes que no puede distinguir de ruido.
//   3. La clave viaja dentro de un mensaje de chat NORMAL, o sea cifrado con
//      las claves de siempre. El servidor nunca la ve.
//
// La clave es de un solo uso y no la derivada del par a propósito: así el
// mismo archivo subido dos veces produce dos blobs distintos, y comprometer una
// conversación no descifra los adjuntos de otra.

/** Clave nueva para un archivo. 32 bytes, como pide XChaCha20-Poly1305. */
export function generateFileKey(): string {
  return bytesToHex(randomBytes(KEY_LENGTH))
}

/**
 * Cifra el contenido de un archivo.
 *
 * El AAD es el `orderId`: un blob no se puede reubicar en otra conversación
 * aunque alguien se hiciera con la clave. Es la misma idea que en el texto,
 * sin el emisor — el archivo puede reenviarse dentro del mismo pedido.
 */
export function encryptBytes(input: {
  fileKeyHex: string
  data: Uint8Array
  orderId: string
}): { ciphertext: Uint8Array; nonce: string } {
  const nonce = randomBytes(NONCE_LENGTH)
  const cipher = xchacha20poly1305(hexToBytes(input.fileKeyHex), nonce, utf8.encode(input.orderId))
  return { ciphertext: cipher.encrypt(input.data), nonce: bytesToHex(nonce) }
}

/**
 * Descifra el contenido de un archivo.
 *
 * Lanza si la clave no corresponde o si el blob se manipuló: Poly1305 autentica
 * además de cifrar, así que un byte cambiado no pasa desapercibido. Quien llama
 * decide qué mostrar.
 */
export function decryptBytes(input: {
  fileKeyHex: string
  ciphertext: Uint8Array
  nonce: string
  orderId: string
}): Uint8Array {
  const cipher = xchacha20poly1305(
    hexToBytes(input.fileKeyHex),
    hexToBytes(input.nonce),
    utf8.encode(input.orderId),
  )
  return cipher.decrypt(input.ciphertext)
}

/**
 * Lo que viaja dentro del mensaje cifrado cuando hay una foto.
 *
 * Se serializa a JSON y se cifra como cualquier texto. El servidor ve un
 * mensaje más; solo el receptor sabe que describe un archivo y con qué abrirlo.
 */
export interface AttachmentRef {
  t: 'img'
  /** Id de la fila en `order_attachments`. */
  id: string
  /** La clave del archivo. Esto es lo que NUNCA puede salir del sobre. */
  k: string
  n: string
  /** Tipo real, comprobado antes de cifrar. El servidor no lo sabe. */
  mime: string
  /** Para reservar el hueco en la burbuja antes de descargar. */
  w?: number
  h?: number
  /**
   * Ciclo 19 fase 7: esta foto es la prueba de que el encargo se recogió.
   *
   * Va dentro del sobre como todo lo demás — el servidor no distingue una
   * prueba de recojo de una foto cualquiera, y no debe.
   */
  proof?: true
}

/** ¿Este texto descifrado es en realidad la referencia a una foto? */
export function parseAttachmentRef(plaintext: string): AttachmentRef | null {
  if (!plaintext.startsWith('{')) return null
  try {
    const parsed = JSON.parse(plaintext) as AttachmentRef
    return parsed?.t === 'img' && parsed.id && parsed.k && parsed.n ? parsed : null
  } catch {
    return null
  }
}
