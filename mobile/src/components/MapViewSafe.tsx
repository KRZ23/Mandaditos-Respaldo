import React from 'react'
import { Platform, View, Text, StyleSheet } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { Map, Camera as MapLibreCamera, Marker, GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import type { CameraRef, MapRef } from '@maplibre/maplibre-react-native'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { Coordinates } from '../types'

// MapLibre GL Native no tiene renderer web — solo se deshabilita en ese target.
export const MAPS_ENABLED = Platform.OS !== 'web'

export const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty'

// `PIURA_CENTER` vive en `config/geo` para que quien solo quiera el fallback no
// arrastre MapLibre. Se reexporta acá porque medio código ya lo importa de este
// módulo.
export { PIURA_CENTER } from '../config/geo'

/**
 * Zoom máximo de todos los mapas (2026-11-15). Sin tope, MapLibre deja acercar
 * hasta ~25: más allá de 19 ya no se distinguen las calles y la memoria nativa
 * crece a saltos con cada nivel (medido en el emulador: 0.5 → 1.0 → 1.8 GB)
 * hasta que Android mata la app.
 */
export const MAX_ZOOM = 19

/** `Camera` de MapLibre con el zoom máximo puesto; quien quiera otro lo pasa. */
const Camera = (props: React.ComponentPropsWithRef<typeof MapLibreCamera>) => (
  <MapLibreCamera maxZoom={MAX_ZOOM} {...props} />
)

export { Map as MapView, Camera, Marker }
export type { CameraRef, MapRef }

export function toLngLat(coord: Coordinates): [number, number] {
  return [coord.longitude, coord.latitude]
}

/** Inversa de `toLngLat`: los eventos de MapLibre devuelven `[lng, lat]`. */
export function fromLngLat([longitude, latitude]: [number, number]): Coordinates {
  return { latitude, longitude }
}

/**
 * Ejecuta un comando de cámara sin que un mapa ya desprendido tumbe la app.
 *
 * Los métodos de `CameraRef` están tipados como `void`, pero por dentro llaman
 * a `NativeCameraModule.setStop` y devuelven su promesa. Si para cuando llega
 * la orden la vista nativa ya no está adjunta —React Navigation desactiva las
 * pantallas que no se ven, así que basta con cambiar de pestaña mientras hay
 * una animación de cámara en curso— esa promesa se rechaza sin que nadie la
 * escuche:
 *
 *   `reactTag 342 resolved to view null which is null or a wrong type`
 *   `Uncaught (in promise, id: 0): java.lang.Throwable ...`
 *
 * Y si el ref todavía no tiene nodo, el propio módulo lanza de forma síncrona.
 * Los dos casos significan lo mismo —no hay mapa al que hablarle— y ninguno
 * merece más que ignorarse: la cámara se recolocará cuando la pantalla vuelva.
 */
export function runCameraCommand(command: () => void): void {
  try {
    const result = command() as unknown
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      void (result as Promise<unknown>).catch(() => {})
    }
  } catch {
    // Ref sin nodo nativo todavía.
  }
}

/**
 * Encuadra la cámara sobre todos los puntos dados (trayecto completo).
 * Si los puntos están (casi) en el mismo lugar, `fitBounds` daría un zoom
 * degenerado — en ese caso centra con un zoom fijo.
 */
export function fitCameraToPoints(
  camera: CameraRef | null,
  points: Coordinates[],
  duration = 500,
  padding: { top: number; right: number; bottom: number; left: number } = {
    top: 40,
    right: 40,
    bottom: 40,
    left: 40,
  },
): void {
  if (!camera || points.length === 0) return

  const lngs = points.map((p) => p.longitude)
  const lats = points.map((p) => p.latitude)
  const west = Math.min(...lngs)
  const east = Math.max(...lngs)
  const south = Math.min(...lats)
  const north = Math.max(...lats)

  const MIN_SPAN_DEG = 0.002
  if (east - west < MIN_SPAN_DEG && north - south < MIN_SPAN_DEG) {
    runCameraCommand(() =>
      camera.easeTo({ center: [(west + east) / 2, (south + north) / 2], zoom: 15, duration }),
    )
    return
  }

  runCameraCommand(() =>
    camera.fitBounds([west, south, east, north], {
      padding,
      duration,
    }),
  )
}

