import React, { useRef, useEffect } from 'react'
import { StyleSheet } from 'react-native'
import {
  MAPS_ENABLED,
  MapFallback,
  MapView,
  Camera,
  Marker,
  MapPin,
  MAP_STYLE_URL,
  toLngLat,
  type CameraRef,
} from './MapViewSafe'
import { Colors } from '../theme/colors'
import { radius } from '../theme/claymorphism'
import type { Coordinates } from '../types'

interface MapPreviewProps {
  pickup: Coordinates
  delivery: Coordinates
  style?: any
}

function midpoint(a: Coordinates, b: Coordinates): Coordinates {
  return { latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 }
}

export const MapPreview = ({ pickup, delivery, style }: MapPreviewProps) => {
  const cameraRef = useRef<CameraRef>(null)

  useEffect(() => {
    cameraRef.current?.easeTo({ center: toLngLat(midpoint(pickup, delivery)), duration: 400 })
  }, [pickup.latitude, pickup.longitude, delivery.latitude, delivery.longitude])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  return (
    <MapView style={[styles.map, style]} mapStyle={MAP_STYLE_URL}>
      <Camera ref={cameraRef} initialViewState={{ center: toLngLat(midpoint(pickup, delivery)), zoom: 13 }} />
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
