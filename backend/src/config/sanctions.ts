// ============================================================
// MANDADITOS SAC - Sanciones: cuánto y por cuánto tiempo (ciclo 43)
// ============================================================
// El ciclo 38 le puso freno al cliente que crea y cancela mandados en cadena, y
// se olvidó del otro lado: el repartidor que acepta y suelta no pagaba nada.
// `abandonos` se contaba y se pintaba en el panel, pero no disparaba nada
// nunca. La asimetría no tenía justificación — las dos conductas dejan a
// alguien esperando.
//
// Y el ciclo 39 dejó una sola pena posible, la expulsión indefinida, que por
// ser la única terminaba no usándose: nadie echa a nadie de por vida por una
// falta leve, así que la falta leve se quedaba sin sanción.
//
// Todo lo de acá es tiempo ACOTADO salvo donde se diga lo contrario, y donde se
// dice lo contrario tiene que ser una elección explícita de una persona.

// ── Abandono de mandados por el repartidor ──

/**
 * Minutos sin poder ofertar, según cuánto peso de abandono arrastre.
 *
 * Nació como gemelo de la escalera de cancelaciones del cliente (que desde
 * 2026-11-04 es un freno por ráfaga, `esperaPorCancelaciones`), con los mismos
 * dos principios y números más altos:
 *
 *   · **La primera es gratis.** Un percance al día es la vida real: se pincha
 *     una llanta, se cae la moto, aparece una urgencia. Castigar desde la
 *     primera trata igual al que tuvo mala suerte que al que abusa, y el
 *     primero es muchísimo más común.
 *   · **El techo coincide con la ventana.** Cuatro horas es duro con siete
 *     repartidores, pero se recupera dentro del mismo día y no se acumula.
 *
 * Más altos que los del cliente porque el daño es mayor: cancelar un mandado
 * antes de que salga no le cuesta nada a nadie, mientras que abandonarlo a
 * medias deja a un cliente esperando con su encargo en la moto de otro.
 */
export const DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES = [0, 15, 60, 240]

/**
 * ¿Se aplica el cooldown por abandonos? (`DRIVER_ABANDON_COOLDOWN_ENABLED`)
 *
 * Apagado por defecto: con una flota de unos pocos repartidores, quitarle a uno
 * la posibilidad de ofertar durante horas es perder un tercio de la capacidad, y
 * a esa escala se controla hablando con ellos y mirando los tiempos en el panel.
 * Se enciende (`true`) cuando la flota sea lo bastante grande como para que el
 * abuso de uno no se note, pero el de varios sí.
 *
 * Apagado NO cambia nada más: los abandonos se siguen registrando en
 * `order_audit` con su peso y el panel los sigue mostrando, y el barrido sigue
 * liberando los mandados muertos. Lo único que deja de hacerse es negarle la
 * oferta a quien arrastra peso.
 */
export const DRIVER_ABANDON_COOLDOWN_ENABLED = process.env.DRIVER_ABANDON_COOLDOWN_ENABLED === 'true'

/** Ventana en la que se cuentan los abandonos para el escalón. */
export const DRIVER_ABANDON_WINDOW_HOURS = 24

/**
 * Qué pesa cada forma de caerse de un mandado.
 *
 * `DRIVER_PERCANCE` es el que soltó él: eligió motivo, escribió qué pasó, el
 * cliente se enteró en el acto y el mandado volvió a la bolsa al momento.
 *
 * `DRIVER_INACTIVO` es el que le quitó el barrido porque dejó de reportar
 * posición o no llegó nunca. Nadie avisó a nadie: el mandado estuvo muerto
 * hasta doce minutos con el cliente mirando una pantalla que no cambiaba.
 *
 * **Por eso el segundo pesa el doble.** Si pesaran igual, avisar del percance
 * sería la opción tonta — saldría más barato desaparecer, que es exactamente la
 * conducta que no queremos.
 *
 * `ADMIN` no está en la lista: si el equipo le quitó el mandado, la decisión
 * fue de una persona y su sanción va por su cuenta. Cobrárselo también acá
 * sería castigarlo dos veces por lo mismo.
 */
export const ABANDON_PESOS: Record<string, number> = {
  DRIVER_PERCANCE: 1,
  DRIVER_INACTIVO: 2,
}

/** Los motivos que cuentan, derivados de los pesos para no repetirlos. */
export const ABANDON_REASONS_QUE_CUENTAN = Object.keys(ABANDON_PESOS)