// Web Mercator normalizado (0..1). MapLibre usa teselas de 512 px.
const TILE = 512
const mercX = (lng: number) => (lng + 180) / 360
const mercY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180)
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
}
const unmercY = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI

/**
 * Encuadra los puntos dentro del área de la pantalla que queda LIBRE.
 *
 * `fitBounds` no sirve cuando el mapa tiene `contentInset`: en iOS el margen
 * que recibe no descuenta la hoja inferior, pero el inset sí corre el centro, y
 * sumarlo a mano lo cuenta dos veces. Aquí se calculan centro y zoom con la
 * geometría de la pantalla y se manda un `easeTo`, cuyo `center` cae —por el
 * inset— en el medio de lo que la hoja deja ver.
 *
 * @param viewport  tamaño del mapa en puntos
 * @param covered   lo que tapan las capas de encima, por borde (sin el aire)
 * @param contentInsetBottom el mismo `contentInset.bottom` que tiene el mapa
 */
export function fitCameraToArea(
  camera: CameraRef | null,
  points: Coordinates[],
  viewport: { width: number; height: number },
  covered: { top: number; bottom: number },
  contentInsetBottom: number,
  margin = 48,
  duration = 500,
): void {
  if (!camera || points.length === 0) return
  // Sin medidas todavía no se encuadra con márgenes: con el mapa en 0×0,
  // `fitBounds` falla con "padding is greater than map's height or width"
  // (salía en rojo al abrir el inicio del cliente). Se centra y listo; el
  // encuadre bueno llega en cuanto el mapa tiene tamaño.
  if (viewport.width <= 0 || viewport.height <= 0) {
    const lngs0 = points.map((p) => p.longitude)
    const lats0 = points.map((p) => p.latitude)
    const centro: [number, number] = [
      (Math.min(...lngs0) + Math.max(...lngs0)) / 2,
      (Math.min(...lats0) + Math.max(...lats0)) / 2,
    ]
    runCameraCommand(() => camera.easeTo({ center: centro, duration }))
    return
  }

  const lngs = points.map((p) => p.longitude)
  const lats = points.map((p) => p.latitude)
  const west = Math.min(...lngs)
  const east = Math.max(...lngs)
  const south = Math.min(...lats)
  const north = Math.max(...lats)

  const x0 = mercX(west)
  const x1 = mercX(east)
  const yTop = mercY(north)
  const yBottom = mercY(south)

  // Área libre, ya con el aire alrededor del pin.
  const freeTop = covered.top + margin
  const freeBottom = viewport.height - covered.bottom - margin
  const freeW = Math.max(40, viewport.width - 2 * margin)
  const freeH = Math.max(40, freeBottom - freeTop)

  const spanX = Math.max(x1 - x0, 1e-9)
  const spanY = Math.max(yBottom - yTop, 1e-9)
  const worldFit = Math.min(freeW / spanX, freeH / spanY)
  const zoom = Math.min(16, Math.max(3, Math.log2(worldFit / TILE)))
  const world = TILE * 2 ** zoom

  // El `center` de la cámara cae en el medio del viewport lógico (el mapa
  // menos el inset de abajo). El medio del área libre está más abajo o más
  // arriba que eso; se corre el centro esa diferencia, en coordenadas.
  const logicalCenterY = (viewport.height - contentInsetBottom) / 2
  const freeCenterY = (freeTop + freeBottom) / 2
  const shift = (freeCenterY - logicalCenterY) / world
  const cy = (yTop + yBottom) / 2 - shift
  const cx = (x0 + x1) / 2

  runCameraCommand(() =>
    camera.easeTo({ center: [cx * 360 - 180, unmercY(cy)], zoom, duration }),
  )
}

