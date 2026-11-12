import React, { useRef, useEffect, useCallback, useState } from 'react'
import { View, Text, Animated, StyleSheet, TouchableOpacity, type NativeSyntheticEvent } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import type { ViewStateChangeEvent } from '@maplibre/maplibre-react-native'
import {
  MAPS_ENABLED,
  MapFallback,
  MapView,
  Camera,
  Marker,
  MapPin,
  PackageMarker,
  FlagMarker,
  RoutePolyline,
  MAP_STYLE_URL,
  PIURA_CENTER,
  toLngLat,
  fromLngLat,
  fitCameraToArea,
  runCameraCommand,
  type CameraRef,
} from './MapViewSafe'
import { PulseRings } from './PulseRings'
import { Colors } from '../theme/colors'
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'
import type { Coordinates } from '../types'

/** Alto total del pin: cabeza + tallo + sombra. El vértice queda en el centro del mapa. */
const PIN_HEIGHT = 42
/** Cuánto se levanta el pin mientras el mapa se mueve por debajo. */
const PIN_LIFT = 10
/** Aire entre los extremos del recorrido y lo que tapa el mapa: deja ver el pin entero. */
const FIT_MARGIN = 48
/** Zoom de la espera: el barrio alrededor del punto de recojo. */
const FOCUS_ZOOM = 16

interface PinMarker {
  coords: Coordinates
  color: string
  /** `package` = punto A (recojo), `flag` = punto B (entrega). Sin él, un punto de color. */
  kind?: 'dot' | 'package' | 'flag'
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
   * Alto de lo que flota arriba (cabecera, pastilla de distancia). Solo lo usa
   * el encuadre de `fitPoints`: sin él, el punto de recojo caía bajo la tarjeta.
   */
  topInset?: number
  /**
   * El punto que el pin tiene que señalar (el elegido en el borrador). Al
   * recentrar por un cambio de la hoja, la cámara vuelve aquí.
   */
  pinTarget?: Coordinates | null
  /**
   * Punto que la cámara mantiene en el centro del área libre, sin pin (la
   * espera: las ondas se dibujan ahí). Se re-encuadra cuando cambia y cuando
   * la hoja termina de cambiar de alto.
   */
  focusPoint?: Coordinates | null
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
  /**
   * Callback cuando el mapa empieza a moverse o está moviéndose. `byUser` dice
   * si lo mueve el dedo o la propia app (recentrar, encuadrar).
   */
  onRegionIsChanging?: (byUser: boolean) => void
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
  topInset = 0,
  pinTarget = null,
  focusPoint = null,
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
  // Solo el arrastre del DEDO. `isMovingRef` también se enciende cuando la
  // cámara se mueve sola —la hoja cambia de alto y el inset reacomoda el
  // mapa—, y por eso no sirve para decidir si el encuadre puede moverla.
  const userPanningRef = useRef(false)
  const pinTargetRef = useRef(pinTarget)
  pinTargetRef.current = pinTarget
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

  /**
   * Inset con el que la cámara encuadró por última vez. Es el que usan las
   * ondas, y no el `bottomInset` de ahora.
   *
   * Cambiar el `contentInset` no mueve el mapa: la imagen se queda donde está y
   * solo cambia qué píxel llama "centro". Así que un overlay que siga a la hoja
   * se despega del punto que dice señalar en cuanto la hoja cambia de alto,
   * aunque el mapa no se haya movido ni un píxel.
   *
   * Recentrar la cámara para compensar tampoco vale: el punto se queda quieto
   * respecto a la hoja, pero se ve moverse sobre el mapa —que es justo lo que
   * no debe pasar—. La única forma de que el punto no se mueva es no tocar
   * nada: ni la cámara ni el overlay. Si la hoja sube y lo tapa, lo tapa;
   * el mapa se lee igual que en cualquier app de reparto.
   */
  const bottomInsetRef = useRef(bottomInset)
  bottomInsetRef.current = bottomInset
  const [pulseInset, setPulseInset] = useState(bottomInset)
  // El estilo se baja de la red. Sin esto, un fallo de DNS o el servidor de
  // teselas caído dejaban el mapa en blanco: el único rastro era un log en
  // consola que el usuario nunca ve, y quedaba trabado sin saber por qué.
  const [estiloFallo, setEstiloFallo] = useState(false)
  const [intento, setIntento] = useState(0)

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

