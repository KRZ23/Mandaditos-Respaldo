import { query, queryOne } from '../db'
import {
  ABANDON_PESOS,
  ABANDON_REASONS_QUE_CUENTAN,
  DRIVER_ABANDON_COOLDOWN_ENABLED,
  DRIVER_ABANDON_WINDOW_HOURS,
  cooldownAbandonoMinutos,
} from '../config/sanctions'

// ============================================================
// MANDADITOS SAC - Frenos al repartidor que abandona (ciclo 43)
// ============================================================
// El espejo de `clientLimits.ts`. Aquel frena al cliente que crea y cancela en
// cadena; este frena al repartidor que acepta y suelta en cadena, que hasta
// ahora no tenía ningún coste: lo único que lo tocaba era `bidLimiter`, con 30
// ofertas por minuto, que está para que no reviente el servidor y no para
// frenar a una persona.
//
// Lo que hace daño no es ofertar mucho: es aceptar y caerse. Cada vez que pasa,
// el cliente vuelve a la cola desde cero y el mandado suma un `released_count`
// de los tres que tiene antes de morir. Tres abandonos y el mandado de otro se
// cancela solo.

export type MotivoBloqueoDriver = 'abandon_cooldown'

export interface ResultadoLimiteDriver {
  ok: boolean
  motivo?: MotivoBloqueoDriver
  /** Minutos que faltan para poder volver a ofertar. */
  esperaMinutos?: number
  /** Peso acumulado que produjo el escalón; se guarda para poder auditarlo. */
  peso?: number
}

/**
 * ¿Puede este repartidor ofertar ahora?
 *
 * Una sola consulta a `order_audit`, que es donde `releaseDelivery` deja
 * constancia de cada caída. No se mira `deliveries` aunque tenga los mismos
 * datos: cancelar un mandado lo borra (ciclo 18) y se lleva su entrega por
 * cascada, así que un abandono cuyo mandado murió después desaparecería del
 * conteo — justo el caso que más interesa contar.
 *
 * `created_at` es `timestamp` SIN zona y hay que decirle a Postgres que lo
 * guardado es UTC. Sin el `AT TIME ZONE`, el cast implícito usa la zona de la
 * sesión y en Perú (UTC-5) la ventana se corre cinco horas. Es el mismo fallo
 * que ya costó arreglar en el cooldown del cliente.
 */
export async function puedeOfertar(driverId: string): Promise<ResultadoLimiteDriver> {
  // Apagado por `DRIVER_ABANDON_COOLDOWN_ENABLED` (ver `config/sanctions.ts`):
  // no se consulta ni se registra nada, el repartidor oferta como cualquiera.
  if (!DRIVER_ABANDON_COOLDOWN_ENABLED) return { ok: true }

  const fila = await queryOne<{ peso: string; desde_ultimo_seg: string | null }>(
    // Los pesos van con `::int` explícito. Sin el cast, Postgres recibe el
    // parámetro sin tipo inferido —el CASE no se lo da— y `sum()` se encuentra
    // con `text`: "function sum(text) does not exist", en tiempo de ejecución y
    // solo en el camino que se supone que frena a alguien.
    `SELECT COALESCE(sum(CASE WHEN reason_code = 'DRIVER_INACTIVO' THEN $4::int ELSE $5::int END), 0)::text AS peso,
            EXTRACT(EPOCH FROM (now() - max(created_at AT TIME ZONE 'UTC')))::text AS desde_ultimo_seg
       FROM order_audit
      WHERE action = 'DELIVERY_RELEASED'
        AND driver_id = $1
        AND reason_code = ANY($2)
        AND (created_at AT TIME ZONE 'UTC') > now() - ($3 || ' hours')::interval`,
    [
      driverId,
      ABANDON_REASONS_QUE_CUENTAN,
      String(DRIVER_ABANDON_WINDOW_HOURS),
      ABANDON_PESOS.DRIVER_INACTIVO,
      ABANDON_PESOS.DRIVER_PERCANCE,
    ],
  )

  const peso = Number(fila?.peso ?? 0)
  const castigo = cooldownAbandonoMinutos(peso)
  if (castigo === 0 || fila?.desde_ultimo_seg == null) return { ok: true }

  // El castigo corre desde el ÚLTIMO abandono y no desde el primero. Al revés,
  // bastaría con seguir abandonando mientras la ventana de 24 h se vacía sola
  // por delante: el castigo nunca llegaría a empezar.
  const transcurridos = Number(fila.desde_ultimo_seg)
  const faltan = Math.ceil((castigo * 60 - transcurridos) / 60)
  if (faltan <= 0) return { ok: true }

  return { ok: false, motivo: 'abandon_cooldown', esperaMinutos: faltan, peso }
}

/**
 * El texto que ve el repartidor.
 *
 * Dice el motivo real —abandonaste mandados— porque un "no puedes ofertar" a
 * secas parece un fallo de la app y termina en una llamada al soporte. Y dice
 * cuánto falta, que es lo único accionable.
 */
export function mensajeDeBloqueoDriver(resultado: ResultadoLimiteDriver): string {
  const minutos = resultado.esperaMinutos ?? 0
  if (minutos >= 60) {
    const horas = Math.ceil(minutos / 60)
    return `Dejaste mandados a medias hoy. Podrás ofertar otra vez en ${horas} ${horas === 1 ? 'hora' : 'horas'}.`
  }
  return `Dejaste mandados a medias hoy. Podrás ofertar otra vez en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`
}

/**
 * Deja constancia de que un freno automático rechazó a alguien.
 *
 * Se escribe cuando el freno REBOTA, no cuando se calcula: lo que hay que poder
 * reconstruir después es el efecto —esta persona no pudo trabajar a esta hora—,
 * no la aritmética. Recalcularlo más tarde daría otro número, porque la ventana
 * de 24 h se mueve sola.
 *
 * Nunca lanza: es un registro, y perderlo no puede tumbar la petición que lo
 * generó.
 */
export async function registrarSancion(datos: {
  userId: string
  kind: string
  waitMinutes: number
  strikes?: number
  detail?: string
}): Promise<void> {
  try {
    await query(
      `INSERT INTO sanction_log (user_id, kind, wait_minutes, strikes, detail)
       VALUES ($1, $2, $3, $4, $5)`,
      [datos.userId, datos.kind, datos.waitMinutes, datos.strikes ?? null, datos.detail ?? null],
    )
  } catch (err) {
    console.error('[Sanctions] no se pudo registrar:', err)
  }
}
