/**
 * Dónde opera el servicio: Paita y alrededores (Colán, Yasila, El Arenal, Amotape,
 * La Huaca, Vichayal, Tamarindo). Deja fuera Piura ciudad y Sullana: ahí todavía no
 * hay flota, y un mandado a 50 km no lo toma nadie.
 *
 * ⚠ Espejo de `mobile/src/config/geo.ts` (`ZONA_SERVICIO`) y de `lib/zona.ts` del
 * panel. La app y el panel la usan para no sugerir ni dejar confirmar puntos fuera;
 * esta copia es la que manda, porque una app vieja o una llamada directa a la API no
 * pasan por esas pantallas. Al abrir otra ciudad se amplían las tres.
 */
export const ZONA_SERVICIO = {
  oeste: -81.25,
  este: -80.9,
  norte: -4.8,
  sur: -5.2,
} as const

export const MENSAJE_FUERA_DE_ZONA =
  'Por ahora solo atendemos Paita y alrededores. Elige un punto dentro de esa zona.'

export function dentroDeZonaServicio(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= ZONA_SERVICIO.sur &&
    lat <= ZONA_SERVICIO.norte &&
    lng >= ZONA_SERVICIO.oeste &&
    lng <= ZONA_SERVICIO.este
  )
}
