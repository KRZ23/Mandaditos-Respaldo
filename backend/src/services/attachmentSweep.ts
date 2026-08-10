import { query } from '../db'
import { resolveAttachmentPath, UPLOADS_DIR } from '../config/uploads'

// ============================================================
// MANDADITOS SAC - Los archivos que la purga deja atrás (ciclo 41)
// ============================================================
// `fn_purgar_chat` borra filas, no archivos: Postgres no toca el disco del
// servidor. Este barrido es la otra mitad.
//
// Va en Node y no en `pg_cron` por una razón distinta a la de siempre: no es
// que necesite hablar por socket, es que **necesita el sistema de archivos**, y
// eso `pg_cron` no lo tiene.

/** Una vez al día, media hora después del `purge-chat` de las 04:00 UTC. */
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000

/**
 * Borra del disco los adjuntos que ya no tienen fila.
 *
 * No se apoya en lo que devolvió `fn_purgar_chat` —esa lista se perdería si el
 * backend estuviera caído cuando corrió el cron— sino que compara el disco
 * contra la tabla. Es más lento y es lo correcto: recoge también los huérfanos
 * de una subida que falló a medias, y no depende de haber estado escuchando.
 */
export async function limpiarAdjuntosHuerfanos(): Promise<number> {
  const fs = await import('fs/promises')

  let enDisco: string[]
  try {
    enDisco = (await fs.readdir(UPLOADS_DIR)).filter((f) => f.startsWith('att_'))
  } catch {
    return 0
  }
  if (enDisco.length === 0) return 0

  const filas = await query<{ file_name: string }>('SELECT file_name FROM order_attachments')
  const vivos = new Set(filas.map((f) => f.file_name))

  let borrados = 0
  for (const archivo of enDisco) {
    if (vivos.has(archivo)) continue
    const ruta = resolveAttachmentPath(archivo)
    // Sin ruta válida no se toca: el nombre no cumple el patrón, así que no lo
    // escribió esta aplicación y no es asunto suyo borrarlo.
    if (!ruta) continue
    await fs.unlink(ruta).catch(() => {})
    borrados++
  }

  if (borrados > 0) console.log(`[Adjuntos] ${borrados} archivo(s) huérfano(s) borrado(s)`)
  return borrados
}

export function startAttachmentSweep(): NodeJS.Timeout {
  // Una pasada al arrancar: si el backend estuvo caído cuando corrió el cron,
  // los archivos de esa purga siguen ocupando disco.
  limpiarAdjuntosHuerfanos().catch((err) => console.error('[Adjuntos] sweep inicial:', err))

  const timer = setInterval(() => {
    limpiarAdjuntosHuerfanos().catch((err) => console.error('[Adjuntos] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
