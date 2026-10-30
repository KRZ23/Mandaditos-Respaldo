import 'dotenv/config'
import { createHash } from 'crypto'
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { pool } from './db'

// ============================================================
// MANDADITOS SAC - Migraciones automáticas
// ============================================================
// Railway lo corre como pre-deploy (`npm run migrate`), ANTES de que el código
// nuevo reciba tráfico. Si una migración falla, el despliegue se aborta y sigue
// sirviendo la versión anterior: nunca más código nuevo con una base vieja.
//
// Pasó dos veces la misma semana: la 82 (`invited_at`) dejó `/admin/users` en
// 500 y la 85 (`is_driver`) tumbó TODO login de producción el 2026-10-30.
//
// Reglas:
//   - Los archivos de `src/schema/` se aplican en orden natural (`sort -V`) y
//     se registran en `schema_migrations`. Uno registrado no se vuelve a correr.
//   - La primera vez (tabla vacía) se registran como `baseline`, SIN correrlos,
//     todos los archivos hasta `BASELINE`: la base ya los tiene, y correrlos de
//     nuevo sembraría datos de prueba (`00`) o borraría columnas (`14`).
//   - Un archivo que empieza con `-- migrate:manual` no se aplica solo: es para
//     lo destructivo o lo que hay que coordinar. Se avisa y se sigue.
//   - Cada archivo trae su propio BEGIN/COMMIT. No se envuelve en otra
//     transacción porque el COMMIT del archivo cerraría la de afuera.
//
// A mano: `npm run migrate` (aplica) o `npm run migrate -- --estado` (solo lista).

/** El último archivo que ya estaba en producción al crear este runner. */
const BASELINE = '85_cambio_de_rol.sql'

/** Clave del advisory lock: dos despliegues a la vez no migran a la vez. */
const LOCK_KEY = 7_202_610_30

const DIR = process.env.SCHEMA_DIR ?? path.resolve(__dirname, '../src/schema')

const naturalCompare = new Intl.Collator('en', { numeric: true }).compare

function archivos(): string[] {
  return readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort(naturalCompare)
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

async function main() {
  const soloEstado = process.argv.includes('--estado')
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY])

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('baseline', 'applied')),
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`)

    const todos = archivos()
    const { rows } = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations',
    )
    const hechos = new Map(rows.map((r) => [r.name, r.checksum]))

    if (hechos.size === 0) {
      if (!todos.includes(BASELINE)) {
        throw new Error(`No está ${BASELINE} en ${DIR}: no se puede fijar la base`)
      }
      const base = todos.filter((f) => naturalCompare(f, BASELINE) <= 0)
      for (const f of base) {
        const sum = sha(readFileSync(path.join(DIR, f), 'utf8'))
        if (!soloEstado) {
          await client.query(
            `INSERT INTO schema_migrations (name, checksum, source) VALUES ($1, $2, 'baseline')`,
            [f, sum],
          )
        }
        hechos.set(f, sum)
      }
      console.log(
        soloEstado
          ? `[migrate] sin base todavía: la primera corrida fijará ${base.length} archivos hasta ${BASELINE}`
          : `[migrate] base fijada: ${base.length} archivos hasta ${BASELINE}, sin ejecutarlos`,
      )
    }

    for (const f of todos) {
      const sql = readFileSync(path.join(DIR, f), 'utf8')
      const previo = hechos.get(f)
      if (previo) {
        if (previo !== sha(sql)) {
          console.warn(`[migrate] ${f} cambió después de aplicarse; no se vuelve a correr`)
        }
        continue
      }
      if (/^\s*--\s*migrate:manual\b/.test(sql)) {
        console.warn(`[migrate] ${f} es manual: no se aplica solo`)
        continue
      }
      if (soloEstado) {
        console.log(`[migrate] pendiente: ${f}`)
        continue
      }

      console.log(`[migrate] aplicando ${f}…`)
      try {
        await client.query(sql)
      } catch (err) {
        // Si el archivo abrió su transacción, el error la deja abortada.
        await client.query('ROLLBACK').catch(() => {})
        throw new Error(`${f}: ${(err as Error).message}`)
      }
      await client.query(
        `INSERT INTO schema_migrations (name, checksum, source) VALUES ($1, $2, 'applied')`,
        [f, sha(sql)],
      )
      console.log(`[migrate] ✓ ${f}`)
    }

    console.log('[migrate] base al día')
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {})
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error('[migrate] FALLÓ:', err instanceof Error ? err.message : err)
  process.exit(1)
})
