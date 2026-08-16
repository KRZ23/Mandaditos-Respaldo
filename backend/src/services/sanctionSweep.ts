import { query } from '../db'
import { notifyUser, notifyAdmins } from './notifications'
import {
  DOCUMENT_REVIEW_SLA_HOURS,
  DOCUMENT_SLA_ALERT_COOLDOWN_MS,
  DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES,
  SANCTION_SWEEP_INTERVAL_MS,
} from '../config/sanctions'

// ============================================================
// MANDADITOS SAC - Barrido de sanciones y bandeja (ciclo 43)
// ============================================================
// Dos esperas que el sistema dejaba abiertas sin que nadie las cerrara:
//
//   · La suspensión temporal, que no se levanta sola si nadie la levanta.
//   · La bandeja de documentos, donde un repartidor puede quedarse bloqueado
//     indefinidamente porque a nadie le llegó el aviso de que hay papeles
//     esperando.
//
// Va en Node y no en `pg_cron` por el criterio del ciclo 30: manda push, y las
// push necesitan la red del proceso. Lo que solo toca datos —la purga de GPS,
// la del chat— sigue en pg_cron.

/**
 * Devuelve al ruedo a quien ya cumplió su plazo.
 *
 * `token_version` NO se baja, igual que en la restauración manual del ciclo 39:
 * bajarla reviviría las sesiones viejas, incluida la que motivó la suspensión.
 * Tiene que volver a iniciar sesión, que además es lo que hace que la app se
 * entere de que ya puede entrar.
 *
 * El `RETURNING` trae el rol porque el mensaje no puede ser el mismo para los
 * dos: al repartidor se le dice que vuelva a conectarse, al cliente que puede
 * volver a pedir. Decirle a un cliente que "ya puede trabajar" es raro.
 */
export async function restaurarSuspensionesVencidas(): Promise<number> {
  const restaurados = await query<{ id: string; role: string; first_name: string }>(
    `UPDATE users
        SET account_status = 'ACTIVE',
            suspended_until = NULL,
            suspended_reason = NULL,
            suspended_at = NULL,
            suspended_by = NULL
      WHERE account_status = 'SUSPENDED'
        AND suspended_until IS NOT NULL
        AND suspended_until <= now()
      RETURNING id, role, first_name`,
  )
  if (restaurados.length === 0) return 0

  for (const usuario of restaurados) {
    notifyUser(
      usuario.id,
      'Tu cuenta está activa otra vez',
      usuario.role === 'DRIVER'
        ? 'Cumpliste el plazo. Inicia sesión y ponte en línea cuando quieras.'
        : 'Cumpliste el plazo. Ya puedes volver a pedir mandados.',
      { type: 'account_restored' },
    ).catch(() => {})
  }

  // Al admin también: una cuenta que vuelve sola es información que necesita
  // para no sorprenderse de ver operando a alguien que él sancionó.
  notifyAdmins(
    'Suspensiones cumplidas',
    restaurados.length === 1
      ? `${restaurados[0].first_name} cumplió su suspensión y volvió a estar activo.`
      : `${restaurados.length} cuentas cumplieron su suspensión y volvieron a estar activas.`,
    { type: 'admin_suspensions_expired', count: restaurados.length },
  ).catch(() => {})

  console.log(`[Sanctions] ${restaurados.length} suspensión(es) cumplida(s)`)
  return restaurados.length
}

/**
 * Cuándo se mandó el último aviso de bandeja atrasada.
 *
 * En memoria del proceso, como los rate limits: si el servidor se reinicia se
 * manda un aviso de más, que es infinitamente preferible a que el barrido
 * despierte al admin cada minuto hasta que revise. Con varias instancias cada
 * una avisaría por su cuenta — el mismo apunte que `middleware/rateLimit.ts`.
 */
let ultimoAvisoDocumentos = 0

/**
 * Avisa al admin de los documentos que llevan demasiado esperando.
 *
 * `PENDING_REVIEW` es la otra espera sin fin que quedó del ciclo 39: mientras
 * un papel no se mire, la persona no puede trabajar, y no había nada que le
 * recordara a nadie que hay papeles que mirar. Un panel al que hay que
 * acordarse de entrar no vigila nada.
 *
 * El aviso se repite como mucho cada seis horas. Un recordatorio que llega cada
 * minuto se silencia el primer día, y a partir de ahí deja de avisar de nada.
 */
