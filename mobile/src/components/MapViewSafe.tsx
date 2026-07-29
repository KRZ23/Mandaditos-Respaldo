import React from 'react'
import { Platform, View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Map, Camera, Marker, GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import type { CameraRef } from '@maplibre/maplibre-react-native'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { Coordinates } from '../types'

// MapLibre GL Native no tiene renderer web — solo se deshabilita en ese target.
export const MAPS_ENABLED = Platform.OS !== 'web'

export const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty'

export { Map as MapView, Camera, Marker }
export type { CameraRef }

export function toLngLat(coord: Coordinates): [number, number] {
  return [coord.longitude, coord.latitude]
}

export const MapPin = ({ color }: { color: string }) => (
  <View style={[styles.pin, { backgroundColor: color }]} />
)

export const RoutePolyline = ({
  coordinates,
  color = Colors.mapRoute,
}: {
  coordinates: Coordinates[]
  color?: string
}) => (
  <GeoJSONSource
    id="route-source"
    data={{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coordinates.map(toLngLat) },
      properties: {},
    }}
  >
    <Layer id="route-line" type="line" paint={{ 'line-color': color, 'line-width': 3 }} />
  </GeoJSONSource>
)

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