/**
 * Cuántos minutos no puede ofertar, según el peso acumulado.
 *
 * `peso` es lo que YA arrastra, así que el primer abandono cae en el índice 0
 * —el escalón de cero minutos— y el segundo en el 1. Es el mismo `- 1` que hubo
 * que arreglar en la vieja escalera del cliente, donde sin él la primera
 * cancelación ya castigaba.
 *
 * Un solo `DRIVER_INACTIVO` pesa 2 y por tanto cae directo en el escalón de 15
 * minutos: desaparecer una vez ya cuesta, aunque sea la primera.
 */
export function cooldownAbandonoMinutos(peso: number): number {
  if (peso <= 0) return 0
  const idx = Math.min(peso - 1, DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES.length - 1)
  return DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES[idx]
}

// ── Falta de Courier ──

/**
 * Falta de Courier que alimenta el mismo contador de abandonos.
 *
 * Cuando un reembolso tiene fault = 'DRIVER', el repartidor arruina el pedido
 * pero la plataforma paga (él no tiene dinero dentro del sistema). La
 * consecuencia NO es un descuento sino una sanción, y esta es la vía por la
 * que la culpa se convierte en peso en el escalón.
 */
export const COURIER_DRIVER_FAULT_PESO = 2  // Same as DRIVER_INACTIVO

// ── Suspensión de cuentas por el admin ──

/**
 * Las penas que el admin puede poner, en horas.
 *
 * `null` es indefinida: no vence sola y solo la levanta otro admin. Está al
 * final y con nombre explícito para que elegirla sea un acto deliberado y no
 * el camino por defecto.
 *
 * Los tramos no son arbitrarios:
 *
 *   · **24 h** — falta leve. Mal trato en el chat, una foto fuera de lugar.
 *     Suficiente para que se note, corto para que no le cueste la semana.
 *   · **7 días** — reincidencia, o un incidente con el encargo sin pérdida.
 *     Deja de ser un aviso y pasa a ser un coste real, pero vuelve.
 *   · **Indefinida** — robo, agresión, documentos falsos. Lo que no queremos
 *     que vuelva.
 */
export const SUSPENSION_PRESETS = {
  LEVE: 24,
  GRAVE: 24 * 7,
  INDEFINIDA: null,
} as const

export type SuspensionPreset = keyof typeof SUSPENSION_PRESETS

/** Lo que ve el admin al elegir. El texto vive acá para que no se desincronice. */
export const SUSPENSION_LABELS: Record<SuspensionPreset, string> = {
  LEVE: '24 horas',
  GRAVE: '7 días',
  INDEFINIDA: 'Indefinida',
}

/**
 * Cuándo se levanta la suspensión, o `null` si no se levanta sola.
 *
 * El cálculo va en el servidor y no en la app a propósito: una fecha que manda
 * el cliente es una fecha que el cliente elige.
 */
export function vencimientoSuspension(preset: SuspensionPreset): Date | null {
  const horas = SUSPENSION_PRESETS[preset]
  if (horas === null) return null
  return new Date(Date.now() + horas * 60 * 60 * 1000)
}

// ── Revisión de documentos ──

/**
 * A partir de cuántas horas en la bandeja un documento se considera atrasado.
 *
 * `PENDING_REVIEW` es la otra espera indefinida que dejó el ciclo 39: el
 * repartidor nuevo no puede trabajar hasta que alguien mire sus papeles, y no
 * había nada que le recordara a nadie que hay papeles que mirar. Si el panel no
 * se abre en un fin de semana, la persona queda bloqueada sin explicación y sin
 * que el bloqueo sea decisión de nadie.
 *
 * Hoy no molesta porque `DRIVER_REQUIRES_REVIEW` está apagada. El día que se
 * encienda en producción, sí.
 */
export const DOCUMENT_REVIEW_SLA_HOURS = Number(process.env.DOCUMENT_REVIEW_SLA_HOURS ?? 24)

/**
 * Cada cuánto se revisan las sanciones vencidas y la bandeja de documentos.
 *
 * Un minuto: es mantenimiento y ninguna de las dos cosas es urgente al segundo.
 * Que alguien recupere su cuenta hasta 60 s tarde no le cambia el día; barrerlo
 * cada 15 s como el ciclo de vida del mandado sería gastar consultas por nada.
 */
export const SANCTION_SWEEP_INTERVAL_MS = 60_000

/** Cada cuánto, como mucho, se repite el aviso de bandeja atrasada. */
export const DOCUMENT_SLA_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000