export async function avisarDocumentosAtrasados(): Promise<number> {
  const filas = await query<{ n: string; mas_viejo_horas: string }>(
    `SELECT count(*)::text AS n,
            round(extract(epoch FROM (now() - min(created_at))) / 3600)::text AS mas_viejo_horas
       FROM driver_documents
      WHERE status = 'PENDING'
        AND created_at < now() - ($1 || ' hours')::interval`,
    [String(DOCUMENT_REVIEW_SLA_HOURS)],
  )

  const pendientes = Number(filas[0]?.n ?? 0)
  if (pendientes === 0) return 0

  if (Date.now() - ultimoAvisoDocumentos < DOCUMENT_SLA_ALERT_COOLDOWN_MS) return 0
  ultimoAvisoDocumentos = Date.now()

  const horas = Number(filas[0]?.mas_viejo_horas ?? 0)
  await notifyAdmins(
    'Documentos sin revisar',
    pendientes === 1
      ? `Un documento lleva ${horas} h esperando revisión. El repartidor no puede trabajar hasta que lo mires.`
      : `${pendientes} documentos esperan revisión; el más viejo lleva ${horas} h.`,
    { type: 'admin_documents_pending', count: pendientes },
  ).catch(() => {})

  console.log(`[Sanctions] aviso de ${pendientes} documento(s) atrasado(s)`)
  return pendientes
}

/**
 * Avisa al admin de quien está abandonando mandados en cadena.
 *
 * El cooldown ya lo frena solo, así que esto no sirve para actuar rápido: sirve
 * para que alguien MIRE. Un repartidor que llega al escalón más alto en un día
 * no es alguien con mala suerte, y esa es una conversación que tiene que tener
 * una persona, no un temporizador.
 *
 * El umbral es el peso que cae en el último escalón. Se calcula del array para
 * que subir o bajar los escalones no deje este aviso descolgado.
 */
export async function avisarAbandonosEnCadena(): Promise<number> {
  const umbral = DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES.length

  const filas = await query<{ driver_id: string; peso: number; nombre: string }>(
    `SELECT ab.driver_id, ab.peso, u.first_name || ' ' || u.last_name AS nombre
       FROM v_abandonos_por_repartidor ab
       JOIN users u ON u.id = ab.driver_id
      WHERE ab.peso >= $1
        -- Una vez por repartidor y por día: el aviso es para que alguien lo
        -- mire, y repetirlo cada minuto no hace que lo miren antes.
        AND NOT EXISTS (
          SELECT 1 FROM sanction_log s
           WHERE s.user_id = ab.driver_id
             AND s.kind = 'ABANDON_ALERT'
             AND s.created_at > now() - INTERVAL '24 hours'
        )`,
    [umbral],
  )
  if (filas.length === 0) return 0

  for (const fila of filas) {
    await notifyAdmins(
      'Abandonos en cadena',
      `${fila.nombre} lleva un peso de ${fila.peso} en abandonos en 24 h. Está frenado, pero conviene revisarlo.`,
      { type: 'admin_driver_abandons', driverId: fila.driver_id },
    ).catch(() => {})

    await query(
      `INSERT INTO sanction_log (user_id, kind, wait_minutes, strikes, detail)
       VALUES ($1, 'ABANDON_ALERT', 0, $2, 'Aviso al equipo por abandonos en cadena')`,
      [fila.driver_id, fila.peso],
    ).catch((err) => console.error('[Sanctions] no se pudo registrar el aviso:', err))
  }

  console.log(`[Sanctions] ${filas.length} repartidor(es) reportado(s) al equipo`)
  return filas.length
}

export async function sweepSanctions(): Promise<void> {
  await restaurarSuspensionesVencidas()
  await avisarDocumentosAtrasados()
  await avisarAbandonosEnCadena()
}

export function startSanctionSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepSanctions().catch((err) => console.error('[Sanctions] sweep error:', err))
  }, SANCTION_SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
