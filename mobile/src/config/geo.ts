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
