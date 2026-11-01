import type { Coordinates } from '../types'

/**
 * Centro por defecto de la app: Paita, donde opera el servicio. Se usa cuando todavía
 * no hay ninguna coordenada real (mapa recién montado, permiso de ubicación
 * denegado, GPS del dispositivo caído).
 *
 * Vive acá y no en `MapViewSafe` para que importarlo no arrastre MapLibre al
 * grafo de módulos: el hook de ubicación lo necesita y lo cargan pantallas que
 * no pintan ningún mapa.
 */
// El nombre quedó de cuando el centro era Piura; el valor es Paita a propósito
// (2026-10-23: el servicio opera en Paita).
export const PIURA_CENTER: Coordinates = { latitude: -5.0892, longitude: -81.1144 }

/**
 * Dónde opera el servicio: Paita y alrededores (Colán, Yasila, Amotape, La Huaca,
 * Vichayal, Tamarindo). Deja fuera Piura ciudad y Sullana a propósito: ahí todavía
 * no hay flota, y un pedido a 50 km no lo toma nadie.
 *
 * Lo usa el buscador de direcciones (`viewbox` + `bounded=1` de Nominatim) para
 * no sugerir calles de Lima o Piura. Al abrir otra ciudad, se amplía aquí.
 */
export const ZONA_SERVICIO = {
  oeste: -81.25,
  este: -80.9,
  norte: -4.8,
  sur: -5.2,
} as const

/** `viewbox` de Nominatim: izquierda, arriba, derecha, abajo. */
export const ZONA_SERVICIO_VIEWBOX = `${ZONA_SERVICIO.oeste},${ZONA_SERVICIO.norte},${ZONA_SERVICIO.este},${ZONA_SERVICIO.sur}`

/** ¿El punto cae dentro de la zona de servicio? El backend lo vuelve a comprobar. */
export function dentroDeZonaServicio({ latitude, longitude }: Coordinates): boolean {
  return (
    latitude >= ZONA_SERVICIO.sur &&
    latitude <= ZONA_SERVICIO.norte &&
    longitude >= ZONA_SERVICIO.oeste &&
    longitude <= ZONA_SERVICIO.este
  )
}

export const MENSAJE_FUERA_DE_ZONA = 'Por ahora solo atendemos Paita y alrededores.'