  const handleRegionIsChanging = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      if (event.nativeEvent.userInteraction) userPanningRef.current = true
      animateLift(true)
      onRegionIsChanging?.(event.nativeEvent.userInteraction === true)
    },
    [animateLift, onRegionIsChanging],
  )

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      animateLift(false)
      userPanningRef.current = false
      const { center, userInteraction } = event.nativeEvent
      lastCenterRef.current = fromLngLat(center)
      // El mapa acaba de quedar quieto: el centro que reporta está en el centro
      // del área libre según el inset de ESTE momento. Ahí se plantan las ondas
      // y ahí se quedan hasta el próximo movimiento de cámara.
      setPulseInset(bottomInsetRef.current)
      onRegionDidChange?.()
      if (!userInteraction) return
      onCenterSettled?.(lastCenterRef.current)
    },
    [animateLift, onCenterSettled, onRegionDidChange],
  )

  // Re-centra la cámara cuando la hoja cambia de posición y se asienta. Sin
  // esto, el pin (que sigue a la hoja al instante) y la cámara (que solo
  // respeta el `contentInset` al animar) se desalinean y el pin "se va arriba".
  //
  // Solo con pin, o sea mientras se está eligiendo un punto: ahí el pin es la
  // herramienta, tiene que quedarse sobre la coordenada elegida cueste lo que
  // cueste. En los demás pasos el mapa no se toca — ver `pulseInset`.
  //
  // Vuelve a `pinTarget` —el punto que el borrador tiene elegido— y no al
  // último centro donde se detuvo la cámara. Al elegir una sugerencia del
  // buscador la cámara sale hacia ella justo cuando el teclado se cierra y la
  // hoja baja: el cambio de inset corta esa animación a mitad de camino, y
  // recentrar en "el último centro" la dejaba ahí. El pin quedaba a cientos de
  // metros de lo elegido y, al tocar el mapa, el recojo se iba a ese lugar con
  // el nombre del otro (pasó con "MaxiAhorro": quedó en La Merced).
  useEffect(() => {
    const delta = Math.abs(bottomInset - lastInsetRef.current)
    lastInsetRef.current = bottomInset
    if (delta < 4 || !showPin) return
    if (insetSettleTimerRef.current) clearTimeout(insetSettleTimerRef.current)
    insetSettleTimerRef.current = setTimeout(() => {
      // Si la persona está arrastrando el mapa justo ahora, no lo pisamos. Un
      // movimiento de la propia app no cuenta: es justo el que hay que terminar.
      if (userPanningRef.current) return
      const cam = camera.current
      if (!cam) return
      const target = pinTargetRef.current ?? lastCenterRef.current
      runCameraCommand(() => cam.easeTo({ center: toLngLat(target), duration: 300 }))
    }, 250)
    return () => {
      if (insetSettleTimerRef.current) clearTimeout(insetSettleTimerRef.current)
    }
  }, [bottomInset, showPin, camera])

  // Centrado de la espera. Antes lo hacía `HomeScreen` una sola vez al entrar,
  // y el cambio de alto de la hoja —que llega en ese mismo instante— cortaba
  // la animación: la cámara se quedaba con el encuadre de la ruta y las ondas,
  // que van fijas al centro, caían lejos del punto de recojo (sobre el mar).
  // Se rehace al asentarse la hoja, igual que el encuadre de la ruta.
  const focusKey = focusPoint ? `${focusPoint.latitude},${focusPoint.longitude}` : ''
  const focusRef = useRef(focusPoint)
  focusRef.current = focusPoint
  useEffect(() => {
    if (!focusRef.current) return
    const timer = setTimeout(() => {
      const target = focusRef.current
      const cam = camera.current
      if (!target || !cam) return
      runCameraCommand(() => cam.easeTo({ center: toLngLat(target), zoom: FOCUS_ZOOM, duration: 500 }))
    }, 200)
    return () => clearTimeout(timer)
  }, [focusKey, bottomInset, camera])

  // Encuadre del recorrido. Se rehace cuando cambian los puntos Y cuando
  // cambia lo que tapa el mapa: la hoja nace con un alto supuesto y se mide
  // después, y si el encuadre no la sigue, los extremos quedan debajo de ella o
  // de la cabecera. El retardo junta los varios `onLayout` de una transición en
  // un solo movimiento de cámara.
  const fitKey = fitPoints.map((p) => `${p.latitude},${p.longitude}`).join('|')
  const fitPointsRef = useRef(fitPoints)
  fitPointsRef.current = fitPoints
  const viewportRef = useRef({ width: 0, height: 0 })
  const [viewportKey, setViewportKey] = useState('0x0')
  useEffect(() => {
    if (fitPointsRef.current.length === 0) return
    const timer = setTimeout(() => {
      // Saltarlo cuando el mapa "se mueve" a secas lo perdía justo al entrar al
      // paso: el cambio de hoja reacomoda la cámara en ese mismo instante.
      if (userPanningRef.current) return
      fitCameraToArea(
        camera.current,
        fitPointsRef.current,
        viewportRef.current,
        { top: topInset, bottom: bottomInset },
        bottomInset,
        FIT_MARGIN,
      )
    }, 200)
    return () => clearTimeout(timer)
  }, [fitKey, bottomInset, topInset, viewportKey, camera])

  if (!MAPS_ENABLED) {
    return <MapFallback style={[styles.map, style]} />
  }

  const reintentar = () => {
    setEstiloFallo(false)
    setIntento((n) => n + 1)
  }

  return (
    <View
      style={[styles.map, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        viewportRef.current = { width, height }
        setViewportKey(`${Math.round(width)}x${Math.round(height)}`)
      }}
    >
      <MapView
        // `intento` fuerza a MapLibre a montar un mapa nuevo al reintentar:
        // sin cambiar la clave reusa el que ya falló y no vuelve a pedir el
        // estilo.
        key={intento}
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        onDidFailLoadingMap={() => setEstiloFallo(true)}
        onDidFinishLoadingStyle={() => setEstiloFallo(false)}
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
            key={`${marker.kind ?? 'dot'}-${marker.color}-${marker.coords.latitude}-${marker.coords.longitude}`}
            lngLat={toLngLat(marker.coords)}
            // El paquete y la bandera tienen punta: la punta es la coordenada.
            anchor={marker.kind === 'package' || marker.kind === 'flag' ? 'bottom' : 'center'}
          >
            {marker.kind === 'package' ? (
              <PackageMarker />
            ) : marker.kind === 'flag' ? (
              <FlagMarker />
            ) : (
              <MapPin color={marker.color} />
            )}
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

        A cambio hay que sostenerlas sobre la coordenada a mano: van al centro
        del área que dejaba libre la hoja en el último encuadre (`pulseInset`),
        no de la que hay ahora. Durante la espera el mapa está bloqueado, así
        que ese punto sigue siendo el de recojo por mucho que la hoja suba.
      */}
      {pulse && (
        <View style={[styles.pulseLayer, { bottom: pulseInset }]} pointerEvents="none">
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
            <View style={[styles.pinHead, { backgroundColor: pinColor }]}>
              <View style={styles.pinInnerDot} />
            </View>
            <View style={[styles.pinStem, { backgroundColor: pinColor }]} />
          </Animated.View>
          <View style={styles.pinAnchor} />
        </View>
      )}

      {estiloFallo && (
        <View style={styles.fallo}>
          <Ionicons name="cloud-offline-outline" size={32} color={Colors.textSecondary} />
          <Text style={styles.falloTitulo}>No pudimos cargar el mapa</Text>
          <Text style={styles.falloTexto}>
            Revisa tu conexión. El mapa se baja de internet la primera vez.
          </Text>
          <TouchableOpacity
            style={styles.falloBoton}
            onPress={reintentar}
            accessibilityRole="button"
            accessibilityLabel="Reintentar cargar el mapa"
          >
            <Text style={styles.falloBotonTexto}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fallo: {
    // En RN 0.85 es `absoluteFill`: `absoluteFillObject` no existe.
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    backgroundColor: Colors.background,
  },
  falloTitulo: {
    ...typography.bodyBold,
    textAlign: 'center',
  },
  falloTexto: {
    ...typography.small,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  falloBoton: {
    marginTop: spacing.sm,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm + 4,
    ...clayShadow,
  },
  falloBotonTexto: {
    ...typography.bodyBold,
    color: Colors.white,
  },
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
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3.5,
    borderColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 6,
  },
  pinInnerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.white,
  },
  pinStem: {
    width: 3.5,
    height: PIN_HEIGHT - 26,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  // Marca el punto exacto que se está eligiendo; queda fijo aunque el pin se levante.
  pinAnchor: {
    position: 'absolute',
    width: 14,
    height: 6,
    borderRadius: 7,
    backgroundColor: Colors.shadow,
  },
})
