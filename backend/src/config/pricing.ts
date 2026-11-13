// ============================================================
// MANDADITOS SAC - Precio del mandado (ciclo 19)
// ============================================================
// Modelo de recojo: el cliente paga una sola cosa, la tarifa del repartidor.
// No hay presupuesto de producto ni dinero adelantado, así que
// `delivery_fee` es el precio total del servicio.
//
// Fuente única del rango y de la fórmula. Antes el rango vivía duplicado
// entre `errandDraftStore.ts` y un literal en `PUT /orders/:id/fee`, y la
// fórmula del pago estaba copiada en cuatro sitios (dos acá, dos en SQL).

/**
 * D1 — la comisión se acuerda y se cobra fuera de la app. La plataforma no
 * retiene nada hoy (el cobro es 100% externo: efectivo, Yape o Plin directo
 * al repartidor), así que registrar una comisión sería anotar una deuda que
 * nadie cobra. Queda parametrizada para el día que sí se cobre por dentro.
 */
export const PLATFORM_COMMISSION_RATE = Number(process.env.PLATFORM_COMMISSION_RATE ?? 0)

/**
 * D2 — mínimo S/3, sin tope. El techo de S/50 tenía sentido cuando la tarifa
 * era el extra sobre una compra; como precio del servicio solo impediría que
 * alguien pague más por un encargo urgente o pesado.
 */
export const MIN_FEE = Number(process.env.MIN_FEE ?? 3)
export const DEFAULT_FEE = Number(process.env.DEFAULT_FEE ?? 5)

/** El stepper del cliente se mueve de S/0.50 en S/0.50. */
export function roundFee(fee: number): number {
  return Math.round(fee * 2) / 2
}

export interface OrderPricing {
  totalAmount: number
  platformCommission: number
  driverEarnings: number
}

/**
 * Con `PLATFORM_COMMISSION_RATE = 0`: total = ganancia = tarifa, comisión 0.
 * La identidad `comisión + ganancia === total` se cumple para cualquier tasa
 * — la fórmula vieja no la cumplía (sumaba el presupuesto al total pero
 * dejaba la ganancia en la tarifa sola).
 */
export function priceOrder(deliveryFee: number): OrderPricing {
  const platformCommission = Math.round(deliveryFee * PLATFORM_COMMISSION_RATE * 100) / 100
  return {
    totalAmount: deliveryFee,
    platformCommission,
    driverEarnings: Math.round((deliveryFee - platformCommission) * 100) / 100,
  }
}

// ============================================================
// Precio sugerido por distancia y hora (ciclo 70)
// ============================================================
// Hasta acá `DEFAULT_FEE` era un número fijo: un mandado de 600 metros y uno
// de 6 kilómetros arrancaban los dos en S/ 5. Injusto en las dos direcciones —
// el corto le sale caro al cliente y el largo no le alcanza al repartidor, que
// además recorre el tramo de ida al recojo y no lo cobra.
//
// Lo que se calcula NO es un precio: es una banda de tres números que la app
// muestra y el usuario puede ignorar. El modelo sigue siendo el de ofertas.
//
// El razonamiento detrás de cada parámetro está en `plan/70-precio-por-distancia.md`.
// Resumen: combustible (gasohol de Piura ~S/ 20.30/galón, ~110 km/galón en
// ciudad) + mantenimiento + el tramo muerto hasta el recojo (×1.5) + su tiempo
// a 18 km/h con un objetivo por hora encima de la RMV, porque el repartidor
// pone la moto, el SOAT y el riesgo.

// ── El costo de un kilómetro, desarmado (2026-11-12) ──
// Antes FLOOR_PER_KM y FEE_PER_KM eran números fijos calculados a mano. Ahora
// salen de sus partes, así que si sube la gasolina basta con cambiar
// PRECIO_GALON en el entorno (Railway): la tarifa se reajusta sola, sin
// publicar la app. Con los valores por defecto da lo mismo que antes
// (piso ≈ S/ 1.00/km, sugerido ≈ S/ 1.25/km).

