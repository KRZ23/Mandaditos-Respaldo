import { readdir, readFile, stat } from 'fs/promises'
import path from 'path'
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { UPLOADS_DIR } from '../config/uploads'
import { registrarCopiaArchivos } from './metricas'

// ============================================================
// MANDADITOS SAC - Copia cifrada de los archivos subidos (plan de backups, APF3)
// ============================================================
// `/app/uploads` es un volumen de Railway y en el plan Hobby no tiene backups.
// Ahí viven fotos de perfil, fotos de encargos, capturas de pago y los
// **documentos de identidad de los repartidores**. Sin esta copia, perder el
// volumen es perderlos para siempre.
//
// Cada archivo se cifra con `age` ANTES de salir de Railway (con la misma clave
// pública que cifra el dump de la base) y se sube a R2:
//
//   uploads/<nombre>.age              lo que hay hoy en el volumen
//   uploads-eliminados/<nombre>.age   lo que ya no está en el volumen
//
// **Por qué un prefijo de eliminados y no borrar directamente.** Borrar de la
// copia lo que desaparece del volumen resuelve el derecho de supresión, pero
// convierte un volumen perdido en una copia perdida: el barrido "espejo"
// borraría todo. Moviendo, la regla de ciclo de vida de `uploads-eliminados/`
// (30 días) hace dos cosas con un solo mecanismo y sin guardar estado:
//   - un borrado accidental se puede deshacer durante 30 días;
//   - una cuenta borrada desaparece de la copia en un plazo dicho, no "nunca".
// `CopyObject` crea un objeto nuevo, así que el reloj de los 30 días arranca en
// el momento de moverlo.
//
// **Freno de seguridad.** Si el volumen aparece con menos de la mitad de lo
// que ya está respaldado, no se mueve NADA: lo más probable es un volumen
// vacío o roto, y mover en ese momento sería llevarse la copia detrás.
//
// Los nombres son aleatorios e inmutables (`avatar_<32 hex>`, `doc_<32 hex>`):
// el nombre es la identidad, así que solo se sube lo que falta, sin comparar
// contenido.

export const PREFIJO_VIVOS = 'uploads/'
export const PREFIJO_ELIMINADOS = 'uploads-eliminados/'
const SUFIJO = '.age'

/** Por debajo de esta fracción de lo respaldado, el volumen se considera roto. */
const FRACCION_MINIMA = 0.5

/** Cada 6 h: es incremental y barato (un listado y las altas), y acota el RPO de los archivos. */
const INTERVALO_MS = 6 * 60 * 60 * 1000

/** Lo que se acepta como nombre de archivo al armar una clave del bucket. */
const NOMBRE_SEGURO = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

export interface Almacen {
  /** Nombres de archivo (sin prefijo ni sufijo) de todo lo que hay bajo `prefijo`. */
  listar(prefijo: string): Promise<string[]>
  subir(clave: string, datos: Uint8Array): Promise<void>
  mover(desde: string, hasta: string): Promise<void>
}

export type Cifrar = (datos: Uint8Array) => Promise<Uint8Array>

export interface ResultadoCopia {
  locales: number
  respaldados: number
  subidos: number
  movidos: number
  /** Los que no se pudieron subir (se reintentan en la próxima pasada). */
  errores: number
  /** El freno de seguridad impidió mover lo que falta del volumen. */
  frenado: boolean
}

/** Los archivos regulares del volumen. Lo que no encaja en un nombre seguro no se toca. */
async function archivosLocales(dir: string): Promise<string[]> {
  let nombres: string[]
  try {
    nombres = await readdir(dir)
  } catch {
    return []
  }
  const resultado: string[] = []
  for (const nombre of nombres) {
    if (!NOMBRE_SEGURO.test(nombre)) continue
    const info = await stat(path.join(dir, nombre)).catch(() => null)
    if (info?.isFile()) resultado.push(nombre)
  }
  return resultado
}

/**
 * Una pasada: sube lo que falta y aparta lo que ya no está. Idempotente: se
 * puede correr las veces que haga falta y la segunda no hace nada.
 */
