import React from 'react'
import { Platform, View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Map, Camera, Marker, GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import type { CameraRef, MapRef } from '@maplibre/maplibre-react-native'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { Coordinates } from '../types'

// MapLibre GL Native no tiene renderer web — solo se deshabilita en ese target.
export const MAPS_ENABLED = Platform.OS !== 'web'

export const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty'

/**
 * Centro por defecto de la app: Plaza de Armas de Piura. Se usa cuando todavía
 * no hay ninguna coordenada real (mapa recién montado, permiso de ubicación
 * denegado, GPS del dispositivo caído).
 */
export const PIURA_CENTER: Coordinates = { latitude: -5.1941, longitude: -80.6327 }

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
 * Encuadra la cámara sobre todos los puntos dados (trayecto completo).
 * Si los puntos están (casi) en el mismo lugar, `fitBounds` daría un zoom
 * degenerado — en ese caso centra con un zoom fijo.
 */
export function fitCameraToPoints(
  camera: CameraRef | null,
  points: Coordinates[],
  duration = 500,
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
    camera.easeTo({ center: [(west + east) / 2, (south + north) / 2], zoom: 15, duration })
    return
  }

  camera.fitBounds([west, south, east, north], {
    padding: { top: 40, right: 40, bottom: 40, left: 40 },
    duration,
  })
}

export const MapPin = ({ color }: { color: string }) => (
  <View style={[styles.pin, { backgroundColor: color }]} />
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