/** Gasohol 90 en Piura, S/ por galón. Fuente: Osinergmin (plan 70). */
export const PRECIO_GALON = Number(process.env.PRECIO_GALON ?? 20.3)
/** Rendimiento de una moto en ciudad y con carga. */
export const KM_POR_GALON = Number(process.env.KM_POR_GALON ?? 110)
/** Aceite, llantas, cadena: estimación de taller, S/ por km. */
export const MANTENIMIENTO_POR_KM = Number(process.env.MANTENIMIENTO_POR_KM ?? 0.15)
/** El repartidor recorre ~1.5 km por cada km cobrado: primero va al recojo. */
export const FACTOR_TRAMO_MUERTO = Number(process.env.FACTOR_TRAMO_MUERTO ?? 1.5)
/** Su tiempo: ~S/ 9 por hora a 18 km/h, libres de costos del vehículo. */
export const TIEMPO_POR_KM = Number(process.env.TIEMPO_POR_KM ?? 0.5)
/** El sugerido va este tanto encima del piso: que le convenga, no solo que le alcance. */
export const MARGEN_SUGERIDO = Number(process.env.MARGEN_SUGERIDO ?? 1.25)

/** Combustible por km, desde el precio del galón. */
export const COMBUSTIBLE_POR_KM = PRECIO_GALON / KM_POR_GALON

/** Costo real de un km cobrado: vehículo (con el tramo muerto) más su tiempo. */
export function costoPorKm(): number {
  return (COMBUSTIBLE_POR_KM + MANTENIMIENTO_POR_KM) * FACTOR_TRAMO_MUERTO + TIEMPO_POR_KM
}

/** Fijo por servicio: llegar, esperar, entregar, confirmar. */
export const FEE_BASE = Number(process.env.FEE_BASE ?? 1.0)

/** Debajo de esto el repartidor pone plata de su bolsillo. */
export const FLOOR_BASE = Number(process.env.FLOOR_BASE ?? 0.9)

/**
 * Por km. Sale de `costoPorKm()`; FLOOR_PER_KM / FEE_PER_KM en el entorno
 * siguen pudiendo fijarlo a mano (para no romper una configuración existente).
 */
export const FLOOR_PER_KM = Number(process.env.FLOOR_PER_KM ?? Math.round(costoPorKm() * 100) / 100)
export const FEE_PER_KM = Number(process.env.FEE_PER_KM ?? Math.round(FLOOR_PER_KM * MARGEN_SUGERIDO * 100) / 100)

/** Encima de `sugerido × esto`, la app avisa que está ofreciendo de más. */
export const HIGH_FACTOR = Number(process.env.HIGH_FACTOR ?? 1.6)

/**
 * De línea recta a calle.
 *
 * La distancia se calcula con haversine y no con OSRM: pedirle una ruta a un
 * servicio externo en el camino de crear un pedido agrega una dependencia de
 * red para una precisión que una *sugerencia* no necesita.
 */
export const ROAD_FACTOR = Number(process.env.ROAD_FACTOR ?? 1.3)

/**
 * Hasta cuántas veces la línea recta se acepta como distancia de calle.
 *
 * La app sí conoce la ruta real: la dibuja con OSRM antes de pedir el precio.
 * Ese número es mejor que cualquier factor promedio —en Paita el puerto y los
 * cerros hacen que dos puntos a 600 metros en línea recta estén a dos
 * kilómetros de calle—, pero no se puede aceptar a ciegas: quien manda la
 * distancia manda el precio.
 *
 * El tope resuelve las dos mitades. Por debajo, el piso es la línea recta: no
 * se puede abaratar un viaje declarando menos. Por arriba, el mayor entre 2.5
 * veces la recta y la recta más un kilómetro.
 *
 * El "más un kilómetro" no sobra. En los tramos cortos la proporción se
 * dispara sola: 500 metros en línea recta son dos kilómetros de calle si hay
 * un muro, un cerro o una avenida sin cruce en medio —en Paita, los tres—. Con
 * solo el múltiplo, esos viajes cobrarían de menos siempre. En los largos manda
 * el múltiplo, porque ahí un rodeo de un kilómetro ya no mueve la aguja.
 */
export const MAX_ROAD_RATIO = Number(process.env.MAX_ROAD_RATIO ?? 2.5)
export const MAX_ROAD_EXTRA_KM = Number(process.env.MAX_ROAD_EXTRA_KM ?? 1)

