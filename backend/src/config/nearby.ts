import { createHash } from 'crypto'

// ============================================================
// MANDADITOS SAC - Repartidores cerca (ciclo 20)
// ============================================================
// El cliente que espera repartidor ve puntos moviéndose alrededor de su punto
// de recojo. Esos puntos son personas reales, así que lo que se manda al
// dispositivo tiene que ser lo mínimo para dibujarlos y nada más.

/** Radio de "cerca" (D1: fijo, no adaptativo — crecerlo esconde que no hay nadie). */
export const NEARBY_RADIUS_KM = Number(process.env.NEARBY_RADIUS_KM ?? 5)

/** Más puntos saturan el mapa sin decir nada nuevo. */
export const NEARBY_MAX_POINTS = 12

/**
 * `is_online` se queda pegado en `true` si la app del repartidor muere sin
 * avisar. Sin este corte se pintan fantasmas: puntos de gente que cerró la app
 * hace horas.
 *
 * 2026-12-01: de 5 a 10 y configurable. Con la pantalla apagada, Android
 * (Doze, ahorro de batería del fabricante) puede retrasar los reportes de la
 * app varios minutos aunque el repartidor siga trabajando, y con 5 se lo
 * sacaba de línea por un hueco corto. Subirlo tarda más en notar a quien de
 * verdad se fue; bajarlo vuelve a sacar a quien solo está quieto.
 */
export const DRIVER_STALE_MINUTES = Number(process.env.DRIVER_STALE_MINUTES ?? 10)

/**
 * Desplazamiento máximo del difuminado, en grados (~275 m).
 *
 * Redondear la coordenada NO alcanza: un punto redondeado sigue siendo estable
 * y, con dos pedidos desde sitios distintos, permite triangular a un repartidor
 * concreto. El desplazamiento se deriva de `hash(driver_id + order_id)`:
 *
 *   · constante dentro del mismo pedido — el punto no tiembla entre polls;
 *   · distinto en otro pedido — no se puede correlacionar entre mandados.
 */
const JITTER_MAX_DEG = 0.0025

/** Redondeo final: 3 decimales ≈ 110 m. */
const COORD_DECIMALS = 3

export interface NearbyPoint {
  lat: number
  lng: number
}

/**
 * Coordenada lista para mandar al cliente: difuminada de forma estable y
 * redondeada. Nunca devuelve la posición real del repartidor.
 */
export function blurCoordinate(
  latitude: number,
  longitude: number,
  driverId: string,
  orderId: string,
): NearbyPoint {
  const digest = createHash('sha256').update(`${driverId}:${orderId}`).digest()
  // Dos valores independientes en [-1, 1).
  const offsetLat = (digest.readUInt16BE(0) / 65536) * 2 - 1
  const offsetLng = (digest.readUInt16BE(2) / 65536) * 2 - 1

  const factor = 10 ** COORD_DECIMALS
  return {
    lat: Math.round((latitude + offsetLat * JITTER_MAX_DEG) * factor) / factor,
    lng: Math.round((longitude + offsetLng * JITTER_MAX_DEG) * factor) / factor,
  }
}

/**
 * Muestras mínimas para usar el promedio de tarifas aceptadas de la zona.
 * Con menos, el promedio no significa nada y una recomendación construida
 * sobre tres pedidos es peor que ninguna.
 */
export const MIN_SAMPLE_FOR_AVERAGE = 5

/** A partir de acá la espera se considera lenta. */
export const SLOW_WAIT_SECONDS = 120

/** Cuánto se sugiere subir cuando la espera se hace larga. */
export const SLOW_WAIT_BUMP = 1
