// ============================================================
// MANDADITOS SAC - Cuánto vive un mandado (ciclo 38)
// ============================================================
// Antes de esto, nada expiraba: había pedidos de 18 días circulando en la
// lista de disponibles como si fueran de esa mañana, y un repartidor que
// aceptaba y no se movía bloqueaba el mandado y su propia cuenta para siempre.
//
// Los plazos son de Paita: un pueblo que se cruza en moto en pocos minutos. En
// una ciudad grande habría que subirlos todos.

/**
 * Cuánto espera un mandado a que alguien oferte, desde que se hace visible.
 *
 * Con `BID_TTL_SECONDS = 120` caben cinco rondas completas de oferta. Si en
 * cinco rondas nadie ofertó, no es que haya que esperar más: es que no hay
 * nadie. Y quince minutos mirando una pantalla que gira son demasiados.
 */
export const ORDER_PENDING_TTL_MINUTES = Number(process.env.ORDER_PENDING_TTL_MINUTES ?? 10)

/**
 * Plan 93: cuánto espera un mandado URGENTE (traspaso que nadie tomó) antes de
 * cancelarse, contado desde que quedó urgente.
 *
 * Los 10 minutos de arriba sirven para un mandado nuevo, pero no para un
 * traspaso: ahí el admin tiene que llamar a un repartidor, coordinar y recién
 * asignarlo, y a veces hay un encargo en la calle. Con 10 minutos el sistema lo
 * cancelaba mientras el equipo todavía estaba al teléfono.
 */
export const ORDER_URGENT_TTL_MINUTES = Number(process.env.ORDER_URGENT_TTL_MINUTES ?? 30)

/**
 * Cuánto aguanta un mandado asignado sin que el repartidor llegue al recojo,
 * estando él conectado.
 *
 * Paita se cruza en menos de doce minutos. Si el driver llega al radio del
 * recojo, recibe dos minutos extra para confirmar la llegada en pantalla.
 */
export const ASSIGNED_STALE_MINUTES = Number(process.env.ASSIGNED_STALE_MINUTES ?? 12)

/**
 * 2026-11-12. Pasado el plazo, solo se quita el mandado a quien lleva este rato
 * SIN acercarse al recojo. El que avanza llega tarde, no abandona: se le dice
 * que va con demora y se le deja llegar.
 */
export const ASSIGNED_NO_PROGRESS_MINUTES = Number(process.env.ASSIGNED_NO_PROGRESS_MINUTES ?? 4)
/** Acercarse menos que esto no cuenta como avanzar (el GPS tiembla, dar vueltas no es ir). */
export const ASSIGNED_PROGRESS_METERS = Number(process.env.ASSIGNED_PROGRESS_METERS ?? 100)
/** Sin acercarse este rato (y ya cerca del plazo), se le avisa. */
export const ASSIGNED_NO_PROGRESS_WARN_MINUTES = Number(process.env.ASSIGNED_NO_PROGRESS_WARN_MINUTES ?? 2)

/**
 * 2026-11-12. El plazo de llegada sale de la distancia al recojo al asignarse:
 * metros en línea recta × ROAD_FACTOR a esta velocidad, más un colchón (el
 * casco, la moto, un semáforo), entre un mínimo y un máximo. Sin GPS al
 * asignarse queda ASSIGNED_STALE_MINUTES, el plazo fijo de antes.
 */
export const ASSIGNED_ETA_SPEED_KMH = Number(process.env.ASSIGNED_ETA_SPEED_KMH ?? 20)
export const ASSIGNED_ETA_BUFFER_MINUTES = Number(process.env.ASSIGNED_ETA_BUFFER_MINUTES ?? 3)
export const ASSIGNED_ETA_MIN_MINUTES = Number(process.env.ASSIGNED_ETA_MIN_MINUTES ?? 5)
export const ASSIGNED_ETA_MAX_MINUTES = Number(process.env.ASSIGNED_ETA_MAX_MINUTES ?? 30)

/**
 * Ya en el radio del recojo, quieto es esperar en la puerta, no estar parado:
 * tiene este rato desde que llegó para deslizar "Llegué".
 */
