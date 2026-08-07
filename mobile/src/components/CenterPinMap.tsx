import React, { useRef, useEffect, useCallback } from 'react'
import { View, Animated, StyleSheet, type NativeSyntheticEvent } from 'react-native'
import type { ViewStateChangeEvent } from '@maplibre/maplibre-react-native'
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
  fromLngLat,
  fitCameraToPoints,
  runCameraCommand,
  type CameraRef,
} from './MapViewSafe'
import { PulseRings } from './PulseRings'
import { Colors } from '../theme/colors'
import type { Coordinates } from '../types'

/** Alto total del pin: cabeza + tallo + sombra. El vértice queda en el centro del mapa. */
const PIN_HEIGHT = 42
/** Cuánto se levanta el pin mientras el mapa se mueve por debajo. */
const PIN_LIFT = 10

interface PinMarker {
  coords: Coordinates
  color: string
}

interface CenterPinMapProps {
  /** Centro con el que se monta la cámara. Solo se lee una vez. */
  initialCenter?: Coordinates | null
  /** Color del pin fijo (ámbar para el recojo, teal para la entrega). */
  pinColor?: string
  /** En el paso de detalles el pin sobra: ya no se está eligiendo nada. */
  showPin?: boolean
  /**
   * Punto que quedó bajo el pin cuando el usuario soltó el mapa.
   *
   * Solo se dispara con gestos del usuario, nunca con movimientos de cámara
   * hechos por código: al elegir una sugerencia del autocompletado movemos la
   * cámara nosotros, y reaccionar a eso pisaría la dirección elegida con la
   * geocodificación inversa del mismo punto.
   */
  onCenterSettled?: (coords: Coordinates) => void
  /** Alto de la hoja inferior: el pin se centra en el área que queda libre. */
  bottomInset?: number
  /**
   * Coordenada que debe quedar clavada en el centro del área libre, pase lo que
   * pase con la hoja. Es lo que necesita la espera: las ondas son un overlay
   * centrado, así que si la cámara se corre dejan de señalar el punto de recojo.
   *
   * Sin esto, cada cambio de alto de la hoja movía el punto un poco más: el
   * overlay sigue al `bottomInset` en el mismo frame, la cámara solo respeta el
   * `contentInset` cuando se le manda animar.
   */
  anchorPoint?: Coordinates | null
  markers?: PinMarker[]
  /**
   * Ondas expansivas de "buscando repartidor", centradas en el mismo punto que
   * el pin. Es un overlay de pantalla, no un marcador del mapa: ver la nota de
   * `pulseLayer` abajo.
   */
  pulse?: boolean
  /**
   * Gestos del mapa. Se apagan durante la espera: las ondas son un overlay
   * centrado, así que si el usuario arrastra el mapa dejan de coincidir con el
   * punto de recojo. Con el mapa quieto, coinciden siempre.
   */
  gesturesEnabled?: boolean
  /**
   * Repartidores cerca, mientras se busca. Vienen ya difuminados del servidor:
   * no son la posición real de nadie.
   */
  nearbyPoints?: Coordinates[]
  route?: Coordinates[]
  /** Encuadra estos puntos cuando cambian (recorrido completo). */
  fitPoints?: Coordinates[]
  /** Callback cuando el mapa empieza a moverse o está moviéndose. */
  onRegionIsChanging?: () => void
  /** Callback cuando el mapa termina de moverse. */
  onRegionDidChange?: () => void
  /** Cámara compartida con el padre, para saltar a una dirección buscada. */
  cameraRef?: React.RefObject<CameraRef | null>
  style?: any
}

