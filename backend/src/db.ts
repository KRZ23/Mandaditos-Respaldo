import { Pool, PoolClient, defaults, types } from 'pg'

// `timestamp` SIN zona (OID 1114) se lee como UTC. La base corre en UTC y esas
// columnas se llenan con `now()`, pero node-postgres las interpretaba en la
// zona del proceso (America/Lima): cada fecha viajaba cinco horas al futuro
// ("Hace -1 días" en el historial de Courier, "En vivo -17913s"). Es el mismo
// fallo que el ciclo 69 arregló columna por columna; acá se cierra para todas.
// `timestamptz` (1184) ya trae la zona y no cambia.
types.setTypeParser(1114, (valor: string) => new Date(valor.replace(' ', 'T') + 'Z'))

// Y al ESCRIBIR, lo mismo (2026-11-01). Sin esto, un `Date` de JavaScript que va
// como parámetro sale en la zona del proceso ("…T01:09-05:00"); una columna
// `timestamp` sin zona descarta el desfase y guarda la hora de Lima, que la
// línea de arriba relee como UTC: cinco horas de atraso. Todo enlace de
// "olvidé mi contraseña" (30 min) nacía vencido. Con esto el `Date` sale en UTC
// y se guarda igual que `now()`. En `timestamptz` no cambia nada: lleva la zona.
defaults.parseInputDatesAsUTC = true

// SSL con `DATABASE_URL`, salvo `DB_SSL=false` (ciclo 78).
//
// Supabase y el Postgres de Railway (imagen postgres-ssl) sirven SSL con un
// certificado que no firma una CA pública, de ahí `rejectUnauthorized: false`.
// La base de desarrollo (`mandaditos-pg-local`, misma imagen) también sirve SSL;
// `DB_SSL=false` es para un Postgres sin SSL (el del sistema, la imagen oficial),
// donde forzarlo falla con "The server does not support SSL connections".
// Ojo: no agregar `?sslmode=require` a la URL — `pg` lo trata como
// verify-full, pisa este objeto y rechaza el certificado autofirmado.
const dbSsl = process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false }

export const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: dbSsl,
    })
  : new Pool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME || 'mandaditos',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || '',
    })

export async function query<T = any>(text: string, params?: unknown[]): Promise<T[]> {
  const result = await pool.query(text, params)
  return result.rows as T[]
}

export async function queryOne<T = any>(text: string, params?: unknown[]): Promise<T | null> {
  const rows = await query<T>(text, params)
  return rows[0] ?? null
}

/**
 * Varias sentencias en una transacción, sobre el mismo cliente del pool.
 *
 * Casi todo el backend se arregla con una sola sentencia —que en Postgres ya es
 * atómica—, y ese sigue siendo el camino por defecto. Esto es para lo que no
 * cabe en una: aceptar una oferta (ciclo 27) necesita leer, decidir con un
 * mensaje de error distinto por cada motivo, y escribir en cuatro tablas sin
 * que nadie se cuele en medio.
 *
 * Si `fn` lanza, hace ROLLBACK y vuelve a lanzar: el error llega intacto a la
 * ruta, que es la que sabe traducirlo a un código HTTP.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}
