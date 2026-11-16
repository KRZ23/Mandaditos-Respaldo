import { unlink } from 'fs/promises'
import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { notifyAdmins } from './notifications'
import { resolveAvatarPath, resolveDocumentPath } from '../config/uploads'

// ============================================================
// Borrado de cuenta (ciclo 66)
// ============================================================
// Lo que el usuario llama "borrar mi cuenta" son en realidad dos cosas que no
// se pueden tratar igual:
//
//   - Sus datos personales: nombre, correo, teléfono, foto, documentos,
//     ubicaciones, sesiones. Eso se borra de verdad.
//   - Los registros de lo que pasó: pedidos, cobros, reembolsos, reclamos,
//     sanciones y la auditoría del panel. Eso se queda, porque son la
//     contabilidad del negocio y, en el caso del libro de reclamaciones,
//     porque la ley obliga a conservarlo.
//
// La fila de `users` sobrevive como lápida para que esos registros sigan
// apuntando a algo. Sin nombre y sin correo no identifica a nadie, y con
// `deleted_at` puesto no puede volver a entrar.

/** Un pedido deja de estar en curso cuando se cierra o se cancela. */
const ESTADOS_CERRADOS = ['COMPLETED_CONFIRMED', 'CANCELLED']

export type MotivoBloqueo =
  | 'pedido_en_curso'
  | 'entrega_en_curso'
  | 'reembolso_pendiente'
  | 'reclamo_abierto'
  | 'es_comercio'
  | 'es_admin'

export interface Bloqueo {
  code: MotivoBloqueo
  /** Redactado para el usuario: dice qué pasa y qué hacer. */
  message: string
}

/**
 * Por qué esta cuenta todavía no se puede borrar, o `null` si se puede.
 *
 * No es burocracia: cada caso es algo que quedaría a medias. Un pedido en
 * curso deja a alguien esperando en la puerta; un reembolso pendiente es plata
 * nuestra que le debemos y que después no sabríamos a quién mandar; un reclamo
 * abierto tiene un plazo legal de respuesta.
 */
export async function motivoQueImpideBorrar(
  userId: string,
  role: string,
): Promise<Bloqueo | null> {
  // El administrador no se borra a sí mismo: su cuenta no es una persona que
  // ejerce un derecho, es el acceso al panel. Se quita desde dentro.
  if (role === 'PLATFORM_ADMIN') {
    return {
      code: 'es_admin',
      message: 'Las cuentas de administración no se borran desde la app.',
    }
  }

  // Un comercio tiene obligaciones abiertas con la plataforma y con sus
  // clientes, y la cuenta suele ser de varias personas. Se da de baja el
  // comercio primero, y eso se conversa.
  const comercio = await queryOne<{ n: string }>(
    'SELECT count(*)::text AS n FROM merchant_users WHERE user_id = $1',
    [userId],
  )
  if (Number(comercio?.n ?? 0) > 0) {
    return {
      code: 'es_comercio',
      message:
        'Tu cuenta está vinculada a un comercio. Escribinos para dar de baja el comercio antes de borrarla.',
    }
  }

  const enCurso = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM orders
      WHERE client_id = $1 AND status <> ALL($2::text[])`,
    [userId, ESTADOS_CERRADOS],
  )
  if (Number(enCurso?.n ?? 0) > 0) {
    return {
      code: 'pedido_en_curso',
      message: 'Tienes un pedido en curso. Espera a que termine o cancélalo antes de borrar la cuenta.',
    }
  }

  // `released_at IS NULL`: un encargo que ya soltó no lo ata, lo tiene otro.
  const entrega = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
      WHERE d.driver_id = $1 AND d.released_at IS NULL AND o.status <> ALL($2::text[])`,
    [userId, ESTADOS_CERRADOS],
  )
  if (Number(entrega?.n ?? 0) > 0) {
    return {
      code: 'entrega_en_curso',
      message: 'Tienes una entrega en curso. Termínala o suéltala antes de borrar la cuenta.',
    }
  }

  const reembolso = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM refunds
      WHERE requested_by = $1 AND status IN ('PENDING', 'SENT')`,
    [userId],
  )
  if (Number(reembolso?.n ?? 0) > 0) {
    return {
      code: 'reembolso_pendiente',
      message: 'Tienes un reembolso en trámite. Podrás borrar la cuenta cuando te llegue el dinero.',
    }
  }

  const reclamo = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM claims
      WHERE user_id = $1 AND status <> 'CERRADO'`,
    [userId],
  )
  if (Number(reclamo?.n ?? 0) > 0) {
    return {
      code: 'reclamo_abierto',
      message: 'Tienes un reclamo abierto. Podrás borrar la cuenta cuando se cierre.',
    }
  }

  return null
}

