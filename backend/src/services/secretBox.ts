// ============================================================
// Cifrado de secretos guardados en la base (AES-256-GCM)
// ============================================================
// Para los tokens de Mercado Pago de cada comercio: con uno de ellos se cobra
// y se reembolsa a nombre de ese comercio. Una copia de la base —un respaldo,
// la copia local que se restaura de producción— no tiene que bastar para eso.
//
// La clave vive solo en el entorno (`PAYMENT_TOKEN_KEY`, 32 bytes en base64) y
// no tiene valor por defecto: mismo criterio que `JWT_SECRET` (ciclo 28). Sin
// ella no se cifra ni se descifra, y el fallo es explícito.
//
// Formato: `v1.<iv>.<tag>.<cifrado>`, todo en base64url. La versión deja rotar
// el esquema sin adivinar qué hay guardado.

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

const VERSION = 'v1'

function clave(): Buffer {
  const raw = process.env.PAYMENT_TOKEN_KEY
  if (!raw) throw new Error('PAYMENT_TOKEN_KEY no está configurada')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    throw new Error('PAYMENT_TOKEN_KEY debe ser de 32 bytes en base64 (openssl rand -base64 32)')
  }
  return key
}

/** ¿Se puede cifrar? Para avisar al arrancar en vez de en el primer OAuth. */
export function isSecretBoxConfigured(): boolean {
  try {
    clave()
    return true
  } catch {
    return false
  }
}

export function sellar(texto: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', clave(), iv)
  const cifrado = Buffer.concat([cipher.update(texto, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv, tag, cifrado]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.')
}

export function abrir(sellado: string): string {
  const [version, iv, tag, cifrado] = sellado.split('.')
  if (version !== VERSION || !iv || !tag || !cifrado) {
    throw new Error('Secreto con formato desconocido')
  }
  const decipher = createDecipheriv('aes-256-gcm', clave(), Buffer.from(iv, 'base64url'))
  // GCM autentica: un byte cambiado, o una clave distinta, hace fallar `final()`
  // en vez de devolver basura.
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(cifrado, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}