/**
 * Los kilómetros con los que se va a cobrar.
 *
 * @param kmRecto     línea recta entre los dos puntos (haversine)
 * @param kmDeclarado lo que midió la ruta real de la app, si la mandó
 */
export function kmCobrables(kmRecto: number, kmDeclarado?: number | null): number {
  const recto = Number.isFinite(kmRecto) && kmRecto > 0 ? kmRecto : 0
  if (kmDeclarado == null || !Number.isFinite(kmDeclarado) || kmDeclarado <= 0) {
    return Math.round(recto * ROAD_FACTOR * 100) / 100
  }
  const techo = Math.max(recto * MAX_ROAD_RATIO, recto + MAX_ROAD_EXTRA_KM)
  const acotado = Math.min(Math.max(kmDeclarado, recto), techo)
  return Math.round(acotado * 100) / 100
}

export type BandaHoraria = 'DIURNO' | 'NOCTURNO' | 'MADRUGADA'

/**
 * Recargo por hora.
 *
 * Los cortes son los mismos que ya usan los turnos (`config/shifts.ts`), más
 * un escalón de madrugada: tener dos ideas distintas de "noche" en el mismo
 * producto solo confunde a quien reparte.
 *
 * No es un `surge`. Un multiplicador por demanda cambia solo y es opaco; esto
 * es fijo, publicado e igual para todos, y se puede anticipar antes de pedir.
 */
export const FACTOR_NOCTURNO = Number(process.env.FACTOR_NOCTURNO ?? 1.15)
export const FACTOR_MADRUGADA = Number(process.env.FACTOR_MADRUGADA ?? 1.3)

/** Zona en la que se opera. La hora del proceso no tiene por qué ser esta. */
const ZONA = process.env.PRICING_TIMEZONE ?? 'America/Lima'

/**
 * La hora local de Paita para un instante dado.
 *
 * Con `Intl` y no con `getHours()`: el servidor puede correr en UTC —en
 * Railway corre— y `getHours()` devolvería la del contenedor. Es la misma
 * trampa que en el ciclo 69 hizo que una oferta de dos minutos mostrara una
 * cuenta atrás de cinco horas.
 */
export function horaLocal(cuando: Date = new Date()): number {
  const texto = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA,
    hour: 'numeric',
    hour12: false,
  }).format(cuando)
  // `en-US` con hour12:false devuelve "24" a medianoche en algunos runtimes.
  return Number(texto) % 24
}

export function bandaHoraria(cuando: Date = new Date()): BandaHoraria {
  const h = horaLocal(cuando)
  if (h >= 23 || h < 6) return 'MADRUGADA'
  if (h >= 18) return 'NOCTURNO'
  return 'DIURNO'
}

export function factorHorario(cuando: Date = new Date()): number {
  switch (bandaHoraria(cuando)) {
    case 'MADRUGADA':
      return FACTOR_MADRUGADA
    case 'NOCTURNO':
      return FACTOR_NOCTURNO
    default:
      return 1
  }
}

export interface BandaDeTarifa {
  /** Los km que se usaron para calcular. La app pinta este, no el suyo. */
  km: number
  piso: number
  sugerido: number
  /** Desde acá la app avisa "más de lo normal". */
  alto: number
  banda: BandaHoraria
  factor: number
}

/**
 * La banda para una distancia y un momento.
 *
 * El factor multiplica también al piso, no solo al sugerido: si subiera solo
 * la sugerencia, un precio nocturno correcto quedaría marcado como "más de lo
 * normal" justo en las horas en que más se negocia.
 */
export function bandaDeTarifa(km: number, cuando: Date = new Date()): BandaDeTarifa {
  const distancia = Number.isFinite(km) && km > 0 ? km : 0
  const factor = factorHorario(cuando)

  const sugerido = Math.max(MIN_FEE, roundFee((FEE_BASE + distancia * FEE_PER_KM) * factor))
  const piso = Math.max(MIN_FEE, roundFee((FLOOR_BASE + distancia * FLOOR_PER_KM) * factor))

  return {
    km: Math.round(distancia * 100) / 100,
    piso,
    sugerido,
    alto: roundFee(sugerido * HIGH_FACTOR),
    banda: bandaHoraria(cuando),
    factor,
  }
}
