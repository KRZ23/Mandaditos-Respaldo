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
 * Cuánto aguanta un mandado asignado sin que el repartidor llegue al recojo,
 * estando él conectado.
 *
 * Paita se cruza en menos de doce minutos. Pasado ese rato sin marcar el
 * recojo, y con la app abierta reportando posición, no está yendo.
 */
export const ASSIGNED_STALE_MINUTES = Number(process.env.ASSIGNED_STALE_MINUTES ?? 12)

/**
 * Lo mismo, pero cuando el repartidor dejó de reportar posición.
 *
 * Coincide con `DRIVER_STALE_MINUTES` a propósito: si el sistema ya lo da por
 * desconectado, su mandado no puede seguir reservado a su nombre.
 */
export const ASSIGNED_OFFLINE_GRACE_MINUTES = Number(
  process.env.ASSIGNED_OFFLINE_GRACE_MINUTES ?? 5,
)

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
 * Mandados vivos a la vez por cliente.
 *
 * Uno solo. Mata el spam en paralelo de raíz y no molesta a nadie: en un
 * piloto de siete repartidores nadie necesita dos mandados simultáneos.
 */
export const MAX_ACTIVE_ORDERS_PER_CLIENT = Number(
  process.env.MAX_ACTIVE_ORDERS_PER_CLIENT ?? 1,
)

/**
 * Cuánto tarda un mandado nuevo en hacerse visible para la flota.
 *
 * Si el cliente cancela dentro de esta ventana, nadie se enteró jamás: ni una
 * push, ni una oferta, ni un desplazamiento. El spam rápido —el barato de
 * ejecutar— deja de tener efecto, y de paso el cliente honesto que puso mal la
 * dirección puede corregirla sin despertar a nadie.
 *
 * Con siete repartidores el tiempo hasta la primera oferta se mide en minutos:
 * media vuelta de reloj no cambia la experiencia de nadie.
 */
export const PUBLISH_DELAY_SECONDS = Number(process.env.PUBLISH_DELAY_SECONDS ?? 30)

/**
 * Espera antes de poder crear otro mandado, según cuántas cancelaciones caras
 * lleve el cliente en las últimas 24 horas.
 *
 * La primera es gratis a propósito: cancelar una vez al día es vida normal, no
 * abuso. Un sistema que castiga desde la primera trata igual al que se
 * equivocó que al que ataca, y el honesto es muchísimo más común.
 *
 * El índice es el número de cancelaciones previas; a partir del final del
 * array se repite el último valor.
 */
export const CANCEL_COOLDOWN_STEPS_MINUTES = [0, 10, 60, 1440]

/** Ventana en la que se cuentan las cancelaciones para el escalón. */
export const CANCEL_COOLDOWN_WINDOW_HOURS = 24

/**
 * Qué cancelación cuenta para el cooldown.
 *
 * Sin ofertas recibidas no la cuenta nadie: el mandado no llegó a molestar a
 * ningún repartidor, así que cancelarlo no le costó nada a nadie. La cara es
 * la que ya movió a alguien.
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
 * Cuántos minutos hay que esperar para crear otro mandado.
 *
 * `previas` son las cancelaciones caras que YA lleva en las últimas 24 h, así
 * que la primera cae en el índice 0 —el escalón de cero minutos— y la segunda
 * en el 1. Sin ese `- 1`, cancelar una sola vez al día ya castigaba diez
 * minutos, que es justo lo que la tabla dice no hacer.
 */
export function cooldownMinutos(previas: number): number {
  if (previas <= 0) return 0
  const idx = Math.min(previas - 1, CANCEL_COOLDOWN_STEPS_MINUTES.length - 1)
  return CANCEL_COOLDOWN_STEPS_MINUTES[idx]
}
