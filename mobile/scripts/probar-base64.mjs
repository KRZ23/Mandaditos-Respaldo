// Round-trip de base64 con las funciones REALES de la app (ciclo 41).
//
// El script `ciclo-completo-adjunto.mjs` prueba el viaje por el servidor con
// @noble directo, así que nunca tocaba `base64ToBytes`/`bytesToBase64` — que es
// justo donde vivía la corrupción: `new Uint8Array((largo * 3) / 4)` solo da un
// entero cuando el largo es múltiplo de 4, y con padding truncaba el array y
// envenenaba los últimos bytes a 0xFF.
//
// Como `detectarImagen` solo mira la cabecera, una foto con la cola corrupta
// seguía pareciendo un JPEG válido y el daño pasaba callado. Por eso esto se
// comprueba aparte y con tamaños que cubran los tres restos posibles.
//
// Uso: node scripts/probar-base64.mjs

import { readFileSync } from 'fs'

// El servicio importa `expo-file-system`, que no existe fuera de la app. Se
// extraen las dos funciones del fuente en vez de importar el módulo entero.
const fuente = readFileSync(new URL('../src/services/attachmentService.ts', import.meta.url), 'utf8')
const recorte = fuente
  .slice(fuente.indexOf("const B64 ="), fuente.indexOf('/**\n * La cabecera de ngrok'))
  .replace(/export function/g, 'function')
  .replace(/: Uint8Array|: string|\(base64: string\)|\(bytes: Uint8Array\)/g, (m) =>
    m.startsWith('(') ? m.replace(/: \w+/, '') : '',
  )
const { base64ToBytes, bytesToBase64 } = new Function(
  `${recorte}; return { base64ToBytes, bytesToBase64 }`,
)()

let fallos = 0
const ok = (m) => console.log(`  \x1b[32mOK\x1b[0m   ${m}`)
const bad = (m) => {
  console.log(`  \x1b[31mFALLA\x1b[0m ${m}`)
  fallos++
}

console.log('── Vectores conocidos (RFC 4648) ──')
for (const [texto, esperado] of [
  ['', ''],
  ['f', 'Zg=='],
  ['fo', 'Zm8='],
  ['foo', 'Zm9v'],
  ['foob', 'Zm9vYg=='],
  ['fooba', 'Zm9vYmE='],
  ['foobar', 'Zm9vYmFy'],
]) {
  const bytes = new Uint8Array([...texto].map((c) => c.charCodeAt(0)))
  const codificado = bytesToBase64(bytes)
  const vuelta = Buffer.from(base64ToBytes(esperado))

  if (codificado === esperado) ok(`codifica "${texto}" → ${esperado || '(vacío)'}`)
  else bad(`codifica "${texto}": esperaba "${esperado}", obtuvo "${codificado}"`)

  if (vuelta.toString() === texto) ok(`decodifica ${esperado || '(vacío)'} → "${texto}"`)
  else bad(`decodifica "${esperado}": esperaba "${texto}", obtuvo "${vuelta.toString()}" (${vuelta.toString('hex')})`)
}

console.log('\n── Round-trip con los tres restos posibles ──')
// Los tamaños importan: %3 === 0 no lleva padding, 1 lleva "==" y 2 lleva "=".
// El bug solo aparecía en los dos últimos.
for (const largo of [3000, 3001, 3002, 1, 2, 3, 4095, 4096, 4097]) {
  const original = Buffer.alloc(largo)
  for (let i = 0; i < largo; i++) original[i] = (i * 7 + 13) % 256
  const vuelta = Buffer.from(base64ToBytes(bytesToBase64(new Uint8Array(original))))

  if (original.equals(vuelta)) ok(`${largo} bytes (resto ${largo % 3}) vuelve idéntico`)
  else {
    const primerFallo = [...original].findIndex((b, i) => b !== vuelta[i])
    bad(`${largo} bytes: difiere desde el byte ${primerFallo} (largo ${vuelta.length} vs ${largo})`)
  }
}

console.log('\n── Contra la implementación de Node ──')
for (const largo of [10, 11, 12, 999, 1000, 1001]) {
  const original = Buffer.alloc(largo)
  for (let i = 0; i < largo; i++) original[i] = (i * 31 + 7) % 256
  const mio = bytesToBase64(new Uint8Array(original))
  const suyo = original.toString('base64')
  if (mio === suyo) ok(`${largo} bytes: mismo base64 que Buffer`)
  else bad(`${largo} bytes: base64 distinto\n    mío:  ${mio.slice(-12)}\n    Node: ${suyo.slice(-12)}`)

  const desdeNode = Buffer.from(base64ToBytes(suyo))
  if (desdeNode.equals(original)) ok(`${largo} bytes: decodifica lo que Node codificó`)
  else bad(`${largo} bytes: no decodifica bien lo de Node`)
}

console.log('\n── La cola, que es donde se rompía ──')
// Una "foto" JPEG cuyo largo NO es múltiplo de 3: el caso real más común.
const foto = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00])
const recuperada = Buffer.from(base64ToBytes(foto.toString('base64')))
if (foto.equals(recuperada)) ok('los últimos bytes de un JPEG sobreviven')
else bad(`la cola se corrompió: ${recuperada.toString('hex')} en vez de ${foto.toString('hex')}`)

console.log(fallos === 0 ? '\n\x1b[32mBASE64 OK\x1b[0m' : `\n\x1b[31m${fallos} FALLO(S)\x1b[0m`)
process.exit(fallos)
