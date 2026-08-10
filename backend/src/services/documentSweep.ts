import { query } from '../db'
import { notifyUser } from './notifications'
import { getIo } from '../ws/io'

// ============================================================
// MANDADITOS SAC - Documentos que vencen (ciclo 39)
// ============================================================
// Un SOAT vencido es exactamente el caso que el DS 006-2025-MTC quiere evitar,
// y no avisa: la fecha pasa y nadie se entera. Sin este barrido, aprobar un
// documento sería una foto del día en que se aprobó.
//
// Va en Node y no en `pg_cron` por el criterio de siempre: avisa por push y por
// socket. Lo que solo toca datos —la purga de GPS del ciclo 30— sigue en cron.

/**
 * Una vez por hora. No hace falta más: los documentos vencen por día, no por
 * minuto, y el corte real lo aplica `POST /gps/online` en cada intento de
 * ponerse en línea.
 */
const SWEEP_INTERVAL_MS = 60 * 60 * 1000

/** Con cuánta antelación se avisa de que algo está por vencer. */
const AVISO_DIAS = 7

/**
 * Manda a revisión a quien se le venció algo.
 *
 * `PENDING_REVIEW`, no `SUSPENDED`: se le pide que suba el papel nuevo y sigue.
 * La diferencia importa para quien vive de esto — suspender suena a castigo y
 * esto no lo es (D3).
 */
export async function revisarVencimientos(): Promise<number> {
  const vencidos = await query<{ driver_id: string; kind: string }>(
    `UPDATE driver_documents d
        SET status = 'PENDING', reviewed_at = NULL, reviewed_by = NULL,
            reject_reason = 'Venció y hay que volver a subirlo'
      WHERE d.status = 'APPROVED'
        AND d.expires_at IS NOT NULL
        AND d.expires_at < current_date
      RETURNING d.driver_id, d.kind`,
  )
  if (vencidos.length === 0) return 0

  const afectados = [...new Set(vencidos.map((v) => v.driver_id))]

  await query(
    `UPDATE users SET account_status = 'PENDING_REVIEW'
      WHERE id = ANY($1) AND account_status = 'ACTIVE'`,
    [afectados],
  )

  // Y fuera de línea: si estaba conectado, deja de recibir mandados ahora, no
  // en su próximo intento de activarse.
  await query('UPDATE driver_gps_track SET is_online = false WHERE driver_id = ANY($1)', [
    afectados,
  ])

  for (const driverId of afectados) {
    const suyos = vencidos.filter((v) => v.driver_id === driverId).map((v) => v.kind)
    notifyUser(
      driverId,
      'Se te venció un documento',
      `Tienes que volver a subir: ${suyos.join(', ')}. Mientras tanto no puedes tomar mandados.`,
      { type: 'document_expired' },
    ).catch(() => {})
    getIo().to(`user:${driverId}`).emit('driver:offline', {
      reason: 'stale',
      timestamp: new Date().toISOString(),
    })
  }

  console.log(`[Docs] ${vencidos.length} documento(s) vencido(s), ${afectados.length} repartidor(es)`)
  return vencidos.length
}

/**
 * Avisa de lo que está por vencer, una sola vez.
 *
 * Sin esto, el repartidor se entera el día que ya no puede trabajar. Con una
 * semana le da tiempo a renovar el SOAT sin perder días de ingreso, que es todo
 * el sentido de avisar.
 */
export async function avisarPorVencer(): Promise<number> {
  const proximos = await query<{ driver_id: string; kind: string; dias: string }>(
    `SELECT driver_id, kind, (expires_at - current_date)::text AS dias
       FROM driver_documents
      WHERE status = 'APPROVED'
        AND expires_at = current_date + ($1 || ' days')::interval`,
    [String(AVISO_DIAS)],
  )

  for (const doc of proximos) {
    notifyUser(
      doc.driver_id,
      'Un documento tuyo está por vencer',
      `Tu ${doc.kind.toLowerCase()} vence en ${doc.dias} días. Súbelo renovado para no quedarte sin trabajar.`,
      { type: 'document_expiring' },
    ).catch(() => {})
  }

  return proximos.length
}

export async function sweepDocuments(): Promise<void> {
  await revisarVencimientos()
  await avisarPorVencer()
}

export function startDocumentSweep(): NodeJS.Timeout {
  // Una pasada al arrancar: si el servidor estuvo caído un día, los
  // vencimientos de ese día tienen que aplicarse ya, no dentro de una hora.
  sweepDocuments().catch((err) => console.error('[Docs] sweep inicial:', err))

  const timer = setInterval(() => {
    sweepDocuments().catch((err) => console.error('[Docs] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
