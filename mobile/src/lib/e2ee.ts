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
