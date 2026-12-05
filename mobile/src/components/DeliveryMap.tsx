import React, { useRef, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  MAPS_ENABLED,
  MapFallback,
  MapView,
  Camera,
  Marker,
  MapPin,
  PackageMarker,
  FlagMarker,
  DriverMarker,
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
  /**
   * 2026-11-09. Recorrido completo del mandado, de A a B, debajo de todo lo
   * demás. Es el trazo que el cliente ve en su seguimiento.
   */
  tripRoute?: Coordinates[]
  /**
   * `errand`: el A es un paquete y el B una bandera (seguimiento del cliente).
   * `pins` (por defecto): puntos de color, como lo usan el repartidor y Courier.
   */
  markerStyle?: 'pins' | 'errand'
  /**
   * 2026-11-09. Encuadra todo —repartidor, A y B— en vez de seguir al
   * repartidor. Para mirar un mandado antes de aceptarlo.
   */
  fitAll?: boolean
  /**
   * 2026-12-05. `false`: mapa de solo mirar, sin arrastre ni zoom. Para
   * cuando vive dentro de algo que se desplaza (la hoja de una solicitud): si
   * no, arrastrar el mapa y desplazar la hoja se pelean el mismo dedo.
   */
  interactive?: boolean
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
  tripRoute = [],
  markerStyle = 'pins',
  fitAll = false,
  interactive = true,
  style,
}: DeliveryMapProps) => {
  const errand = markerStyle === 'errand'
  const cameraRef = useRef<CameraRef>(null)
  // Encuadrar antes de que el mapa cargue su estilo no hace nada: la cámara
  // todavía no existe y el mapa se quedaba centrado solo en el recojo.
  const [listo, setListo] = useState(false)
  // Tamaño real del mapa. Sin él, el margen del encuadre podía ser mayor que el
  // mapa (mientras se acomoda en pantalla o mientras abre una hoja) y MapLibre
  // fallaba con "padding is greater than map's height or width".
  const [tam, setTam] = useState({ w: 0, h: 0 })
  // El mismo tamaño, pero al día en el instante de encuadrar. El estado llega
  // un render tarde: si el mapa se achica (se abre el panel del paso, cambia
  // el contenido de abajo) y en ese render otro cambio dispara el encuadre, el
  // margen salía del tamaño VIEJO y MapLibre volvía a fallar con "padding is
  // greater than map's height or width".
  const tamRef = useRef({ w: 0, h: 0 })

  /** El margen pedido, recortado a un cuarto del mapa por eje: entre los dos lados nunca pasa de la mitad. */
  const margen = (top: number, lados: number, bottom: number) => {
    const maxV = tamRef.current.h / 4
    const maxH = tamRef.current.w / 4
    return {
      top: Math.min(top, maxV),
      bottom: Math.min(bottom, maxV),
      left: Math.min(lados, maxH),
      right: Math.min(lados, maxH),
    }
  }
  const medido = tam.w > 40 && tam.h > 40
  /** La posición redondeada a ~300 m: cambia solo cuando el repartidor avanzó de verdad. */
  const tramoDe = (p: Coordinates | null | undefined) =>
    p ? `${Math.round(p.latitude / 0.003)}:${Math.round(p.longitude / 0.003)}` : null

  // Con GPS activo seguimos la posición del repartidor; si no, encuadramos el
  // trayecto completo (recojo → entrega) en vez de quedarnos en un punto fijo.
  useEffect(() => {
    const camera = cameraRef.current
    if (fitAll) {
      if (!listo || !medido || tamRef.current.h <= 40 || tamRef.current.w <= 40) return
      // La ruta también: en las curvas se sale de la caja de A y B.
      const all = [
        currentLocation,
        storeCoords,
        deliveryCoords,
        ...tripRoute,
        ...routeToStore,
        ...routeToDelivery,
      ].filter((p): p is Coordinates => p !== null)
      // Arriba más aire: ahí van las etiquetas de distancia y tapaban la bandera.
      fitCameraToPoints(camera, all, 500, margen(84, 48, 48))
      return
    }
    if (currentLocation) {
      if (!camera) return
      runCameraCommand(() =>
        camera.easeTo({ center: toLngLat(currentLocation), duration: 500 }),
      )
      return
    }

    if (!medido || tamRef.current.h <= 40 || tamRef.current.w <= 40) return
    const points = [storeCoords, deliveryCoords].filter((p): p is Coordinates => p !== null)
    fitCameraToPoints(cameraRef.current, points, 500, margen(40, 40, 40))
  }, [
    fitAll,
    listo,
    medido,
    tam.w,
    tam.h,
    tripRoute.length,
    routeToStore.length,
    routeToDelivery.length,
    // Encuadrando todo, la posición no pesa en cada lectura del GPS: eso le
    // quitaba el mapa de las manos a quien lo movía. Pero sí cada ~300 m
    // (2026-11-12): fiarse solo de que la ruta cambie dejaba la cámara en el
    // encuadre viejo al llegar, con la moto y la bandera fuera de cuadro.
    fitAll ? tramoDe(currentLocation) : currentLocation,
    storeCoords?.latitude,
    storeCoords?.longitude,
    deliveryCoords?.latitude,
    deliveryCoords?.longitude,
  ])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  return (
    <View
      style={[styles.map, style]}
      // Sin gestos, que el toque ni le llegue a la vista nativa: si no, en
      // Android el mapa igual se queda con el arrastre y el scroll de afuera no
      // se mueve.
      pointerEvents={interactive ? 'auto' : 'none'}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        tamRef.current = { w: width, h: height }
        setTam((t) => (Math.abs(t.w - width) < 1 && Math.abs(t.h - height) < 1 ? t : { w: width, h: height }))
      }}
    >
    <MapView
      style={styles.fill}
      mapStyle={MAP_STYLE_URL}
      onDidFinishLoadingStyle={() => setListo(true)}
      dragPan={interactive}
      touchZoom={interactive}
      doubleTapZoom={interactive}
      doubleTapHoldZoom={interactive}
      touchRotate={interactive}
      touchPitch={interactive}
    >
      <Camera
        ref={cameraRef}
        initialViewState={{ center: toLngLat(storeCoords ?? PIURA_CENTER), zoom: 14 }}
      />
      {/* Recorrido del mandado, A → B */}
      <RoutePolyline id="trip" coordinates={tripRoute} color={Colors.mapRoute} width={4} />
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
        <Marker lngLat={toLngLat(storeCoords)} anchor={errand ? 'bottom' : 'center'}>
          {errand ? <PackageMarker /> : <MapPin color={Colors.mapStore} />}
        </Marker>
      )}
      {deliveryCoords && (
        <Marker lngLat={toLngLat(deliveryCoords)} anchor={errand ? 'bottom' : 'center'}>
          {errand ? <FlagMarker /> : <MapPin color={Colors.mapDelivery} />}
        </Marker>
      )}
      {currentLocation && (
        <Marker lngLat={toLngLat(currentLocation)}>
          {errand ? <DriverMarker /> : <MapPin color={Colors.primary} />}
        </Marker>
      )}
    </MapView>
    </View>
  )
}

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
})
