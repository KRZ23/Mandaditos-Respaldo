import React, { useRef, useEffect } from 'react'
import { StyleSheet } from 'react-native'
import {
  MAPS_ENABLED,
  MapFallback,
  MapView,
  Camera,
  Marker,
  MapPin,
  RoutePolyline,
  MAP_STYLE_URL,
  PIURA_CENTER,
  toLngLat,
  fitCameraToPoints,
  runCameraCommand,
  type CameraRef,
} from './MapViewSafe'
import { Colors } from '../theme/colors'
import type { Coordinates } from '../types'

interface DeliveryMapProps {
  storeCoords: Coordinates | null
  deliveryCoords: Coordinates | null
  currentLocation: Coordinates | null
  /** Rastro GPS ya recorrido. */
  trail?: Coordinates[]
  /**
   * Cuando el mapa muestra tramos navegables, conviene atenuar el rastro para
   * que no compita con ellos (`{ color: Colors.textDisabled, dashed: true }`).
   */
  trailStyle?: { color?: string; width?: number; dashed?: boolean }
  /** Tramo navegable hacia el punto de recojo. */
  routeToStore?: Coordinates[]
  /** Tramo navegable hacia la entrega. */
  routeToDelivery?: Coordinates[]
  style?: any
}

export const DeliveryMap = ({
  storeCoords,
  deliveryCoords,
  currentLocation,
  trail = [],
  trailStyle,
  routeToStore = [],
  routeToDelivery = [],
  style,
}: DeliveryMapProps) => {
  const cameraRef = useRef<CameraRef>(null)

  // Con GPS activo seguimos la posición del repartidor; si no, encuadramos el
  // trayecto completo (recojo → entrega) en vez de quedarnos en un punto fijo.
  useEffect(() => {
    const camera = cameraRef.current
    if (currentLocation) {
      if (!camera) return
      runCameraCommand(() =>
        camera.easeTo({ center: toLngLat(currentLocation), duration: 500 }),
      )
      return
    }

    const points = [storeCoords, deliveryCoords].filter((p): p is Coordinates => p !== null)
    fitCameraToPoints(cameraRef.current, points)
  }, [
    currentLocation,
    storeCoords?.latitude,
    storeCoords?.longitude,
    deliveryCoords?.latitude,
    deliveryCoords?.longitude,
  ])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  return (
    <MapView style={[styles.map, style]} mapStyle={MAP_STYLE_URL}>
      <Camera
        ref={cameraRef}
        initialViewState={{ center: toLngLat(storeCoords ?? PIURA_CENTER), zoom: 14 }}
      />
      {/* Recorrido ya hecho */}
      <RoutePolyline
        id="trail"
        coordinates={trail}
        color={trailStyle?.color ?? Colors.mapRoute}
        width={trailStyle?.width ?? 3}
        dashed={trailStyle?.dashed ?? false}
      />
      {/* Tramo hacia el recojo */}
      <RoutePolyline id="to-store" coordinates={routeToStore} color={Colors.mapStore} width={4} />
      {/* Tramo hacia la entrega */}
      <RoutePolyline id="to-delivery" coordinates={routeToDelivery} color={Colors.mapDelivery} width={4} />
      {storeCoords && (
        <Marker lngLat={toLngLat(storeCoords)}>
          <MapPin color={Colors.mapStore} />
        </Marker>
      )}
      {deliveryCoords && (
        <Marker lngLat={toLngLat(deliveryCoords)}>
          <MapPin color={Colors.mapDelivery} />
        </Marker>
      )}
      {currentLocation && (
        <Marker lngLat={toLngLat(currentLocation)}>
          <MapPin color={Colors.primary} />
        </Marker>
      )}
    </MapView>
  )
}

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
})
