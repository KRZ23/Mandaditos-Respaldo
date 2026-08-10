// Ciclo completo de un adjunto cifrado (ciclo 41).
//
// Hace lo mismo que la app, con las mismas primitivas: cifra una "foto", la
// sube, la baja y la descifra. Es la prueba de que el E2EE funciona de punta a
// punta y de que el servidor guarda algo que no puede leer.
//
// Uso: node scripts/ciclo-completo-adjunto.mjs <API> <TOKEN> <ORDER_ID>

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { randomBytes } from '@noble/ciphers/utils.js'

const [API, TOKEN, ORDER_ID] = process.argv.slice(2)
if (!API || !TOKEN || !ORDER_ID) {
  console.error('faltan argumentos: <API> <TOKEN> <ORDER_ID>')
  process.exit(1)
}

const KEY_LENGTH = 32
const NONCE_LENGTH = 24
const utf8 = new TextEncoder()
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)))

let fallos = 0
const ok = (m) => console.log(`  \x1b[32mOK\x1b[0m   ${m}`)
const bad = (m) => {
  console.log(`  \x1b[31mFALLA\x1b[0m ${m}`)
  fallos++
}

// Una "foto" JPEG con contenido reconocible.
const foto = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(8000).fill(0).map((_, i) => i % 251)])

// ── 1. Cifrar, como haría el teléfono ──
const fileKey = hex(randomBytes(KEY_LENGTH))
const nonce = randomBytes(NONCE_LENGTH)
const cifrado = xchacha20poly1305(unhex(fileKey), nonce, utf8.encode(ORDER_ID)).encrypt(foto)

if (cifrado[0] === 0xff && cifrado[1] === 0xd8) bad('el blob conserva la firma JPEG')
else ok('el blob cifrado no delata que es una foto')

// ── 2. Subir ──
const form = new FormData()
form.append('blob', new Blob([cifrado], { type: 'application/octet-stream' }), 'blob.bin')

const subida = await fetch(`${API}/orders/${ORDER_ID}/attachments`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${TOKEN}` },
  body: form,
})
if (!subida.ok) {
  bad(`no se pudo subir (HTTP ${subida.status}): ${await subida.text()}`)
  process.exit(1)
}
const { id } = await subida.json()
ok(`subido con id ${id.slice(0, 8)}…`)

// ── 3. Bajar ──
const bajada = await fetch(`${API}/attachments/${id}`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
})
if (!bajada.ok) {
  bad(`no se pudo bajar (HTTP ${bajada.status})`)
  process.exit(1)
}
const recibido = new Uint8Array(await bajada.arrayBuffer())
if (hex(recibido) === hex(cifrado)) ok('baja byte por byte igual a lo subido')
else bad('el blob cambió en el viaje')

// ── 4. Descifrar ──
const claro = xchacha20poly1305(unhex(fileKey), nonce, utf8.encode(ORDER_ID)).decrypt(recibido)
if (hex(claro) === hex(foto)) ok('descifra a la foto original, idéntica')
else bad('lo descifrado no coincide con el original')

if (claro[0] === 0xff && claro[1] === 0xd8 && claro[2] === 0xff) ok('recupera la firma JPEG')
else bad('la firma JPEG no sobrevivió')

// ── 5. Sin la clave no hay nada ──
try {
  xchacha20poly1305(randomBytes(KEY_LENGTH), nonce, utf8.encode(ORDER_ID)).decrypt(recibido)
  bad('el servidor podría descifrarlo con otra clave')
} catch {
  ok('sin la clave del mensaje, el blob es inservible')
}

console.log(fallos === 0 ? '\n\x1b[32mCICLO COMPLETO OK\x1b[0m' : `\n\x1b[31m${fallos} FALLO(S)\x1b[0m`)
process.exit(fallos)