export const MapPin = ({ color }: { color: string }) => (
  <View style={[styles.pin, { backgroundColor: color }]} />
)

// ── Marcadores de un mandado (2026-11-09) ──
// El punto A es un paquete —es lo que se recoge—, y el B una bandera de meta.
// Globo redondo con una punta abajo: el `Marker` va con `anchor="bottom"`, así
// la punta cae justo sobre la coordenada.

const ErrandBadge = ({ icon, color, label }: { icon: 'cube' | 'flag'; color: string; label: string }) => (
  <View style={styles.badgeWrap} accessible accessibilityLabel={label}>
    <View style={[styles.badge, { backgroundColor: color }]}>
      <Ionicons name={icon} size={18} color={Colors.white} />
    </View>
    <View style={[styles.badgeTail, { borderTopColor: color }]} />
  </View>
)

/** Punto A: dónde se recoge el encargo. */
export const PackageMarker = () => <ErrandBadge icon="cube" color={Colors.mapStore} label="Punto de recojo" />

/** Punto B: la entrega, la recta final. */
export const FlagMarker = () => <ErrandBadge icon="flag" color={Colors.textPrimary} label="Punto de entrega" />

/**
 * El repartidor en el mapa: una moto, para que no se confunda con los puntos
 * del mandado. Va centrada en su posición (sin punta).
 */
export const DriverMarker = () => (
  <View style={styles.driver} accessible accessibilityLabel="Tu repartidor">
    <MaterialCommunityIcons name="moped" size={22} color={Colors.white} />
  </View>
)

export const RoutePolyline = ({
  coordinates,
  color = Colors.mapRoute,
  id = 'route',
  width = 3,
  dashed = false,
}: {
  coordinates: Coordinates[]
  color?: string
  /** Debe ser único por mapa: MapLibre indexa sources y layers por id. */
  id?: string
  width?: number
  dashed?: boolean
}) => {
  // Un LineString de GeoJSON exige 2+ puntos válidos; con menos, MapLibre nativo
  // tira "A line string must have two or more coordinate points" y con NaN
  // "Invalid geometry in line layer". Filtro de defensa: el origen puede venir
  // de un fix GPS malo.
  const validCoordinates = coordinates.filter(
    (c) =>
      Number.isFinite(c.latitude) &&
      Number.isFinite(c.longitude) &&
      c.latitude >= -90 &&
      c.latitude <= 90 &&
      c.longitude >= -180 &&
      c.longitude <= 180,
  )
  if (validCoordinates.length < 2) return null

  return (
    <GeoJSONSource
      id={`${id}-source`}
      data={{
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: validCoordinates.map(toLngLat) },
        properties: {},
      }}
    >
      <Layer
        id={`${id}-line`}
        type="line"
        paint={{
          'line-color': color,
          'line-width': width,
          ...(dashed ? { 'line-dasharray': [2, 2] } : {}),
        }}
      />
    </GeoJSONSource>
  )
}

export const MapFallback = ({ style }: { style?: any }) => (
  <View style={[styles.fallback, style]}>
    <Ionicons name="map-outline" size={48} color={Colors.textDisabled} />
    <Text style={styles.fallbackText}>Mapa no disponible</Text>
  </View>
)

const styles = StyleSheet.create({
  driver: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.primary,
    borderWidth: 3,
    borderColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 3px 10px ${Colors.textPrimary}55`,
  },
  badgeWrap: {
    alignItems: 'center',
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 3px 8px ${Colors.textPrimary}40`,
  },
  badgeTail: {
    width: 0,
    height: 0,
    marginTop: -2,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  pin: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  fallback: {
    flex: 1,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fallbackText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
})