export async function copiarArchivos(deps: {
  dir: string
  almacen: Almacen
  cifrar: Cifrar
}): Promise<ResultadoCopia> {
  const { dir, almacen, cifrar } = deps

  const locales = await archivosLocales(dir)
  const respaldados = new Set(await almacen.listar(PREFIJO_VIVOS))
  const delVolumen = new Set(locales)

  const faltantesEnCopia = locales.filter((n) => !respaldados.has(n))
  const ausentesDelVolumen = [...respaldados].filter((n) => !delVolumen.has(n))

  const resultado: ResultadoCopia = {
    locales: locales.length,
    respaldados: respaldados.size,
    subidos: 0,
    movidos: 0,
    errores: 0,
    frenado: false,
  }

  for (const nombre of faltantesEnCopia) {
    try {
      const datos = await readFile(path.join(dir, nombre))
      await almacen.subir(`${PREFIJO_VIVOS}${nombre}${SUFIJO}`, await cifrar(datos))
      resultado.subidos++
    } catch (err) {
      resultado.errores++
      console.error(`[Uploads] no se pudo respaldar ${nombre}:`, err instanceof Error ? err.message : err)
    }
  }

  if (ausentesDelVolumen.length > 0) {
    if (locales.length < respaldados.size * FRACCION_MINIMA) {
      resultado.frenado = true
      console.error(
        `[Uploads] FRENO: el volumen tiene ${locales.length} archivo(s) y la copia ${respaldados.size}. ` +
          `No se mueve nada; revisar el volumen antes de que se pierda la copia.`,
      )
    } else {
      for (const nombre of ausentesDelVolumen) {
        try {
          await almacen.mover(
            `${PREFIJO_VIVOS}${nombre}${SUFIJO}`,
            `${PREFIJO_ELIMINADOS}${nombre}${SUFIJO}`,
          )
          resultado.movidos++
        } catch (err) {
          resultado.errores++
          console.error(`[Uploads] no se pudo apartar ${nombre}:`, err instanceof Error ? err.message : err)
        }
      }
    }
  }

  return resultado
}

// ── R2 ──

export function almacenR2(cfg: { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string }): Almacen {
  const s3 = new S3Client({
    region: 'auto',
    endpoint: cfg.endpoint,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  })
  return {
    async listar(prefijo) {
      const nombres: string[] = []
      let token: string | undefined
      do {
        const r = await s3.send(
          new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: prefijo, ContinuationToken: token }),
        )
        for (const o of r.Contents ?? []) {
          if (o.Key?.endsWith(SUFIJO)) nombres.push(o.Key.slice(prefijo.length, -SUFIJO.length))
        }
        token = r.IsTruncated ? r.NextContinuationToken : undefined
      } while (token)
      return nombres
    },
    async subir(clave, datos) {
      await s3.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: clave, Body: datos }))
    },
    async mover(desde, hasta) {
      await s3.send(new CopyObjectCommand({ Bucket: cfg.bucket, CopySource: `${cfg.bucket}/${desde}`, Key: hasta }))
      await s3.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: desde }))
    },
  }
}

/**
 * `age-encryption` es solo ESM y el backend compila a CommonJS: se carga acá,
 * al usarlo, y no al arrancar. Si el runtime no pudiera cargarlo, falla esta
 * copia —con su mensaje— y no el servidor entero.
 */
export async function cifradorAge(recipient: string): Promise<Cifrar> {
  const age = await import('age-encryption')
  return async (datos) => {
    const e = new age.Encrypter()
    e.addRecipient(recipient)
    return e.encrypt(datos)
  }
}

async function avisar(sufijo: string): Promise<void> {
  const url = process.env.UPLOADS_HEALTHCHECK_URL
  if (!url) return
  await fetch(`${url}${sufijo}`, { signal: AbortSignal.timeout(10_000) }).catch(() => {})
}

/** Una pasada con la configuración del entorno. `null` si la copia no está configurada. */
export async function respaldarUploads(): Promise<ResultadoCopia | null> {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, AGE_PUBLIC_KEY } = process.env
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !AGE_PUBLIC_KEY) return null

  await avisar('/start')
  try {
    const r = await copiarArchivos({
      dir: UPLOADS_DIR,
      almacen: almacenR2({
        endpoint: R2_ENDPOINT,
        bucket: R2_BUCKET,
        accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY,
      }),
      cifrar: await cifradorAge(AGE_PUBLIC_KEY),
    })
    console.log(
      `[Uploads] copia: ${r.locales} en el volumen, ${r.subidos} subido(s), ${r.movidos} apartado(s)` +
        (r.errores ? `, ${r.errores} con error` : '') +
        (r.frenado ? ', FRENADO' : ''),
    )
    await avisar(r.errores > 0 || r.frenado ? '/1' : '/0')
    registrarCopiaArchivos(r.errores === 0 && !r.frenado)
    return r
  } catch (err) {
    console.error('[Uploads] la copia falló:', err instanceof Error ? err.message : err)
    await avisar('/1')
    registrarCopiaArchivos(false)
    return null
  }
}

export function startUploadsBackupSweep(): NodeJS.Timeout | null {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, AGE_PUBLIC_KEY } = process.env
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !AGE_PUBLIC_KEY) {
    console.log('[Uploads] copia cifrada desactivada: faltan variables de R2 o AGE_PUBLIC_KEY')
    return null
  }

  // Una pasada poco después de arrancar, para no competir con el arranque.
  setTimeout(() => void respaldarUploads(), 60_000).unref()

  const timer = setInterval(() => void respaldarUploads(), INTERVALO_MS)
  timer.unref()
  return timer
}
