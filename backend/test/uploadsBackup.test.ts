// ============================================================
// Copia cifrada de los archivos subidos (plan de backups, APF3)
// ============================================================
// No necesita base de datos: un directorio temporal hace de volumen, un Map hace
// de bucket, y el cifrado es age de verdad (se descifra para comprobarlo).

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  copiarArchivos,
  cifradorAge,
  PREFIJO_VIVOS,
  PREFIJO_ELIMINADOS,
  type Almacen,
} from '../src/services/uploadsBackup'

/** Un bucket en memoria con el mismo contrato que el de R2. */
function almacenEnMemoria() {
  const objetos = new Map<string, Uint8Array>()
  const almacen: Almacen = {
    async listar(prefijo) {
      return [...objetos.keys()]
        .filter((k) => k.startsWith(prefijo) && k.endsWith('.age'))
        .map((k) => k.slice(prefijo.length, -'.age'.length))
    },
    async subir(clave, datos) {
      objetos.set(clave, datos)
    },
    async mover(desde, hasta) {
      const d = objetos.get(desde)
      if (!d) throw new Error('no existe ' + desde)
      objetos.set(hasta, d)
      objetos.delete(desde)
    },
  }
  return { objetos, almacen }
}

describe('copia cifrada de uploads', () => {
  let dir = ''
  let identidad = ''
  let cifrar: Awaited<ReturnType<typeof cifradorAge>>
  let age: typeof import('age-encryption')

  before(async () => {
    age = await import('age-encryption')
    identidad = await age.generateIdentity()
    cifrar = await cifradorAge(await age.identityToRecipient(identidad))
  })

  /** Volumen nuevo para cada prueba. */
  async function volumen(archivos: Record<string, string>) {
    dir = await mkdtemp(path.join(tmpdir(), 'uploads-'))
    for (const [nombre, contenido] of Object.entries(archivos)) await writeFile(path.join(dir, nombre), contenido)
    return dir
  }

  after(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  test('sube lo que falta, cifrado: el bucket no ve el contenido y la clave privada lo recupera', async () => {
    const d = await volumen({ 'doc_aaa.pdf': 'DNI de Carlos 12345678', 'avatar_bbb.jpg': 'foto' })
    const { objetos, almacen } = almacenEnMemoria()

    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.subidos, 2)
    assert.equal(r.errores, 0)
    assert.deepEqual([...objetos.keys()].sort(), [`${PREFIJO_VIVOS}avatar_bbb.jpg.age`, `${PREFIJO_VIVOS}doc_aaa.pdf.age`])

    const guardado = objetos.get(`${PREFIJO_VIVOS}doc_aaa.pdf.age`)!
    assert.ok(!Buffer.from(guardado).includes('DNI de Carlos'), 'el contenido salió en claro')

    const dec = new age.Decrypter()
    dec.addIdentity(identidad)
    const claro = await dec.decrypt(guardado, 'text')
    assert.equal(claro, 'DNI de Carlos 12345678')
  })

  test('es idempotente: la segunda pasada no sube nada', async () => {
    const d = await volumen({ 'doc_aaa.pdf': 'x', 'doc_bbb.pdf': 'y' })
    const { almacen } = almacenEnMemoria()

    await copiarArchivos({ dir: d, almacen, cifrar })
    const otra = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(otra.subidos, 0)
    assert.equal(otra.movidos, 0)
  })

  test('un archivo que desaparece del volumen se aparta a uploads-eliminados/, no se borra', async () => {
    const d = await volumen({ 'a_1.jpg': '1', 'a_2.jpg': '2', 'a_3.jpg': '3' })
    const { objetos, almacen } = almacenEnMemoria()
    await copiarArchivos({ dir: d, almacen, cifrar })

    await rm(path.join(d, 'a_3.jpg')) // el dueño borró su cuenta
    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.movidos, 1)
    assert.equal(r.frenado, false)
    assert.ok(!objetos.has(`${PREFIJO_VIVOS}a_3.jpg.age`))
    assert.ok(objetos.has(`${PREFIJO_ELIMINADOS}a_3.jpg.age`), 'debe quedar recuperable por el plazo de la regla')
    assert.ok(objetos.has(`${PREFIJO_VIVOS}a_1.jpg.age`))
  })

  test('FRENO: un volumen vacío o roto no se lleva la copia detrás', async () => {
    const d = await volumen({ 'a_1.jpg': '1', 'a_2.jpg': '2', 'a_3.jpg': '3', 'a_4.jpg': '4' })
    const { objetos, almacen } = almacenEnMemoria()
    await copiarArchivos({ dir: d, almacen, cifrar })

    for (const n of ['a_1.jpg', 'a_2.jpg', 'a_3.jpg']) await rm(path.join(d, n)) // queda 1 de 4
    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.frenado, true)
    assert.equal(r.movidos, 0)
    assert.equal([...objetos.keys()].filter((k) => k.startsWith(PREFIJO_VIVOS)).length, 4, 'la copia debe quedar intacta')
    assert.equal([...objetos.keys()].filter((k) => k.startsWith(PREFIJO_ELIMINADOS)).length, 0)
  })

  test('FRENO: volumen totalmente vacío con copia existente', async () => {
    const d = await volumen({ 'a_1.jpg': '1', 'a_2.jpg': '2' })
    const { objetos, almacen } = almacenEnMemoria()
    await copiarArchivos({ dir: d, almacen, cifrar })

    await rm(d, { recursive: true, force: true })
    await mkdir(d)
    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.frenado, true)
    assert.equal(objetos.size, 2)
  })

  test('un error al subir un archivo no corta los demás y se cuenta', async () => {
    const d = await volumen({ 'a_1.jpg': '1', 'a_2.jpg': '2', 'a_3.jpg': '3' })
    const { objetos, almacen } = almacenEnMemoria()
    const subirReal = almacen.subir
    almacen.subir = async (clave, datos) => {
      if (clave.includes('a_2')) throw new Error('R2 caído')
      return subirReal(clave, datos)
    }

    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.subidos, 2)
    assert.equal(r.errores, 1)
    assert.ok(!objetos.has(`${PREFIJO_VIVOS}a_2.jpg.age`))

    almacen.subir = subirReal // se recupera: la próxima pasada lo reintenta
    const otra = await copiarArchivos({ dir: d, almacen, cifrar })
    assert.equal(otra.subidos, 1)
    assert.equal(otra.errores, 0)
  })

  test('nombres raros y subcarpetas no se respaldan ni forman claves peligrosas', async () => {
    const d = await volumen({ 'doc_ok.pdf': 'ok', '.oculto': 'x', 'con espacio.jpg': 'x' })
    await mkdir(path.join(d, 'subcarpeta'))
    await writeFile(path.join(d, 'subcarpeta', 'doc_dentro.pdf'), 'x')
    const { objetos, almacen } = almacenEnMemoria()

    const r = await copiarArchivos({ dir: d, almacen, cifrar })

    assert.equal(r.subidos, 1)
    assert.deepEqual([...objetos.keys()], [`${PREFIJO_VIVOS}doc_ok.pdf.age`])
  })

  test('el archivo cifrado lo abre la herramienta age de la línea de comandos (formato estándar)', async () => {
    // Es lo que usa restaurar.sh: la prueba comprueba que no depende de esta librería.
    const { execFileSync } = await import('node:child_process')
    let hayAge = true
    try {
      execFileSync('age', ['--version'], { stdio: 'ignore' })
    } catch {
      hayAge = false
    }
    if (!hayAge) return // en CI no hay binario age: queda cubierto por el descifrado de arriba

    const d = await volumen({ 'doc_cli.pdf': 'contenido para la CLI' })
    const { objetos, almacen } = almacenEnMemoria()
    await copiarArchivos({ dir: d, almacen, cifrar })

    const claveArchivo = path.join(d, '..', 'identidad-prueba.txt')
    await writeFile(claveArchivo, identidad + '\n')
    const cifrado = path.join(d, '..', 'cifrado-prueba.age')
    await writeFile(cifrado, objetos.get(`${PREFIJO_VIVOS}doc_cli.pdf.age`)!)
    const claro = execFileSync('age', ['-d', '-i', claveArchivo, cifrado]).toString()
    await rm(claveArchivo, { force: true })
    await rm(cifrado, { force: true })

    assert.equal(claro, 'contenido para la CLI')
  })
})
