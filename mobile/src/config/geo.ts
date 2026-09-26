import type { Coordinates } from '../types'

/**
 * Centro por defecto de la app: Plaza de Armas de Piura. Se usa cuando todavía
 * no hay ninguna coordenada real (mapa recién montado, permiso de ubicación
 * denegado, GPS del dispositivo caído).
 *
 * Vive acá y no en `MapViewSafe` para que importarlo no arrastre MapLibre al
 * grafo de módulos: el hook de ubicación lo necesita y lo cargan pantallas que
 * no pintan ningún mapa.
 */
// TODO: restore PIURA_CENTER when going to production
export const PIURA_CENTER: Coordinates = { latitude: -5.0892, longitude: -81.1144 }