export const ASSIGNED_PICKUP_CONFIRM_GRACE_MINUTES = 5
/** Debe coincidir con el radio de llegada que muestra la app. */
export const ASSIGNED_PICKUP_RADIUS_METERS = 150


/** Sin reportar posición este rato, se le avisa que se le va a quitar. */
export const ASSIGNED_OFFLINE_WARN_MINUTES = Number(process.env.ASSIGNED_OFFLINE_WARN_MINUTES ?? 2)

/**
 * 2026-12-05. Cuenta regresiva desde el aviso de "no recibimos tu ubicación":
 * el repartidor tiene este rato para volver a reportar antes de perder el
 * mandado. Antes el corte era a los 5 min del último GPS en total —3 después del
 * aviso— y, con el plazo de llegada vencido, en el mismo momento del aviso.
 * Ahora no lo acorta el plazo de llegada: perder señal no es abandonar.
 */
export const ASSIGNED_OFFLINE_COUNTDOWN_MINUTES = Number(process.env.ASSIGNED_OFFLINE_COUNTDOWN_MINUTES ?? 5)

/**
 * Minutos sin GPS hasta quitar el mandado: el aviso más la cuenta regresiva
 * (2 + 5 = 7). No se lee del entorno para que no se desacople de los dos.
 */
export const ASSIGNED_OFFLINE_GRACE_MINUTES = ASSIGNED_OFFLINE_WARN_MINUTES + ASSIGNED_OFFLINE_COUNTDOWN_MINUTES

/**
 * 2026-12-05. Ya avisado, se le recuerda cuando le quedan estos minutos (push y
 * socket), de mayor a menor. Una sola vez cada uno por racha.
 */
export const ASSIGNED_STALE_REMINDER_MINUTES = [3, 1] as const

/**
 * Cuántas veces puede volver un mandado a la bolsa antes de darlo por perdido.
 *
 * A la cuarta el problema ya no es el repartidor: es el mandado —una dirección
 * que no existe, una tarifa que no compensa— y rebotarlo por toda la flota
 * solo gasta la paciencia de todos.
 */
export const MAX_ORDER_RELEASES = Number(process.env.MAX_ORDER_RELEASES ?? 3)

/**
 * Cuánto se queda un repartidor con un encargo ajeno esperando el relevo.
 *
 * Una hora alcanza para que alguien de la flota lo tome, y es poco para que un
 * paquete que no es suyo se convierta en su problema. Al vencer, el mandado se
 * cancela y él queda libre; la devolución se coordina por el chat.
 */
export const HANDOFF_TTL_MINUTES = Number(process.env.HANDOFF_TTL_MINUTES ?? 60)

// ── Frenos de abuso ──
//
// Abrir la cancelación sin límites regala un vector: crear mandados y
// cancelarlos en cadena hace sonar el teléfono de toda la flota y puede dejar
// a un repartidor concreto bloqueado por `driver_busy`. Nada de esto existía.

/**
 * Mandados vivos a la vez por cliente (sin contar Courier, que no ocupa hueco).
 *
 * Cinco (decisión del 2026-11-12). Empezó en uno para matar el spam en paralelo,
 * pero un cliente que manda a recoger un documento, unas llaves y una compra en
 * la misma tarde no está abusando: está usando el servicio. El abuso lo siguen
 * frenando el tope de creación por hora (`ORDER_CREATE_PER_HOUR`) y el freno por
 * cancelaciones en ráfaga; este número solo pone un techo razonable.
 */
export const MAX_ACTIVE_ORDERS_PER_CLIENT = Number(
  process.env.MAX_ACTIVE_ORDERS_PER_CLIENT ?? 5,
)

/**
 * Cuánto tarda un mandado nuevo en hacerse visible para la flota.
 *
 * Si el cliente cancela dentro de esta ventana, nadie se enteró jamás: ni una
 * push, ni una oferta, ni un desplazamiento. El spam rápido —el barato de
 * ejecutar— deja de tener efecto, y de paso el cliente honesto que puso mal la
 * dirección puede corregirla sin despertar a nadie. Por eso cancelar aquí
 * NUNCA cuenta para el freno de cancelaciones (`announced_at` sigue en NULL).
 *
 * Una gracia de 10 s permite cancelar un error inmediato. La publicación se
 * revisa cada 5 s: normalmente llega a la flota entre los 10 y los 15 s.
 */