export const CenterPinMap = ({
  initialCenter,
  pinColor = Colors.primary,
  showPin = true,
  onCenterSettled,
  bottomInset = 0,
  anchorPoint = null,
  markers = [],
  pulse = false,
  gesturesEnabled = true,
  nearbyPoints = [],
  route = [],
  fitPoints = [],
  onRegionIsChanging,
  onRegionDidChange,
  cameraRef,
  style,
}: CenterPinMapProps) => {
  const ownCameraRef = useRef<CameraRef>(null)
  const camera = cameraRef ?? ownCameraRef
  const lift = useRef(new Animated.Value(0)).current
  const isMovingRef = useRef(false)
  // El centro inicial solo puede leerse al montar: `initialViewState` no es reactivo.
  const initialCenterRef = useRef(initialCenter ?? PIURA_CENTER)
  // Coordenada que está bajo el pin ahora mismo. Se actualiza en cada cambio de
  // cámara (gesto o código) y sirve para re-centrar cuando la hoja se mueve.
  const lastCenterRef = useRef<Coordinates>(initialCenterRef.current)
  // La cámara y el pin dependen del `contentInset` (la hoja), pero la cámara
  // solo lo respeta al momento de animar: si la hoja se mueve después, el punto
  // queda en otro pixel y el pin se va hacia arriba. Al asentarse la hoja,
  // re-centramos la cámara a la coordenada del pin.
  const lastInsetRef = useRef(bottomInset)
  const insetSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const animateLift = useCallback(
    (moving: boolean) => {
      if (isMovingRef.current === moving) return
      isMovingRef.current = moving
      Animated.timing(lift, {
        toValue: moving ? 1 : 0,
        duration: 140,
        useNativeDriver: true,
      }).start()
    },
    [lift],
  )

  const handleRegionIsChanging = useCallback(() => {
    animateLift(true)
    onRegionIsChanging?.()
  }, [animateLift, onRegionIsChanging])

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      animateLift(false)
      const { center, userInteraction } = event.nativeEvent
      lastCenterRef.current = fromLngLat(center)
      onRegionDidChange?.()
      if (!userInteraction) return
      onCenterSettled?.(lastCenterRef.current)
    },
    [animateLift, onCenterSettled, onRegionDidChange],
  )

  // Re-centra la cámara cuando la hoja cambia de posición y se asienta. Sin
  // esto, el overlay (que sigue a la hoja al instante) y la cámara (que solo
  // respeta el `contentInset` al animar) se desalinean: el pin "se va arriba" y
  // las ondas se despegan del punto de recojo.
  //
  // Con `anchorPoint` se vuelve a esa coordenada exacta; si no, al punto que
  // había bajo el pin. La diferencia importa en la espera: ahí el error no se
  // corrige solo, cada movimiento de la hoja arrastraba el centro un poco más.
  //
  // Sin pin y sin ancla no se toca nada: es el caso de `details`, donde manda
  // el encuadre de la ruta (`fitBounds`).
  useEffect(() => {
    const delta = Math.abs(bottomInset - lastInsetRef.current)
    lastInsetRef.current = bottomInset
    if (delta < 4) return
    if (!showPin && !anchorPoint) return
    if (insetSettleTimerRef.current) clearTimeout(insetSettleTimerRef.current)
    insetSettleTimerRef.current = setTimeout(() => {
      // Si el usuario está arrastrando el mapa justo ahora, no lo pisamos.
      if (isMovingRef.current) return
      const cam = camera.current
      if (!cam) return
      runCameraCommand(() =>
        cam.easeTo({ center: toLngLat(anchorPoint ?? lastCenterRef.current), duration: 300 }),
      )
    }, 250)
    return () => {
      if (insetSettleTimerRef.current) clearTimeout(insetSettleTimerRef.current)
    }
    // Las coordenadas sueltas y no el objeto: el padre puede recrearlo en cada
    // render sin que el punto haya cambiado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottomInset, showPin, camera, anchorPoint?.latitude, anchorPoint?.longitude])

  const fitKey = fitPoints.map((p) => `${p.latitude},${p.longitude}`).join('|')
  useEffect(() => {
    if (fitPoints.length === 0) return
    fitCameraToPoints(camera.current, fitPoints, 500)
  }, [fitKey])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  return (
    <View style={[styles.map, style]}>
      <MapView
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        // Con la hoja tapando la parte de abajo, el centro de la ventana no es
        // el centro de la pantalla: este padding alinea lo que MapLibre llama
        // "centro" con el punto donde dibujamos el pin.
        contentInset={{ bottom: bottomInset }}
        dragPan={gesturesEnabled}
        touchZoom={gesturesEnabled}
        doubleTapZoom={gesturesEnabled}
        doubleTapHoldZoom={gesturesEnabled}
        touchRotate={gesturesEnabled}
        touchPitch={gesturesEnabled}
        // Nominatim y OpenStreetMap exigen atribución visible; por defecto cae
        // justo debajo de la hoja.
        attributionPosition={{ top: 12, right: 12 }}
        onRegionIsChanging={handleRegionIsChanging}
        onRegionDidChange={handleRegionDidChange}
      >
        <Camera
          ref={camera}
          initialViewState={{ center: toLngLat(initialCenterRef.current), zoom: 15 }}
        />
        {route.length > 0 && (
          <RoutePolyline id="draft-route" coordinates={route} color={Colors.mapRoute} width={4} />
        )}
        {/*
          Puntos anónimos, sin animación: cualquier cosa con `useNativeDriver`
          dentro de un `Marker` deja de verse cuando MapLibre reconstruye sus
          hijos. Se mueven porque cambian de coordenada entre consultas, no
          porque haya una animación corriendo.
        */}
        {nearbyPoints.map((point) => (
          <Marker
            key={`nearby-${point.latitude}-${point.longitude}`}
            lngLat={toLngLat(point)}
          >
            <View style={styles.nearbyDot} />
          </Marker>
        ))}
        {markers.map((marker) => (
          <Marker
            key={`${marker.color}-${marker.coords.latitude}-${marker.coords.longitude}`}
            lngLat={toLngLat(marker.coords)}
          >
            <MapPin color={marker.color} />
          </Marker>
        ))}
      </MapView>

      {/*
        Las ondas van acá, fuera del árbol del mapa, y NO como `Marker`.
        Dentro del mapa cualquier reconciliación de los hijos hace que MapLibre
        re-adjunte la vista nativa, y la animación —que corre en el driver
        nativo— queda enganchada a una vista fuera de pantalla: sigue corriendo
        sin error, pero deja de verse. Memoizar el subárbol lo mitigaba, no lo
        resolvía. Como overlay de pantalla el problema no existe.

        A cambio, las ondas quedan fijas en el centro del área visible en vez de
        pegadas a la coordenada — que es justo lo que hace inDrive—, así que
        durante la espera la cámara se mantiene centrada en el punto de recojo.
      */}
      {pulse && (
        <View style={[styles.pulseLayer, { bottom: bottomInset }]} pointerEvents="none">
          <PulseRings color={Colors.primary} />
        </View>
      )}

      {showPin && (
        // `pointerEvents="none"` es obligatorio: si el overlay recibe toques,
        // el mapa deja de arrastrarse justo donde el usuario apunta.
        <View style={[styles.pinLayer, { bottom: bottomInset }]} pointerEvents="none">
          <Animated.View
            style={[
              styles.pin,
              {
                transform: [
                  // Sube el pin media altura para que su vértice caiga en el centro…
                  { translateY: -PIN_HEIGHT / 2 },
                  // …y lo levanta un poco más mientras el mapa se mueve.
                  { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -PIN_LIFT] }) },
                ],
              },
            ]}
          >
            <View style={[styles.pinHead, { backgroundColor: pinColor }]} />
            <View style={[styles.pinStem, { backgroundColor: pinColor }]} />
          </Animated.View>
          <View style={styles.pinAnchor} />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
  pinLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nearbyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
    opacity: 0.6,
  },
  // Mismo encuadre que `pinLayer`: el centro del área que la hoja deja libre.
  pulseLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pin: {
    alignItems: 'center',
  },
  pinHead: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 4,
    borderColor: Colors.surface,
    shadowColor: '#2D1B4E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 5,
  },
  pinStem: {
    width: 3,
    height: PIN_HEIGHT - 24,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  // Marca el punto exacto que se está eligiendo; queda fijo aunque el pin se levante.
  pinAnchor: {
    position: 'absolute',
    width: 10,
    height: 5,
    borderRadius: 5,
    backgroundColor: 'rgba(45, 27, 78, 0.25)',
  },
})