/** Borra del disco lo que ya no va a mirar nadie. Los fallos no detienen nada. */
async function borrarArchivo(ruta: string | null): Promise<void> {
  if (ruta) await unlink(ruta).catch(() => {})
}

/**
 * Borra los datos personales de una cuenta y la deja sin poder entrar.
 *
 * Todo lo que toca la base va en una transacción: si algo falla a la mitad, la
 * cuenta sigue entera y el usuario puede volver a intentarlo. Los archivos se
 * borran DESPUÉS de que la transacción cierre bien — al revés, un rollback
 * dejaría una cuenta viva con la foto y los documentos ya perdidos.
 *
 * Devuelve `false` si la cuenta no existe o ya estaba borrada, para que pedir
 * el borrado dos veces no sea un error.
 */
export async function borrarCuenta(userId: string): Promise<boolean> {
  const archivos = await withTransaction(async (client: PoolClient) => {
    // `FOR UPDATE`: entre leer el estado y escribir la lápida no queremos que
    // otra petición de la misma persona haga lo mismo en paralelo.
    const previo = await client.query<{ photo_file_name: string | null; deleted_at: Date | null }>(
      'SELECT photo_file_name, deleted_at FROM users WHERE id = $1 FOR UPDATE',
      [userId],
    )
    const fila = previo.rows[0]
    if (!fila || fila.deleted_at) return null

    const docs = await client.query<{ file_name: string }>(
      'SELECT file_name FROM driver_documents WHERE driver_id = $1',
      [userId],
    )

    // Sesiones primero: que no quede ninguna forma de volver a entrar mientras
    // se borra el resto.
    await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId])
    await client.query('DELETE FROM push_tokens WHERE user_id = $1', [userId])
    await client.query('DELETE FROM password_resets WHERE user_id = $1', [userId])

    // Dónde estuvo esta persona. No es contabilidad de nada: es un rastro de
    // sus movimientos y se va entero.
    await client.query('DELETE FROM driver_gps_track WHERE driver_id = $1', [userId])
    await client.query('DELETE FROM driver_gps_history WHERE driver_id = $1', [userId])

    // DNI, licencia, SOAT: documentos de identidad. Se van con la cuenta.
    await client.query('DELETE FROM driver_documents WHERE driver_id = $1', [userId])

    // La lápida.
    //
    // El correo se sustituye en vez de vaciarse porque la columna es UNIQUE y
    // NOT NULL: dos cuentas borradas chocarían. `.invalid` es el dominio que
    // el RFC 2606 reserva justo para esto — no existe ni puede existir, así
    // que nadie va a recibir un correo ahí por accidente.
    //
    // `token_version + 1` invalida en el acto cualquier JWT que siguiera
    // vivo: es la misma revocación que usa el cambio de contraseña.
    await client.query(
      `UPDATE users
          SET email = 'borrado_' || id::text || '@cuenta.invalid',
              first_name = 'Cuenta',
              last_name = 'eliminada',
              phone = NULL,
              photo_file_name = NULL,
              public_key = NULL,
              vehicle_plate = NULL,
              -- 2026-11-09: DNI y fecha de nacimiento son PII. Limpiar el DNI
              -- además lo libera para una cuenta nueva de la misma persona.
              dni = NULL,
              birth_date = NULL,
              password_hash = '!',
              -- Plan 90: sin esto, volver a entrar con la misma cuenta de
              -- Google chocaría con el índice único de la lápida.
              google_sub = NULL,
              token_version = token_version + 1,
              deleted_at = now()
        WHERE id = $1`,
      [userId],
    )

    return {
      foto: fila.photo_file_name,
      documentos: docs.rows.map((d) => d.file_name),
    }
  })

  if (!archivos) return false

  await borrarArchivo(archivos.foto ? resolveAvatarPath(archivos.foto) : null)
  for (const nombre of archivos.documentos) {
    await borrarArchivo(resolveDocumentPath(nombre))
  }
  return true
}

/** La cuenta viva que tiene este correo, para resolver una solicitud de la web. */
export async function buscarCuentaPorCorreo(
  email: string,
): Promise<{ id: string; role: string } | null> {
  return queryOne<{ id: string; role: string }>(
    'SELECT id, role FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL',
    [email],
  )
}

/** Deja la solicitud hecha desde la web. */
export async function registrarSolicitudWeb(datos: {
  email: string
  notes: string | null
  ip: string | null
}): Promise<void> {
  await query(
    `INSERT INTO account_deletion_requests (email, notes, requester_ip)
     VALUES ($1, $2, $3)`,
    [datos.email, datos.notes, datos.ip],
  )
  // Sin el correo en el aviso: es PII y la bandeja del panel lo muestra.
  notifyAdmins(
    'Solicitud de borrado de cuenta',
    'Alguien pidió borrar su cuenta desde la web. Revísala en el panel.',
    { type: 'admin_account_deletion' },
  ).catch(() => {})
}
