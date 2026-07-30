import React, { useRef, useEffect, useState } from 'react'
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
  toLngLat,
  fitCameraToPoints,
  type CameraRef,
} from './MapViewSafe'
import { mapsService, decodePolyline } from '../services/maps'
import { Colors } from '../theme/colors'
import { radius } from '../theme/claymorphism'
import type { Coordinates } from '../types'

interface MapPreviewProps {
  pickup: Coordinates
  delivery: Coordinates
  style?: any
}

export const MapPreview = ({ pickup, delivery, style }: MapPreviewProps) => {
  const cameraRef = useRef<CameraRef>(null)
  const [route, setRoute] = useState<Coordinates[]>([])

  useEffect(() => {
    fitCameraToPoints(cameraRef.current, [pickup, delivery], 400)

    let cancelled = false
    mapsService
      .calculateRoute(pickup, delivery)
      .then((info) => {
        if (!cancelled) setRoute(decodePolyline(info.polyline))
      })
      .catch(() => {
        if (!cancelled) setRoute([])
      })

    return () => {
      cancelled = true
    }
  }, [pickup.latitude, pickup.longitude, delivery.latitude, delivery.longitude])

  // La ruta real puede salirse del rectángulo pickup→delivery; reencuadramos
  // sobre el trazado completo cuando llega.
  useEffect(() => {
    if (route.length > 0) {
      fitCameraToPoints(cameraRef.current, route, 400)
    }
  }, [route])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  return (
    <MapView style={[styles.map, style]} mapStyle={MAP_STYLE_URL}>
      <Camera ref={cameraRef} initialViewState={{ center: toLngLat(pickup), zoom: 13 }} />
      {route.length > 0 && <RoutePolyline coordinates={route} color={Colors.mapRoute} />}
      <Marker lngLat={toLngLat(pickup)}>
        <MapPin color={Colors.mapStore} />
      </Marker>
      <Marker lngLat={toLngLat(delivery)}>
        <MapPin color={Colors.mapDelivery} />
      </Marker>
    </MapView>
  )
}

const styles = StyleSheet.create({
  map: {
    height: 140,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
})