export const PUBLISH_DELAY_SECONDS = Number(process.env.PUBLISH_DELAY_SECONDS ?? 10)

// ── Freno por cancelaciones (2026-11-04) ──
//
// Contra el bot que crea y cancela para hacer sonar a la flota, sin castigar al
// cliente que cambia de idea. Reemplaza a la escalera de 24 h (2.ª cancelación
// del día → 10 min, 3.ª → 1 h, 4.ª → 24 h), que castigaba a una persona por
// equivocarse dos veces.
//
// Solo cuentan las cancelaciones de MANDADOS que llegaron a la flota
// (`announced_at` puesto): las de la ventana de gracia no le costaron nada a
// nadie, y cancelar comida de Courier sin pagar no tiene que ver con mandados.
// Las dos contaban antes por error.

/** Ráfaga: tantas cancelaciones dentro de la ventana… */
export const CANCEL_BURST_COUNT = Number(process.env.CANCEL_BURST_COUNT ?? 3)
/** …de estos minutos… */
export const CANCEL_BURST_WINDOW_MINUTES = Number(process.env.CANCEL_BURST_WINDOW_MINUTES ?? 10)
/** …bloquean crear mandados estos minutos, contados desde la última. */
export const CANCEL_BURST_COOLDOWN_MINUTES = Number(process.env.CANCEL_BURST_COOLDOWN_MINUTES ?? 15)

/**
 * Techo diario, para el abuso lento que se espacia para esquivar la ráfaga:
 * con 10 creaciones por hora, sin esto podría hacer sonar a la flota 10 veces
 * por hora todo el día. Una persona no cancela 10 mandados publicados en un
 * día. `0` lo apaga.
 */
export const CANCEL_DAILY_MAX = Number(process.env.CANCEL_DAILY_MAX ?? 10)
export const CANCEL_DAILY_COOLDOWN_MINUTES = Number(process.env.CANCEL_DAILY_COOLDOWN_MINUTES ?? 60)

// ── Promoción con plazo de pago (plan 92) ──

/** Minutos que se reservan las promos con cupo de un pedido de Courier sin pagar. */
export const PROMO_PAY_MINUTES = Number(process.env.PROMO_PAY_MINUTES ?? 10)
/**
 * Gracia si empezó a pagar antes del plazo: escribir la tarjeta y la
 * verificación del banco toman 1-3 min, y el QR exige subir la captura. Se da
 * una sola vez, desde el primer intento.
 */
export const PROMO_PAY_GRACE_MINUTES = Number(process.env.PROMO_PAY_GRACE_MINUTES ?? 5)

/**
 * Con qué motivo una cancelación del cliente cuenta para el freno. Además del
 * motivo, `clientLimits` exige que fuera un mandado (no comida de Courier) y
 * que ya hubiera llegado a la flota (`announced_at`).
 */
export const CANCEL_REASONS_QUE_CUENTAN = ['CLIENTE_DESISTIO', 'CLIENTE_DESISTIO_CON_ENCARGO'] as const

/** Descripción del percance que escribe el repartidor. */
export const DRIVER_CANCEL_NOTES_MIN = 10
export const DRIVER_CANCEL_NOTES_MAX = 500

/**
 * Motivos por los que un mandado deja de existir o cambia de manos.
 *
 * Es la misma lista que la semilla de `dim_motivos_cancelacion` en el DW: si
 * acá se agrega uno, allá también, o el hecho se quedará sin motivo.
 */
export const CANCEL_REASONS = [
  'SIN_OFERTAS',
  'SIN_ELECCION',
  'DRIVER_INACTIVO',
  'DRIVER_PERCANCE',
  'CLIENTE_DESISTIO',
  'CLIENTE_DESISTIO_CON_ENCARGO',
  'RELEVO_FALLIDO',
  'ADMIN',
  // Ciclo 44 (Courier): el local no pudo con el pedido y lo reportó desde el
  // panel. Único camino a CANCELLED de un pedido MERCHANT junto con ADMIN.
  'INCIDENTE_LOCAL',
  // Ciclo 81 (Courier): el pedido nunca se pagó y venció. No es demanda perdida
  // por falta de flota: el cliente no completó el pago.
  'SIN_PAGO',
  // Ciclo 81, cobro con QR manual: el comercio revisó y el pago no estaba, o no
  // confirmó en 20 minutos.
  'PAGO_NO_RECIBIDO',
  'PAGO_SIN_CONFIRMAR',
] as const

export type CancelReason = (typeof CANCEL_REASONS)[number]

/** Lo que el repartidor puede elegir al soltar un mandado. */
export const DRIVER_RELEASE_REASONS = [
  'AVERIA',
  'ACCIDENTE',
  'SALUD',
  'CLIENTE_NO_RESPONDE',
  'OTRO',
] as const

export type DriverReleaseReason = (typeof DRIVER_RELEASE_REASONS)[number]

/**
 * Horas después de las cuales un pedido MERCHANT en DELIVERED se confirma solo.
 *
 * El cliente tiene tiempo de inspeccionar el pedido. Si no dice nada en dos
 * horas, se da por recibido —misma lógica que los marketplaces que cierran
 * disputas tras un plazo.
 */
export const MERCHANT_AUTO_CONFIRM_HOURS = Number(process.env.MERCHANT_AUTO_CONFIRM_HOURS ?? 2)

/**
 * 2026-11-12. El código de entrega validado ES la confirmación del cliente: lo
 * dictó en persona, con el encargo delante. Si después el repartidor no desliza
 * "Terminar mandado", el mandado se cierra solo a estos minutos de validado.
 */
export const DELIVERY_AUTO_CLOSE_MINUTES = Number(process.env.DELIVERY_AUTO_CLOSE_MINUTES ?? 5)

/**
 * Cuántos minutos faltan para poder crear otro mandado, dadas las
 * cancelaciones que cuentan (segundos transcurridos desde cada una, de la más
 * reciente a la más vieja). Pura, para poder probarla sin base.
 *
 * Ráfaga: si en algún tramo de `ventana` minutos hubo `count` cancelaciones, se
 * espera `castigo` minutos desde la ÚLTIMA de ese tramo. Desde la última y no
 * desde la primera: si no, bastaría esperar a que el tramo se vaciara mientras
 * se sigue cancelando.
 */
export function esperaPorCancelaciones(
  hace: number[],
  reglas: {
    count: number
    ventanaMin: number
    castigoMin: number
    maxDiario: number
    castigoDiarioMin: number
  } = {
    count: CANCEL_BURST_COUNT,
    ventanaMin: CANCEL_BURST_WINDOW_MINUTES,
    castigoMin: CANCEL_BURST_COOLDOWN_MINUTES,
    maxDiario: CANCEL_DAILY_MAX,
    castigoDiarioMin: CANCEL_DAILY_COOLDOWN_MINUTES,
  },
): number {
  const ordenadas = [...hace].sort((a, b) => a - b) // la más reciente primero
  let faltaSeg = 0

  if (reglas.count > 0) {
    for (let i = 0; i + reglas.count - 1 < ordenadas.length; i++) {
      const ultima = ordenadas[i]
      const primera = ordenadas[i + reglas.count - 1]
      if (primera - ultima > reglas.ventanaMin * 60) continue
      faltaSeg = Math.max(faltaSeg, reglas.castigoMin * 60 - ultima)
      break // la ráfaga más reciente es la que castiga más tarde
    }
  }

  if (reglas.maxDiario > 0) {
    const delDia = ordenadas.filter((s) => s <= 24 * 3600)
    if (delDia.length >= reglas.maxDiario) {
      faltaSeg = Math.max(faltaSeg, reglas.castigoDiarioMin * 60 - delDia[0])
    }
  }

  return faltaSeg > 0 ? Math.ceil(faltaSeg / 60) : 0
}
