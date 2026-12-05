import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useSplashStore } from '../../store/splashStore'
import { useFuncionesStore } from '../../store/funcionesStore'
import { formatDistance, formatDuration } from '../../utils'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
  Animated,
} from 'react-native'
import Reanimated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import BottomSheet, {
  BottomSheetView,
  BottomSheetTextInput,
} from '@gorhom/bottom-sheet'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { CenterPinMap } from '../../components/CenterPinMap'
import { AutocompleteInput } from '../../components/AutocompleteInput'
import { ErrandExtrasSheet } from '../../components/ErrandExtrasSheet'
import { OfertasArriba } from '../../components/OfertasArriba'
import { confirmar } from '../../store/dialogoStore'
import { ErrandSummarySheet } from '../../components/ErrandSummarySheet'
import { PriceOfferSheet } from '../../components/PriceOfferSheet'
import { SearchingSheet } from '../../components/SearchingSheet'
import {
  MAPS_ENABLED,
  toLngLat,
  runCameraCommand,
  type CameraRef,
} from '../../components/MapViewSafe'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { MIN_MOVE_METERS, useReverseGeocode } from '../../hooks/useReverseGeocode'
import { useRoutePreview } from '../../hooks/useRoutePreview'
import { isValidPeruPhone } from '../../config/errandDetails'
import { dentroDeZonaServicio, MENSAJE_FUERA_DE_ZONA } from '../../config/geo'
import { useErrandDraftStore, MAX_MANDADOS_VIVOS } from '../../store/errandDraftStore'
import { useOrderStore, selectTrackableOrder, selectMandadosEnCurso, isTrackable } from '../../store/orderStore'
import { useShallow } from 'zustand/react/shallow'
import { MandadosEnCursoBanner, MandadosEnCursoSheet } from '../../components/MandadosEnCurso'
import { useChatStore } from '../../store/chatStore'
import { notify } from '../../store/feedbackStore'
import { haversineMeters } from '../../services/maps'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { secondsLeft } from '../../config/bids'
import { ActiveOrderBanner } from '../../components/ActiveOrderBanner'
import { orderService, bidService } from '../../services'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { useSearchInsights } from '../../hooks/useSearchInsights'
import { useOrderBids } from '../../hooks/useOrderBids'
import { useTarifaSugerida } from '../../hooks/useTarifaSugerida'
import { useSilenciarOfertas } from '../../hooks/useSilenciarOfertas'
import { useNavigation, CommonActions } from '@react-navigation/native'
import { UserAvatar } from '../../components/UserAvatar'
import { useAuthStore } from '../../store/authStore'
import { Colors } from '../../theme/colors'
import { clay, typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import type { Coordinates, Order } from '../../types'

// Posiciones de reposo de la hoja. La baja deja el mapa casi entero a la
// vista para colocar el pin; un solo punto fijo evita arrastres innecesarios.
const PICKING_SNAP_POINTS = ['35%']
// Resumen, extras y precio comparten alturas; cada paso monta su propia hoja
// para que el índice inicial corresponda a sus posiciones ya configuradas.
const DETAILS_SNAP_POINTS = ['48%', '88%']
// La espera permite ver el mapa, el contenido o la hoja expandida.
const SEARCHING_SNAP_POINTS = ['24%', '42%', '88%']
/**
 * 2026-11-09. Posición mínima de la espera: el título y una línea a la vista,
 * para que la hoja deje libre el mapa y las ofertas que entran por arriba, y se
 * pueda volver a subir con el mismo dedo.
 */
const SEARCHING_PEEK = 0.24
/** Índice de cada posición de la espera dentro de sus snap points. */
const SEARCHING_IDX_PEEK = 0
const SEARCHING_IDX_CONTENIDO = 1
/** Preferencia del teléfono: elegir solo la primera oferta al precio publicado. */
const AUTO_ACEPTAR_KEY = 'auto-aceptar-precio'
/**
 * 2026-11-09. La espera abre la hoja a la altura de su contenido (búsqueda,
 * direcciones, tarifa y "Cancelar"), medido, entre estos dos topes. Con el 42 %
 * fijo, el botón de confirmar la tarifa quedaba pegado al borde —justo donde
 * Android pone sus tres botones— y "Cancelar mandado" fuera de la vista.
 */
const SEARCHING_MIN = 0.42
const SEARCHING_MAX = 0.85
/** El asa de la hoja, por encima del contenido. */
const SHEET_HANDLE_H = 24
/** Referencia estable para "sin recorrido": un `[]` nuevo en cada render redibujaría la capa. */
const NO_ROUTE: Coordinates[] = []

const STEP_COPY = {
  pickup: {
    title: '¿Dónde recogemos?',
    subtitle: 'Mueve el mapa hasta el punto de recojo',
    cta: 'Confirmar punto de recojo',
    icon: 'cube-outline' as const,
    color: Colors.mapStore,
  },
  delivery: {
    title: '¿Dónde lo entregamos?',
    subtitle: 'Mueve el mapa hasta el punto de entrega',
    cta: 'Confirmar punto de entrega',
    icon: 'home-outline' as const,
    color: Colors.mapDelivery,
  },
  details: {
    title: 'Detalles del mandado',
    subtitle: 'Cuéntanos qué recoger y cuánto pagas',
    cta: '',
    icon: 'receipt-outline' as const,
    color: Colors.primary,
  },
  extras: {
    title: 'Detalles de la entrega',
    subtitle: 'A quién se entrega, qué lleva y hasta dónde sube',
    cta: '',
    icon: 'options-outline' as const,
    color: Colors.primary,
  },
  price: {
    title: '¿Cuánto ofreces?',
    subtitle: 'Los repartidores verán tu oferta y pueden proponer otra',
    cta: '',
    icon: 'cash-outline' as const,
    color: Colors.primary,
  },
  searching: {
    title: 'Buscando repartidor',
    subtitle: 'Te avisamos apenas alguien tome tu mandado',
    cta: '',
    icon: 'radio-outline' as const,
    color: Colors.primary,
  },
}

export const HomeScreen = () => {
  const step = useErrandDraftStore((s) => s.step)
  const pickupAddress = useErrandDraftStore((s) => s.pickupAddress)
  const pickupCoords = useErrandDraftStore((s) => s.pickupCoords)
  const deliveryAddress = useErrandDraftStore((s) => s.deliveryAddress)
  const deliveryCoords = useErrandDraftStore((s) => s.deliveryCoords)
  const routeKm = useErrandDraftStore((s) => s.routeKm)

  const setStep = useErrandDraftStore((s) => s.setStep)
  const setPickup = useErrandDraftStore((s) => s.setPickup)
  const setDelivery = useErrandDraftStore((s) => s.setDelivery)
  const fee = useErrandDraftStore((s) => s.fee)
  const setFee = useErrandDraftStore((s) => s.setFee)
  const searchingOrderId = useErrandDraftStore((s) => s.searchingOrderId)
  const searchingStartedAt = useErrandDraftStore((s) => s.searchingStartedAt)

  const updateDeliveryFee = useOrderStore((s) => s.updateDeliveryFee)
  const updateOrderStatus = useOrderStore((s) => s.updateOrderStatus)
  const navigation = useNavigation<any>()
  const user = useAuthStore((s) => s.user)

  const { isLoading, createOrder } = useOrderStore()

  const insets = useSafeAreaInsets()
  const { location, isReal, refresh } = useDeviceLocation()
  const cameraRef = useRef<CameraRef>(null)
  const splashVisible = useSplashStore((st) => st.visible)
  const sheetRef = useRef<BottomSheet>(null)
  const seededRef = useRef(false)
  /** Dónde se sembró el recojo, para moverlo cuando llegue el GPS si nadie lo tocó. */
  const seededAtRef = useRef<Coordinates | null>(null)
  /**
   * 2026-12-05. La persona está escribiendo la dirección a mano. Mientras sea
   * así, el texto es suyo: ni la geocodificación inversa ni el "devolver la
   * dirección conocida" lo pisan. Antes, al borrar el campo entero, volvía la
   * dirección del pin y no había forma de escribir otra. Vuelve a `false`
   * cuando el punto cambia por otra vía (mapa, sugerencia, mi ubicación).
   */
  const escribiendoRef = useRef(false)
  const [sheetHeight, setSheetHeight] = useState(260)
  // Alto de la cabecera flotante: el encuadre del recorrido la descuenta.
  const [topOverlayHeight, setTopOverlayHeight] = useState(0)
  const [containerHeight, setContainerHeight] = useState(0)
  const sheetPosition = useSharedValue(0)
  // La ventana del scroll debe seguir a la hoja también durante el arrastre
  // y los cambios del teclado, no solo cuando termina un snap.
  const scrollViewportStyle = useAnimatedStyle(() => ({
    height: Math.max(0, containerHeight - sheetPosition.value - SHEET_HANDLE_H),
    flexGrow: 0,
  }), [containerHeight])

  const [isMapMoving, setIsMapMoving] = useState(false)
  const fadeAnim = useRef(new Animated.Value(1)).current

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: isMapMoving ? 0 : 1,
      duration: 150,
      useNativeDriver: true,
    }).start()
  }, [isMapMoving, fadeAnim])

  // Swipe horizontal en la hoja inferior → navegar entre tabs.
  // El mapa captura pan horizontal, así que el conflicto no existe:
  // la hoja solo recibe toques que NO están sobre el mapa.
  const TAB_ORDER = ['Home', 'MyErrands', 'Profile'] as const
  const goToAdjacentTab = useCallback(
    (dir: 'left' | 'right') => {
      const idx = TAB_ORDER.indexOf('Home')
      const next = dir === 'right' ? idx + 1 : idx - 1
      if (next >= 0 && next < TAB_ORDER.length) navigation.navigate(TAB_ORDER[next])
    },
    [navigation],
  )
  // 2026-11-30: el aviso de Courier solo sale si el admin lo tiene abierto.
  const courierEnabled = useFuncionesStore((st) => st.courierEnabled)
  const handleGoToCourier = useCallback(() => {
    navigation.dispatch(CommonActions.navigate({ name: 'CourierModule' }))
  }, [navigation])
  const sheetSwipe = useMemo(
    () =>
      Gesture.Pan()
        // `runOnJS`: con Reanimated instalado, RNGH convierte los callbacks en
        // worklets y los corre en el hilo de UI. `goToAdjacentTab` navega, que
        // es trabajo del hilo de JS.
        .runOnJS(true)
        // Horizontal manda a partir de 25 px; a los 15 px verticales esto se
        // rinde y el gesto queda para la hoja o para el scroll de su contenido.
        .activeOffsetX([-25, 25])
        .failOffsetY([-15, 15])
        .onEnd((e) => {
          if (e.translationX < -50 || e.velocityX < -500) goToAdjacentTab('right')
          else if (e.translationX > 50 || e.velocityX > 500) goToAdjacentTab('left')
        }),
    [goToAdjacentTab],
  )

  // El mandado en curso, para ofrecer la vuelta a su seguimiento: sin pestaña
  // propia, este aviso y la lista de "Mis Mandados" son los dos caminos.
  const trackableOrder = useOrderStore(selectTrackableOrder)
  const unreadForTrackable = useChatStore((s) =>
    trackableOrder ? (s.unreadByOrder[trackableOrder.id] ?? 0) : 0,
  )
  // 2026-11-12: un cliente puede tener varios mandados vivos (hasta
  // `MAX_MANDADOS_VIVOS`). Sin el que se está mirando en la espera.
  const mandadosEnCurso = useOrderStore(useShallow(selectMandadosEnCurso))
  const unreadByOrder = useChatStore((s) => s.unreadByOrder)
  const [verMandados, setVerMandados] = useState(false)

  const isSearching = step === 'searching'
  // El tope lo cuenta el servidor sin `DELIVERED` (ya llegó, falta confirmar).
  const vivosParaTope = mandadosEnCurso.filter((o) => o.status !== 'DELIVERED').length
  const puedePedirOtro = vivosParaTope < MAX_MANDADOS_VIVOS
  // `extras` y `price` son hojas hijas de `details`: el mapa se comporta igual
  const isDetails = step === 'details' || step === 'extras' || step === 'price'
  const isPicking = !isDetails && !isSearching

  // Al arrastrar el mapa, la tarjeta de arriba se desvanece para no tapar el
  // punto que se está eligiendo. Y la hoja se va con ella: desvanecer solo su
  // CONTENIDO dejaba el panel blanco ocupando media pantalla, se veía igual de
  // tapado, solo que vacío.
  //
  // Se mueve la hoja entera con su propia animación —`close` y `snapToIndex`—
  // en vez de envolverla en un `Animated.View`, porque el `BottomSheet` maneja
  // su posición internamente y animarlo por fuera lo desincroniza.
  //
  // Solo en los pasos de elegir punto: en los demás el mapa no se arrastra.
  useEffect(() => {
    if (!isPicking) return
    if (isMapMoving) sheetRef.current?.close()
    else sheetRef.current?.snapToIndex(0)
  }, [isMapMoving, isPicking])

  const activeCoords = step === 'delivery' ? deliveryCoords : pickupCoords
  const activeAddress = step === 'delivery' ? deliveryAddress : pickupAddress

  // Solo geocodificamos al revés mientras se está eligiendo un punto: en el
  // paso de detalles el mapa ya no se mueve y sería un request de más.
  const { address: resolvedAddress, addressFor, isResolving } = useReverseGeocode(isPicking ? activeCoords : null)

  // OSRM solo se consulta al final, con los dos puntos fijos — no en cada
  // arrastre (el demo server admite ~1 req/s).
  const showsRoute = isDetails || step === 'searching'
  const { route, info } = useRoutePreview(
    showsRoute ? pickupCoords : null,
    showsRoute ? deliveryCoords : null,
  )

  // Ciclo 70: con los dos puntos puestos, el servidor dice cuánto debería
  // costar. La hoja de precio arranca en ese número y el badge lo explica.
  //
  // Ciclo 73: va DESPUÉS de `useRoutePreview` porque le pasa su distancia. La
  // línea recta por un factor se queda corta en Paita —el puerto y los cerros
  // obligan a rodeos—, y el servidor la acota igual antes de usarla.
  useTarifaSugerida(pickupCoords, deliveryCoords, info?.distanceMeters)

  const moveCameraTo = useCallback((coords: Coordinates) => {
    const camera = cameraRef.current
    if (!camera) return
    runCameraCommand(() => camera.easeTo({ center: toLngLat(coords), zoom: 16, duration: 500 }))
  }, [])

  // Arranque estilo inDrive: al abrir, el punto de recojo ya está donde el
  // usuario está parado, con su dirección resuelta, sin tocar nada.
  useEffect(() => {
    if (!location || seededRef.current) return
    seededRef.current = true
    if (useErrandDraftStore.getState().pickupCoords) return
    seededAtRef.current = location
    escribiendoRef.current = false
    setPickup('', location)
    moveCameraTo(location)
  }, [location, setPickup, moveCameraTo])

  // 2026-11-15. La primera ubicación puede ser la última conocida del sistema
  // (hasta 5 min) o la guardada de la sesión anterior. Cuando llega el fix
  // fresco, el recojo se mueve a él, salvo que la persona ya haya movido el pin.
  useEffect(() => {
    const sembrado = seededAtRef.current
    if (!location || !isReal || !sembrado) return
    const draft = useErrandDraftStore.getState()
    if (draft.step !== 'pickup' || !draft.pickupCoords) return
    if (haversineMeters(draft.pickupCoords, sembrado) >= MIN_MOVE_METERS) {
      seededAtRef.current = null
      return
    }
    if (haversineMeters(location, sembrado) < MIN_MOVE_METERS) return
    if (escribiendoRef.current) return
    seededAtRef.current = location
    setPickup('', location)
    moveCameraTo(location)
  }, [location, isReal, setPickup, moveCameraTo])

  // Mapa → texto. Leemos el borrador con getState() para no reaccionar a
  // nuestro propio cambio de dirección.
  //
  // 2026-11-17. La dirección se escribe en el punto para el que se PIDIÓ
  // (`addressFor`), no en el paso en que llega. Nominatim tarda: si la persona
  // confirmaba o volvía atrás con la respuesta en vuelo, la dirección de un
  // punto terminaba escrita en el otro.
  useEffect(() => {
    if (!resolvedAddress || escribiendoRef.current) return
    const draft = useErrandDraftStore.getState()
    const cerca = (c: Coordinates | null) =>
      !addressFor || (c != null && haversineMeters(addressFor, c) < MIN_MOVE_METERS)
    if (draft.step === 'pickup' && cerca(draft.pickupCoords)) {
      setPickup(resolvedAddress, draft.pickupCoords)
    } else if (draft.step === 'delivery' && cerca(draft.deliveryCoords)) {
      setDelivery(resolvedAddress, draft.deliveryCoords)
    }
  }, [resolvedAddress, addressFor, setPickup, setDelivery])

  // 2026-11-15. "Centrar en mi ubicación" (y el arranque) borran la dirección
  // y ponen las coordenadas del GPS. Si son las del punto que ya estaba
  // resuelto —volver a tocar el botón estando ahí—, el geocodificador no se
  // dispara (mismo punto) y el campo quedaba vacío con "Confirmar" apagado,
  // con el pin sobre la calle. Se devuelve la dirección que ya se conocía.
  useEffect(() => {
    if (!isPicking || activeAddress || !resolvedAddress || !addressFor || !activeCoords) return
    // Lo vació la persona para escribir otra dirección: no se lo devolvemos.
    if (escribiendoRef.current) return
    if (haversineMeters(addressFor, activeCoords) >= MIN_MOVE_METERS) return
    if (step === 'delivery') setDelivery(resolvedAddress, activeCoords)
    else setPickup(resolvedAddress, activeCoords)
  }, [isPicking, activeAddress, activeCoords, resolvedAddress, addressFor, step, setPickup, setDelivery])

  const handleCenterSettled = useCallback((coords: Coordinates) => {
    const draft = useErrandDraftStore.getState()
    // Arrastrar el mapa es elegir otro punto: el texto vuelve a ser el del pin.
    // Un reacomodo de la cámara (la hoja que sube con el teclado) no cuenta.
    const actual = draft.step === 'delivery' ? draft.deliveryCoords : draft.pickupCoords
    if (!actual || haversineMeters(actual, coords) >= MIN_MOVE_METERS) {
      escribiendoRef.current = false
    }
    if (draft.step === 'pickup') {
      setPickup(draft.pickupAddress, coords)
    } else if (draft.step === 'delivery') {
      setDelivery(draft.deliveryAddress, coords)
    }
  }, [setPickup, setDelivery])

  // Texto → mapa. El autocompletado ya trae coordenadas, así que no hay que
  // geocodificar de nuevo.
  const handleSelectSuggestion = useCallback((address: string, coords: Coordinates) => {
    escribiendoRef.current = false
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(address, coords)
    } else {
      setDelivery(address, coords)
    }
    moveCameraTo(coords)
  }, [setPickup, setDelivery, moveCameraTo])

  const handleChangeText = useCallback((text: string) => {
    escribiendoRef.current = true
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(text, draft.pickupCoords)
    } else {
      setDelivery(text, draft.deliveryCoords)
    }
  }, [setPickup, setDelivery])

  // Al entrar en la espera, la cámara vuelve al punto de recojo: lo hace
  // `CenterPinMap` con `focusPoint`, que lo vuelve a centrar cuando la hoja
  // termina de cambiar de alto. Venía de encuadrar el recorrido entero y las
  // ondas son un overlay fijo en el centro del área libre: sin esto caían en
  // cualquier lugar menos sobre el punto de recojo.

  // El teclado se cierra al cambiar de hoja. Si venías escribiendo la
  // descripción y tocabas "Detalles de la solicitud", el teclado seguía abierto
  // sobre la hoja nueva y la tapaba entera: la hoja cambia de contenido sin
  // desmontar nada, así que nada le quitaba el foco al campo anterior.
  const handleOpenExtras = useCallback(() => {
    Keyboard.dismiss()
    setStep('extras')
  }, [setStep])

  const handleOpenPrice = useCallback(() => {
    Keyboard.dismiss()
    setStep('price')
  }, [setStep])

  const [isLocating, setIsLocating] = useState(false)

  const handleLocateMe = useCallback(async () => {
    if (isLocating) return
    setIsLocating(true)
    try {
      const coords = await refresh()
      escribiendoRef.current = false
      const draft = useErrandDraftStore.getState()
      if (draft.step === 'pickup') {
        setPickup('', coords)
      } else if (draft.step === 'delivery') {
        setDelivery('', coords)
      }
      moveCameraTo(coords)
    } finally {
      setIsLocating(false)
    }
  }, [refresh, isLocating, setPickup, setDelivery, moveCameraTo])

  const handleConfirm = useCallback(() => {
    // Cambia de paso: el campo pasa a ser del otro punto.
    escribiendoRef.current = false
    const draft = useErrandDraftStore.getState()
    // 2026-11-17. Causa de "Falta el punto de recojo": el botón se habilita con
    // el último render, pero el handler lee el store, que pudo cambiar en medio
    // (el GPS fresco mueve el recojo y borra su dirección hasta resolverla). Un
    // toque en ese instante pasaba a la entrega con el recojo vacío, y fuera de
    // su paso nadie vuelve a resolverlo: el aviso salía recién al pedir.
    const actual = draft.step === 'pickup' ? draft.pickupAddress : draft.deliveryAddress
    const coords = draft.step === 'pickup' ? draft.pickupCoords : draft.deliveryCoords
    if (!actual.trim() || !coords) return
    if (draft.step === 'pickup') {
      // La cámara no se mueve al cambiar de paso, así que la entrega arranca
      // sobre el mismo punto — y con su misma dirección, que ya resolvimos.
      setDelivery(draft.pickupAddress, draft.pickupCoords)
      setStep('delivery')
    } else if (draft.step === 'delivery') {
      if (
        draft.pickupCoords && draft.deliveryCoords &&
        haversineMeters(draft.pickupCoords, draft.deliveryCoords) < 30
      ) {
        notify.warning('Elige otro punto', 'El recojo y la entrega no pueden ser el mismo lugar. Mueve el pin B antes de continuar.')
        return
      }
      setStep('details')
    }
  }, [setStep, setDelivery])

  // Al retroceder hay que devolver la cámara al punto de ese paso: si no, el
  // pin aparecería sobre un lugar distinto al que dice el campo.
  const handleBack = useCallback(() => {
    // Cambia de paso: el campo pasa a ser del otro punto.
    escribiendoRef.current = false
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'extras') {
      // La cámara no se movió al abrir los extras: no hay que devolverla. El
      // teclado sí, por lo mismo que al entrar: la hoja de vuelta es más corta
      // y el teclado abierto le tapaba el botón de pedir.
      Keyboard.dismiss()
      setStep('details')
    } else if (draft.step === 'price') {
      Keyboard.dismiss()
      setStep('details')
    } else if (draft.step === 'details') {
      setStep('delivery')
      if (draft.deliveryCoords) moveCameraTo(draft.deliveryCoords)
    } else if (draft.step === 'delivery') {
      setStep('pickup')
      if (draft.pickupCoords) moveCameraTo(draft.pickupCoords)
    }
  }, [setStep, moveCameraTo])

  // ── Espera en el mapa (paso `searching`) ──
  //
  // El pedido ya existe; acá solo se espera a que alguien lo tome. El aviso
  // llega por socket: `POST /orders/:id/accept` emite `order:status` a la room
  // del pedido. El push no sirve como único canal — no llega con la app en
  // primer plano ni en el simulador.
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [searchBusy, setSearchBusy] = useState(false)

  // Repartidores cerca y recomendación de tarifa, ambos del servidor.
  const { nearbyPoints, nearbyCount, suggestion } = useSearchInsights(
    searchingOrderId,
    isSearching,
  )

  // El inicio viene del store persistido, no de cuando se montó la pantalla:
  // si la app se cerró durante la espera, el cronómetro sigue contando desde
  // que se creó el mandado en vez de reiniciarse en cero.
  useEffect(() => {
    if (!isSearching || !searchingStartedAt) {
      setElapsedSeconds(0)
      return
    }
    const tick = () =>
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - searchingStartedAt) / 1000)))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [isSearching, searchingStartedAt])

  const locationRef = useRef(location)
  locationRef.current = location

  const leaveSearching = useCallback(() => {
    // El borrador se limpia recién acá: durante la espera lo necesitábamos
    // para dibujar los puntos y el recorrido.
    useErrandDraftStore.getState().reset()
    // Y vuelve a empezar como al abrir la app: el recojo donde está la
    // persona, con su dirección. Sin esto, tras cancelar el pin quedaba sin
    // punto ni dirección y "Confirmar" apagado hasta arrastrar el mapa: el
    // sembrado de arriba corre una sola vez por sesión.
    const aqui = locationRef.current
    escribiendoRef.current = false
    if (aqui) {
      setPickup('', aqui)
      moveCameraTo(aqui)
    }
  }, [setPickup, moveCameraTo])

  /**
   * 2026-11-12: armar otro mandado sin cancelar este. El que espera sigue
   * buscando repartidor en el servidor; sus ofertas llegan igual por la hoja
   * global (`OfertaEntranteSheet`), y se vuelve a su espera desde el aviso de
   * "mandados en curso".
   */
  const handlePedirOtro = useCallback(() => {
    leaveSearching()
    notify.info('Tu mandado sigue buscando repartidor', 'Te avisamos cuando lleguen ofertas. Ya puedes armar otro.')
  }, [leaveSearching])

  /** Elegir un mandado de la lista: el que busca vuelve a su espera; el resto, a su seguimiento. */
  const abrirMandado = useCallback(
    (order: Order) => {
      setVerMandados(false)
      if (order.status === 'PENDING_ASSIGNMENT') {
        useErrandDraftStore.getState().retomarEspera(order)
        if (order.pickupLat != null && order.pickupLng != null) {
          moveCameraTo({ latitude: Number(order.pickupLat), longitude: Number(order.pickupLng) })
        }
        return
      }
      navigation.navigate('Tracking', { orderId: order.id })
    },
    [moveCameraTo, navigation],
  )

  /**
   * Ya hay repartidor: sale de la espera y abre el seguimiento.
   *
   * Antes de navegar hay que dejar el pedido al día en el store, porque nadie
   * más lo hacía: se quedaba en `PENDING_ASSIGNMENT` y sin `driverId` hasta el
   * próximo `fetchOrders`. Con eso, la pestaña de Seguimiento —que aparece solo
   * si hay algo que seguir— se esfumaba en cuanto salías de ella, aunque el
   * mandado ya tuviera repartidor, y el mapa arrancaba sin la última posición
   * conocida.
   *
   * Si el refresco falla se navega igual con el estado aplicado a mano: lo que
   * no puede pasar es quedarse girando en la espera de un mandado ya aceptado.
   */
  const handleDriverFound = useCallback(
    (order?: Order) => {
      const orderId = order?.id ?? searchingOrderId ?? undefined
      leaveSearching()

      if (order) {
        useOrderStore.getState().setActiveOrder(order)
        navigation.navigate('Tracking', { orderId })
        return
      }

      if (!orderId) return
      orderService
        .getById(orderId)
        .then((fresh) => useOrderStore.getState().setActiveOrder(fresh))
        .catch(() => useOrderStore.getState().applyRemoteStatus(orderId, 'ASSIGNED'))
        .finally(() => navigation.navigate('Tracking', { orderId }))
    },
    [leaveSearching, navigation, searchingOrderId],
  )

  const { isConnected } = useTrackingSocket({
    orderId: searchingOrderId ?? undefined,
    enabled: isSearching && !!searchingOrderId,
    onOrderStatus: (status) => {
      // Cualquier estado distinto de la espera significa que ya hay repartidor.
      if (status && status !== 'PENDING_ASSIGNMENT') handleDriverFound()
    },
    // Cancelado desde otro lado (o expirado): volver al inicio, no dejar la
    // pantalla girando sobre un pedido que ya no existe.
    onOrderDeleted: () => leaveSearching(),
  })

  // Red de seguridad para todo lo que el socket no puede contar:
  //
  //   · Aceptaron con la app en segundo plano o sin señal — el evento no llegó
  //     a nadie y la espera se quedaría girando para siempre.
  //   · La app se cerró durante la espera. El borrador se rehidrata desde
  //     AsyncStorage, pero lo guardado no es la fuente de verdad: el mandado
  //     pudo haberse aceptado, entregado o cancelado mientras tanto.
  //
  // Corre al entrar en la espera y otra vez en cada (re)conexión.
  useEffect(() => {
    if (!isSearching || !searchingOrderId) return
    let cancelled = false
    orderService
      .getById(searchingOrderId)
      .then((order) => {
        if (cancelled) return
        if (order.status === 'CANCELLED') leaveSearching()
        // Ya lo tenemos entero: se lo pasamos para ahorrarle el refresco.
        else if (order.status !== 'PENDING_ASSIGNMENT') handleDriverFound(order)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // 404: cancelado y borrado del servidor. Cualquier otro error (red,
        // 5xx) no dice nada del pedido — el socket sigue siendo el canal
        // principal, así que se deja la espera como está.
        const status = (err as { status?: number } | null)?.status
        if (status === 404) leaveSearching()
      })
    return () => {
      cancelled = true
    }
  }, [isSearching, searchingOrderId, isConnected, handleDriverFound, leaveSearching])

  const handleRaiseFee = useCallback(
    async (nextFee: number) => {
      if (!searchingOrderId) return
      setSearchBusy(true)
      const ok = await updateDeliveryFee(searchingOrderId, nextFee)
      if (ok) {
        setFee(nextFee)
        setSearchBusy(false)
        return
      }
      setSearchBusy(false)
      // El raise falló. Puede ser el servidor — la tarifa mínima — o que el
      // mandado ya tenga repartidor y la espera siga girando sin saberlo (el
      // socket no llegó, o lo eligieron en otro dispositivo). En ese caso hay
      // que salir de la espera, no dejar el botón "Subir" clavado sobre un
      // pedido ya asignado.
      orderService
        .getById(searchingOrderId)
        .then((fresh) => {
          if (fresh.status !== 'PENDING_ASSIGNMENT') handleDriverFound(fresh)
        })
        .catch(() => leaveSearching())
    },
    [searchingOrderId, updateDeliveryFee, setFee, handleDriverFound, leaveSearching],
  )

  // ── Ofertas recibidas (ciclo 27) ──
  //
  // La espera deja de ser pasiva: en vez de que el primer repartidor que toque
  // el botón se lleve el mandado, acá se eligen.
  const { bids, choose } = useOrderBids(searchingOrderId, isSearching)
  // 2026-11-09: "Rechazar" la saca de la pantalla al toque y avisa al
  // servidor, que se lo dice al repartidor en el acto.
  const [rechazadas, setRechazadas] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    setRechazadas(new Set())
  }, [searchingOrderId])
  const bidsVisibles = useMemo(() => bids.filter((b) => !rechazadas.has(b.id)), [bids, rechazadas])
  const rechazarOferta = useCallback(
    (bidId: string) => {
      setRechazadas((prev) => new Set(prev).add(bidId))
      if (searchingOrderId) {
        bidService.reject(searchingOrderId, bidId).catch(() => {
          setRechazadas((prev) => {
            const next = new Set(prev)
            next.delete(bidId)
            return next
          })
          notify.warning('No se pudo rechazar la oferta', 'Revisa tu conexión e inténtalo de nuevo.')
        })
      }
    },
    [searchingOrderId],
  )
  // Mientras la hoja de búsqueda está arriba, las ofertas ya se ven ahí.
  useSilenciarOfertas(searchingOrderId, isSearching)
  const [chooseError, setChooseError] = useState<string | null>(null)

  const handleChooseBid = useCallback(
    async (bidId: string) => {
      setSearchBusy(true)
      const result = await choose(bidId)
      setSearchBusy(false)
      if (result.ok) {
        setChooseError(null)
        // La respuesta del servidor ya es la confirmación: esperar al
        // `order:status` del socket dejaría la espera girando sobre un mandado
        // ya asignado si ese evento no llega. Si llega igual, `handleDriverFound`
        // navega al mismo destino con los mismos parámetros y no apila nada.
        handleDriverFound()
        return
      }
      setChooseError(result.message)
    },
    [choose, handleDriverFound],
  )

  // ── Aceptar automáticamente (2026-11-09) ──
  // Preferencia de este teléfono: si está prendida, la primera oferta que acepta
  // el precio publicado se elige sola. Las que piden más siguen esperando a que
  // el cliente decida. Corre mientras la app está abierta (aquí llegan las
  // ofertas en vivo); con la app cerrada no hay quién elija.
  const [autoAceptar, setAutoAceptar] = useState(false)
  useEffect(() => {
    AsyncStorage.getItem(AUTO_ACEPTAR_KEY)
      .then((v) => setAutoAceptar(v === '1'))
      .catch(() => {})
  }, [])
  const cambiarAutoAceptar = useCallback((valor: boolean) => {
    setAutoAceptar(valor)
    AsyncStorage.setItem(AUTO_ACEPTAR_KEY, valor ? '1' : '0').catch(() => {})
  }, [])

  // Una oferta se intenta una sola vez: si el servidor la rechaza (se fue, el
  // repartidor quedó ocupado) no se reintenta en bucle.
  const intentadasRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!isSearching || !autoAceptar || searchBusy) return
    const candidata = bidsVisibles
      .filter((b) => b.amount <= b.publishedFee && secondsLeft(b.expiresAt) > 5 && !intentadasRef.current.has(b.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
    if (!candidata) return
    intentadasRef.current.add(candidata.id)
    notify.info('Asignando automáticamente', `${candidata.driverName} aceptó tu precio.`)
    void handleChooseBid(candidata.id)
  }, [isSearching, autoAceptar, searchBusy, bidsVisibles, handleChooseBid])

  const handleCancelSearch = useCallback(
    async () => {
      if (!searchingOrderId) return
      const confirmado = await confirmar({ titulo: 'Cancelar mandado', mensaje: '¿Estás seguro de que quieres cancelar el mandado?', aceptar: 'Sí, cancelar', cancelar: 'No', destructivo: true })
      if (!confirmado) return
      setSearchBusy(true)
      const ok = await updateOrderStatus(searchingOrderId, 'CANCELLED', {
        soloSiBuscando: true,
      })
      setSearchBusy(false)
      if (ok) {
        leaveSearching()
      } else {
        void useOrderStore.getState().fetchOrders()
      }
    },
    [searchingOrderId, updateOrderStatus, leaveSearching],
  )

  const handleCreateAndSearch = useCallback(async () => {
    const draft = useErrandDraftStore.getState()
    if (!draft.description.trim()) {
      notify.warning('Describe el encargo que hay que recoger', 'Añádelo en Detalles de la solicitud.')
      return
    }
    if (!draft.pickupAddress.trim() || !draft.pickupCoords) {
      // Respaldo: en vez de un callejón sin salida, se vuelve al paso del
      // recojo, donde el mapa resuelve la dirección.
      notify.warning('Falta el punto de recojo', 'Confírmalo en el mapa y sigue.')
      setStep('pickup')
      if (draft.pickupCoords) moveCameraTo(draft.pickupCoords)
      return
    }
    if (!draft.deliveryAddress.trim()) {
      notify.warning('Falta la dirección de entrega')
      return
    }
    if (draft.recipientType === 'OTHER' && (!draft.recipientName.trim() || !draft.recipientPhone.trim())) {
      notify.warning('Falta quién recibe', 'Pon su nombre y teléfono en Detalles de la solicitud.')
      return
    }
    // El servidor devuelve 400 por un teléfono que no se puede marcar. Avisar
    // acá evita el viaje y, sobre todo, dice en qué hoja está el número malo:
    // `ErrandExtrasSheet` lo pinta en rojo mientras se escribe, pero no impedía
    // enviar el pedido. Vacío cuenta como válido — los teléfonos son opcionales.
    if (!isValidPeruPhone(draft.senderPhone) || !isValidPeruPhone(draft.recipientPhone)) {
      notify.warning(
        'Revisa los teléfonos',
        'En Detalles de la solicitud hay un número que no es un móvil peruano de 9 dígitos.',
      )
      return
    }

    const orderId = await createOrder({
      // Ciclo 73: la ruta que el mapa midió, no la línea recta.
      routeKm: routeKm ?? undefined,
      itemDescription: draft.description.trim(),
      pickupAddress: draft.pickupAddress.trim(),
      pickupCoordinates: draft.pickupCoords ?? undefined,
      deliveryAddress: draft.deliveryAddress.trim(),
      deliveryCoordinates: draft.deliveryCoords ?? undefined,
      deliveryFee: draft.fee,
      paymentMethod: draft.paymentMethod,
      deliveryMode: draft.deliveryMode,
      itemCategory: draft.itemCategory ?? undefined,
      senderPhone: draft.senderPhone.trim() || undefined,
      recipientPhone: draft.recipientPhone.trim() || undefined,
      driverNotes: draft.driverNotes.trim() || undefined,
      recipientType: draft.recipientType,
      recipientName: draft.recipientName.trim() || undefined,
    })

    if (!orderId) {
      // Plan 91: ya tiene el tope de mandados vivos. El aviso ya salió; acá se
      // le abre la lista para que vaya a cualquiera de ellos.
      if (useOrderStore.getState().ultimoRechazoAlCrear === 'too_many_active') {
        await useOrderStore.getState().fetchOrders()
        setVerMandados(true)
      }
      return
    }
    // Un mandado no se cobra en la app: el método elegido queda registrado en el
    // pedido y el cobro se acuerda con el repartidor. La pasarela es cosa del
    // módulo Courier, donde lo que se paga es la compra en el comercio.
    draft.startSearching(orderId)
  }, [createOrder, setStep, moveCameraTo])

  // Alto real del contenido de la espera. Solo crece: si se encogiera cada vez
  // que aparece o se va el botón de confirmar la tarifa, la hoja saltaría.
  const [searchingContentH, setSearchingContentH] = useState(0)
  useEffect(() => {
    if (step !== 'searching') setSearchingContentH(0)
  }, [step])

  const searchingSnapPoints = useMemo(() => {
    if (containerHeight <= 0 || searchingContentH <= 0) return SEARCHING_SNAP_POINTS
    const frac = Math.min(SEARCHING_MAX, Math.max(SEARCHING_MIN, (searchingContentH + SHEET_HANDLE_H) / containerHeight))
    // Abajo del todo, la posición mínima; en el medio, el alto del contenido;
    // arriba, el tope. Siempre tres, para que los índices no cambien.
    return [`${Math.round(SEARCHING_PEEK * 100)}%`, `${Math.ceil(frac * 100)}%`, `${Math.round(SEARCHING_MAX * 100) + 3}%`]
  }, [containerHeight, searchingContentH])

  const snapPoints = useMemo(
    () =>
      isDetails
        ? DETAILS_SNAP_POINTS
        : step === 'searching'
          ? searchingSnapPoints
          : PICKING_SNAP_POINTS,
    [isDetails, step, searchingSnapPoints],
  )

  // La espera abre a la altura de su contenido; los demás pasos, abajo (o
  // arriba en extras y precio, que tienen campos).
  const indiceDelPaso = step === 'extras' || step === 'price' ? 1 : step === 'searching' ? SEARCHING_IDX_CONTENIDO : 0
  // Cada paso monta su hoja con el índice inicial correcto. Un snap imperativo
  // aquí leía los detents del paso anterior (calculados en el hilo de UI) y
  // fallaba al pasar de un solo punto a índice 1: «expected between -1, 0».

  // El alto de la hoja se deduce de su snap point en cuanto se conoce el paso.
  // Esperar al `onChange` no alcanza: al montar no se dispara (el mapa se
  // quedaba con los 260 supuestos y el encuadre dejaba la entrega bajo la
  // hoja), y al cambiar de paso llega al final de la animación. Los snap points
  // son porcentajes del contenedor, así que la cuenta es exacta en iOS y en
  // Android; `onChange` la sigue corrigiendo cuando la persona mueve la hoja.
  useEffect(() => {
    if (containerHeight <= 0) return
    const index = Math.min(indiceDelPaso, snapPoints.length - 1)
    const fraction = parseFloat(snapPoints[index]) / 100
    if (Number.isFinite(fraction)) setSheetHeight(Math.round(containerHeight * fraction))
  }, [snapPoints, step, containerHeight])

  // `position` es la coordenada Y del borde superior de la hoja dentro del
  // contenedor; de ahí sale el alto real que tapa del mapa.
  const sheetPositionRef = useRef<number | null>(null)
  const handleSheetChange = useCallback((_index: number, position: number) => {
    sheetPositionRef.current = position
    // Mientras la hoja se esconde por el arrastre, su altura NO se propaga al
    // mapa. Si se propagara, el `contentInset` cambiaría en mitad del gesto, la
    // cámara se recentraría y el pin —que marca el punto que se está
    // eligiendo— daría un salto justo cuando el dedo está encima.
    if (isMapMoving) return
    if (containerHeight > 0) setSheetHeight(Math.max(0, containerHeight - position))
  }, [containerHeight, isMapMoving])

  // El primer `onChange` puede llegar antes de que midamos el contenedor; sin
  // esto el `contentInset` del mapa se quedaría con el valor por defecto.
  useEffect(() => {
    const position = sheetPositionRef.current
    if (containerHeight > 0 && position !== null) {
      setSheetHeight(Math.max(0, containerHeight - position))
    }
  }, [containerHeight])

  // La propia hoja conoce su posición máxima ya calculada en el hilo de UI.
  const snapToTop = useCallback(() => {
    sheetRef.current?.expand()
  }, [])

  // La primera oferta mueve la hoja. Solo en el salto de cero a una: si se
  // moviera con cada oferta nueva, le pelearía la hoja a quien la subió a
  // propósito.
  const hadBidsRef = useRef(false)
  useEffect(() => {
    if (!isSearching) {
      hadBidsRef.current = false
      return
    }
    // 2026-11-09: al revés que antes. Las ofertas entran ARRIBA, sobre el
    // mapa: la hoja baja a su posición mínima para no taparlas, y se sube con
    // el dedo si hace falta la tarifa o cancelar.
    if (bids.length > 0 && !hadBidsRef.current) sheetRef.current?.snapToIndex(SEARCHING_IDX_PEEK)
    hadBidsRef.current = bids.length > 0
  }, [isSearching, bids.length])

  // Al escribir una dirección aparecen las sugerencias: la hoja sube para que
  // no queden cortadas.
  const handleSearchFocusChange = useCallback((focused: boolean) => {
    if (focused) snapToTop()
  }, [snapToTop])

  // Lo mismo al escribir la descripción del mandado. `keyboardBehavior` no
  // alcanza desde el snap point bajo (48%): el teclado tapaba el campo, el
  // precio y el botón de confirmar, y no se veía lo que se escribía.
  const handleDetailsFocus = useCallback(() => {
    snapToTop()
  }, [snapToTop])

  // Con `keyboardBehavior="interactive"` la hoja sube por encima de su snap
  // point al abrirse el teclado, así que `sheetHeight` puede acercarse al alto
  // del contenedor. El área del pin va de `top: 0` a `bottom: inset`: si el
  // inset se come el contenedor, esa área colapsa y el pin queda clipeado —y no
  // reaparece al volver al tab, porque la hoja no re-emite `onChange` si no
  // cambió de posición. Se limita al snap point más alto de la selección, así
  // el comportamiento en reposo no cambia.
  const mapInset =
    containerHeight > 0 ? Math.min(sheetHeight, containerHeight * 0.62) : sheetHeight

  // El botón de centrar viaja con la hoja: se apoya en su borde superior, así
  // que cuando la hoja se va al arrastrar el mapa tiene que irse con ella. Si
  // no, queda flotando a media pantalla, anclado a un panel que ya no está.
  //
  // Baja justo lo que mide la hoja, hasta quedar sobre el borde inferior
  // seguro. Va sobre `fadeAnim` —el mismo valor que desvanece la tarjeta de
  // arriba— para que las dos cosas se muevan a la vez y no en cascada.
  const locateShift = useMemo(
    () =>
      fadeAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [Math.max(0, mapInset - insets.bottom), 0],
      }),
    [fadeAnim, mapInset, insets.bottom],
  )

  // La hoja llega hasta el borde de la pantalla: sin el inset, el botón de
  // crear y el de cancelar la búsqueda quedaban bajo la barra de tres botones.
  const sheetContentStyle = useMemo(
    () => [
      styles.sheetContent,
      isPicking && styles.sheetContentPicking,
      { paddingBottom: insets.bottom + spacing.lg },
    ],
    [insets.bottom, isPicking],
  )

  const copy = STEP_COPY[step]
  // El buscador ya solo sugiere Paita, pero el pin se puede arrastrar a cualquier
  // parte. Fuera de la zona no se confirma: nadie lo tomaría.
  const fueraDeZona = activeCoords != null && !dentroDeZonaServicio(activeCoords)
  const canConfirm = Boolean(activeCoords) && activeAddress.trim().length > 0 && !fueraDeZona

  // Memoizado para no darle al mapa un array nuevo en cada render: cada
  // reconciliación de sus hijos re-adjunta vistas nativas.
  const markers = useMemo(
    () =>
      [
        // 2026-11-09: el punto A es un paquete —lo que se recoge—, también en la
        // espera, en medio de las ondas.
        step !== 'pickup' && pickupCoords
          ? { coords: pickupCoords, color: Colors.mapStore, kind: 'package' as const }
          : null,
        // El B (bandera de meta) solo con el recorrido a la vista. Mientras se
        // busca repartidor no hay recorrido todavía: lo que importa es el A.
        isDetails && deliveryCoords
          ? { coords: deliveryCoords, color: Colors.mapDelivery, kind: 'flag' as const }
          : null,
      ].filter(
        (m): m is { coords: Coordinates; color: string; kind: 'package' | 'flag' } => m !== null,
      ),
    [step, isDetails, isSearching, pickupCoords, deliveryCoords],
  )

  // En la espera no se encuadra el recorrido: las ondas son un overlay fijo en
  // el centro, así que la cámara tiene que quedarse sobre el punto de recojo o
  // se verían sobre cualquier otro lugar.
  const fitPoints = useMemo(
    () =>
      isDetails
        ? route.length > 0
          ? route
          : [pickupCoords, deliveryCoords].filter((p): p is Coordinates => p !== null)
        : [],
    [isDetails, route, pickupCoords, deliveryCoords],
  )

  const pickingContent = (
    <>
      {step === 'pickup' && courierEnabled && (
        <TouchableOpacity
          style={styles.courierBanner}
          onPress={handleGoToCourier}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Ir a Courier, restaurantes y tiendas"
        >
          <View style={styles.courierBannerLeft}>
            <View style={styles.courierBannerIconWrap}>
              <Ionicons name="storefront-outline" size={17} color={Colors.primary} />
            </View>
            <View style={styles.courierBannerTextWrap}>
              <Text style={styles.courierBannerTitle} numberOfLines={1}>
                ¿Buscas restaurantes o tiendas?
              </Text>
              <Text style={styles.courierBannerSubtitle} numberOfLines={1}>
                Pide en Courier con entrega a domicilio
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.primary} />
        </TouchableOpacity>
      )}

      {step === 'delivery' && (
        <TouchableOpacity accessibilityRole="button" style={styles.fixedRow} onPress={handleBack}>
          <Ionicons name="cube" size={16} color={Colors.mapStore} />
          <Text style={styles.fixedRowText} numberOfLines={1}>{pickupAddress}</Text>
          <Ionicons name="create-outline" size={16} color={Colors.textDisabled} />
        </TouchableOpacity>
      )}

      <AutocompleteInput
        value={activeAddress}
        onChangeText={handleChangeText}
        onSelectAddress={handleSelectSuggestion}
        placeholder={step === 'pickup' ? 'Busca el punto de recojo o mueve el mapa' : 'Busca la dirección o mueve el mapa'}
        icon={copy.icon}
        iconColor={copy.color}
        InputComponent={MAPS_ENABLED ? BottomSheetTextInput : undefined}
        onFocusChange={MAPS_ENABLED ? handleSearchFocusChange : undefined}
      />

      {isResolving && (
        <View style={styles.resolvingRow}>
          <ActivityIndicator size="small" color={Colors.textDisabled} />
          <Text style={styles.resolvingText}>Buscando la dirección del punto...</Text>
        </View>
      )}

      {fueraDeZona && (
        <View style={styles.resolvingRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={16} color={Colors.warning} />
          <Text style={styles.fueraDeZonaText}>{MENSAJE_FUERA_DE_ZONA} Mueve el pin dentro de la zona.</Text>
        </View>
      )}

      <TouchableOpacity accessibilityRole="button"
        style={[styles.button, { backgroundColor: copy.color }, !canConfirm && styles.buttonDisabled]}
        onPress={handleConfirm}
        disabled={!canConfirm}
      >
        <Text style={styles.buttonText}>{copy.cta}</Text>
        <Ionicons name="arrow-forward" size={18} color={Colors.white} />
      </TouchableOpacity>
    </>
  )

  return (
    // Sin KeyboardAvoidingView a propósito: la hoja ya maneja el teclado con
    // `keyboardBehavior`, y las dos cosas juntas desplazan el contenido doble.
    <View
      style={styles.container}
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
{/* 2026-11-13: el mapa se monta cuando el splash se va. MapLibre arrancando
          debajo de la animación le quitaba fluidez en Android. */}
      {!splashVisible ? (
        <CenterPinMap
          style={StyleSheet.absoluteFill}
          // Si ya había un borrador en curso, el mapa abre sobre ese punto y no
          // sobre la ubicación del dispositivo.
          initialCenter={activeCoords ?? location}
          pinColor={copy.color}
          showPin={isPicking}
          onCenterSettled={handleCenterSettled}
          bottomInset={mapInset}
          topInset={topOverlayHeight}
          pinTarget={isPicking ? activeCoords : null}
          focusPoint={isSearching ? pickupCoords : null}
          markers={markers}
          pulse={isSearching}
          nearbyPoints={isSearching ? nearbyPoints : []}
          // Mapa quieto mientras espera: el overlay de las ondas está centrado,
          // así que moverlo las despegaría del punto de recojo.
          gesturesEnabled={!isSearching}
          // Buscando repartidor no se traza nada: el recorrido se dibuja cuando
          // alguien lo toma (seguimiento).
          route={isSearching ? NO_ROUTE : route}
          fitPoints={fitPoints}
          onRegionIsChanging={() => setIsMapMoving(true)}
          onRegionDidChange={() => setIsMapMoving(false)}
          cameraRef={cameraRef}
        />
      ) : null}

      {/* El mapa va a pantalla completa, así que esta tarjeta flota sobre la
          barra de estado: el inset real evita que quede debajo del notch. */}
      {/* `renderToHardwareTextureAndroid`: sin esto, animar la opacidad sobre
          hijos con `elevation` hace que Android componga la sombra en una capa
          aparte y se vea un halo gris durante la transición. Con la textura, el
          bloque entero se desvanece de una pieza. */}
      <Animated.View
        style={[styles.topOverlay, { paddingTop: insets.top + 12, opacity: fadeAnim }]}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height)
          setTopOverlayHeight((prev) => (Math.abs(prev - h) < 4 ? prev : h))
        }}
        pointerEvents={isMapMoving ? 'none' : 'box-none'}
        renderToHardwareTextureAndroid
      >
        <View style={styles.topHeaderRow}>
          <TouchableOpacity accessibilityLabel="Abrir menú" accessibilityRole="button" style={styles.menuButton} onPress={() => navigation.openDrawer()}>
            <Ionicons name="menu" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          {/* Ciclo 64: la cara del usuario donde antes no había nada suyo.
              Lleva al perfil, que es donde se cambia. */}
          <TouchableOpacity
            style={styles.perfilButton}
            onPress={() => navigation.navigate('Profile')}
            accessibilityRole="button"
            accessibilityLabel="Mi perfil"
          >
            <UserAvatar
              userId={user?.id}
              photoFileName={user?.photoFileName}
              firstName={user?.firstName}
              lastName={user?.lastName}
              size={48}
              background={Colors.surface}
            />
          </TouchableOpacity>
          <View style={[styles.topCardInner, { borderLeftWidth: 3.5, borderLeftColor: copy.color }]}>
            {step !== 'pickup' && !isSearching && (
              <TouchableOpacity hitSlop={8} accessibilityLabel="Volver al paso anterior" accessibilityRole="button" style={styles.backButton} onPress={handleBack}>
                <Ionicons name="chevron-back" size={20} color={Colors.textPrimary} />
              </TouchableOpacity>
            )}
            <View style={styles.topCardText}>
              <View style={styles.titleWithSteps}>
                <Text style={styles.topTitle}>{copy.title}</Text>
                {!isSearching && (
                  <View style={styles.steps}>
                    {(['pickup', 'delivery', 'details'] as const).map((s) => {
                      const isActive = step === s || ((step === 'extras' || step === 'price') && s === 'details')
                      return (
                        <View
                          key={s}
                          style={[
                            styles.stepDot,
                            isActive && {
                              backgroundColor: copy.color,
                              width: 14,
                            },
                          ]}
                        />
                      )
                    })}
                  </View>
                )}
              </View>
              <Text style={styles.topSubtitle} numberOfLines={1}>{copy.subtitle}</Text>
            </View>
          </View>
        </View>

        {/* Ciclo 73: cuánto mide la ruta que se está dibujando.
            El precio sale de estos kilómetros, así que verlos es lo que
            explica por qué un mandado corto se queda en el mínimo. */}
        {info && route.length > 0 && !isSearching ? (
          <View style={styles.rutaPill}>
            <Ionicons name="navigate-outline" size={14} color={Colors.primary} />
            <Text style={styles.rutaPillText}>
              {formatDistance(info.distanceMeters)} · {formatDuration(info.durationSeconds)}
            </Text>
          </View>
        ) : null}

        {/* La vuelta al seguimiento, ahora que no es una pestaña. Con un solo
            mandado y ya con repartidor, directo a su seguimiento; con varios
            (o uno que todavía busca), a la hoja para elegir (2026-11-12). */}
        {!isSearching && mandadosEnCurso.length === 1 && trackableOrder && isTrackable(mandadosEnCurso[0]) ? (
          <View style={styles.activeBanner}>
            <ActiveOrderBanner
              order={trackableOrder}
              unreadCount={unreadForTrackable}
              onPress={() => navigation.navigate('Tracking', { orderId: trackableOrder.id })}
            />
          </View>
        ) : !isSearching && mandadosEnCurso.length > 0 ? (
          <View style={styles.activeBanner}>
            <MandadosEnCursoBanner
              mandados={mandadosEnCurso}
              unreadCount={mandadosEnCurso.reduce((n, o) => n + (unreadByOrder[o.id] ?? 0), 0)}
              onPress={() => setVerMandados(true)}
            />
          </View>
        ) : null}
      </Animated.View>

      {/* 2026-11-09: las ofertas entran por arriba, sobre el mapa; la hoja de
          abajo se queda con la ruta y la tarifa. Su alto es lo que queda entre
          la cabecera y la hoja. */}
      {isSearching && bidsVisibles.length > 0 && (
        <OfertasArriba
          bids={bidsVisibles}
          onChoose={handleChooseBid}
          onReject={rechazarOferta}
          busy={searchBusy}
          style={{ top: topOverlayHeight + 8 }}
          maxHeight={Math.max(
            170,
            containerHeight * (1 - parseFloat(searchingSnapPoints[0]) / 100) - topOverlayHeight - 20,
          )}
        />
      )}

      {/* El desplazamiento va en el contenedor y la sombra en el botón: animar
          un `transform` sobre una vista con `elevation` vuelve a dejar el halo
          gris de Android durante el movimiento. */}
      {isPicking && MAPS_ENABLED && (
        <Animated.View
          style={[
            styles.locateWrapper,
            { bottom: mapInset + 16, transform: [{ translateY: locateShift }] },
          ]}
          pointerEvents="box-none"
        >
          <TouchableOpacity
            accessibilityLabel="Centrar en mi ubicación"
            accessibilityRole="button"
            style={styles.locateButton}
            onPress={handleLocateMe}
            disabled={isLocating}
          >
            {isLocating ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <Ionicons name="locate" size={20} color={Colors.primary} />
            )}
          </TouchableOpacity>
        </Animated.View>
      )}

      {MAPS_ENABLED ? (
        <GestureDetector gesture={sheetSwipe}>
        <BottomSheet
          key={step}
          ref={sheetRef}
          index={indiceDelPaso}
          snapPoints={snapPoints}
          animatedPosition={sheetPosition}
          // Nunca se cierra del todo: sin hoja no hay forma de seguir el flujo.
          enablePanDownToClose={false}
          // Sin paneo desde el contenido, y por eso funciona `sheetSwipe`.
          //
          // El gesto de la hoja reclamaba el arrastre en cuanto el dedo tocaba
          // su contenido: el nuestro recibía el `begin` y nunca llegaba a
          // activarse, así que swipear sobre la hoja no hacía nada. Los dos
          // querían el mismo dedo y ganaba el de dentro.
          //
          // Se pierde poder subir y bajar la hoja arrastrando su cuerpo; se
          // sigue pudiendo desde el asa, que es donde la gente lo intenta, y
          // los snap points son fijos. A cambio vuelve el único gesto que
          // permite salir del Home sin tocar la hamburguesa — el pager está
          // apagado acá porque el mapa se queda con el gesto horizontal.
          enableContentPanningGesture={false}
          enableHandlePanningGesture={!isPicking}
          // Con snap points explícitos, el dimensionado automático solo añadiría
          // una posición extra que no controlamos.
          enableDynamicSizing={false}
          keyboardBehavior="interactive"
          keyboardBlurBehavior="restore"
          // `adjustPan`, no `adjustResize` (2026-11-12): con `adjustResize` la
          // hoja supone que Android achica la ventana y no se mueve, pero la app
          // dibuja de borde a borde y Android ya no la achica: el teclado tapaba
          // la dirección escrita a mano. Con `adjustPan` la hoja sube ella
          // misma lo que mide el teclado.
          android_keyboardInputMode="adjustPan"
          onChange={handleSheetChange}
          backgroundStyle={styles.sheetBackground}
          handleComponent={isPicking ? () => null : undefined}
          handleIndicatorStyle={styles.sheetHandleIndicator}
        >
          {isSearching ? (
            // Scroll y no vista fija: con varias ofertas la hoja crece más allá
            // de su snap point y las últimas quedarían fuera de alcance.
            <Reanimated.ScrollView
              style={scrollViewportStyle}
              contentContainerStyle={sheetContentStyle}
              // Mide todo el contenido, con su relleno de abajo (que ya suma la
              // barra del sistema), para abrir la hoja a esa altura.
              onContentSizeChange={(_w, h) => {
                const alto = Math.ceil(h)
                setSearchingContentH((prev) => (alto > prev + 2 ? alto : prev))
              }}
            >
              <SearchingSheet
                fee={fee}
                pickupAddress={pickupAddress}
                deliveryAddress={deliveryAddress}
                elapsedSeconds={elapsedSeconds}
                nearbyCount={nearbyCount}
                suggestion={suggestion}
                onRaiseFee={handleRaiseFee}
                onCancel={() => { void handleCancelSearch() }}
                busy={searchBusy}
                bids={bidsVisibles}
                onChooseBid={handleChooseBid}
                chooseError={chooseError}
                onDismissChooseError={() => setChooseError(null)}
                autoAceptar={autoAceptar}
                onToggleAutoAceptar={cambiarAutoAceptar}
                onPedirOtro={puedePedirOtro ? handlePedirOtro : undefined}
              />
            </Reanimated.ScrollView>
          ) : step === 'price' ? (
            <Reanimated.ScrollView
              style={scrollViewportStyle}
              contentContainerStyle={sheetContentStyle}
              keyboardShouldPersistTaps="handled"
            >
              <PriceOfferSheet
                onDone={handleBack}
                InputComponent={BottomSheetTextInput}
                onInputFocus={handleDetailsFocus}
              />
            </Reanimated.ScrollView>
          ) : step === 'extras' ? (
            <Reanimated.ScrollView
              style={scrollViewportStyle}
              contentContainerStyle={sheetContentStyle}
              keyboardShouldPersistTaps="handled"
            >
              <ErrandExtrasSheet // now contains details as well
                onDone={handleBack}
                InputComponent={BottomSheetTextInput}
                onInputFocus={handleDetailsFocus}
              />
            </Reanimated.ScrollView>
          ) : step === 'details' ? (
            // Con scroll, como los demás pasos: la hoja reposa al 48 % y el
            // resumen es más alto, así que "Ofrece tu precio" y el botón de
            // buscar repartidor quedaban debajo y solo se alcanzaban subiendo
            // la hoja desde el asa.
            <Reanimated.ScrollView
              style={scrollViewportStyle}
              contentContainerStyle={sheetContentStyle}
              keyboardShouldPersistTaps="handled"
            >
              <ErrandSummarySheet
                pickupAddress={pickupAddress}
                deliveryAddress={deliveryAddress}
                onOpenDetails={handleOpenExtras}
                onOpenPrice={handleOpenPrice}
                onSearchDriver={handleCreateAndSearch}
                busy={searchBusy || isLoading}
                isLoading={isLoading}
                InputComponent={BottomSheetTextInput}
                onInputFocus={handleDetailsFocus}
              />
            </Reanimated.ScrollView>
          ) : (
            <BottomSheetView style={sheetContentStyle}>{pickingContent}</BottomSheetView>
          )}
        </BottomSheet>
        </GestureDetector>
      ) : (
        // Sin mapa (web) una hoja arrastrable no tiene sentido: no hay nada
        // debajo que despejar.
        <View style={styles.sheetNoMap}>
          {step === 'extras' ? (
            <ErrandExtrasSheet onDone={handleBack} />
          ) : step === 'price' ? (
            <PriceOfferSheet onDone={handleBack} />
          ) : step === 'details' ? (
            <ErrandSummarySheet
              pickupAddress={pickupAddress}
              deliveryAddress={deliveryAddress}
              onOpenDetails={handleOpenExtras}
              onOpenPrice={handleOpenPrice}
              onSearchDriver={handleCreateAndSearch}
              busy={searchBusy || isLoading}
              isLoading={isLoading}
              InputComponent={BottomSheetTextInput}
              onInputFocus={handleDetailsFocus}
            />
          ) : (
            pickingContent
          )}
        </View>
      )}

      {/* 2026-11-12: con varios mandados vivos, a cuál se vuelve. */}
      <MandadosEnCursoSheet
        visible={verMandados}
        mandados={mandadosEnCurso}
        unreadByOrder={unreadByOrder}
        onClose={() => setVerMandados(false)}
        onPick={abrirMandado}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
  },
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  perfilButton: {
    borderRadius: 24,
    ...clayShadow,
  },
  menuButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  topCardInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...clayShadow,
  },
  stepsWrapper: {
    marginLeft: 60, // Align with topCardInner
    marginTop: 8,
  },
  rutaPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    marginLeft: 60, // a plomo con la tarjeta de arriba
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  rutaPillText: {
    ...typography.small,
    color: Colors.textPrimary,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  activeBanner: {
    marginTop: 10,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  topCardText: {
    flex: 1,
  },
  titleWithSteps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topTitle: {
    ...typography.bodyBold,
  },
  topSubtitle: {
    ...typography.small,
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.border,
  },
  locateWrapper: {
    position: 'absolute',
    right: 16,
    alignItems: 'center',
    gap: spacing.md,
  },
  locateButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  sheetBackground: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    ...clayShadow,
  },
  sheetHandleIndicator: {
    backgroundColor: Colors.border,
    width: 44,
  },
  sheetContent: {
    paddingHorizontal: 20,
    paddingTop: 4,
    gap: 10,
  },
  sheetContentPicking: {
    paddingTop: 16,
  },
  // Sin mapa (web) la hoja es la pantalla entera: el pedido tiene que poder
  // completarse solo con el autocompletado.
  sheetNoMap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 120,
    bottom: 0,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
    gap: 10,
    ...clayShadow,
  },
  fixedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  fixedRowText: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
  resolvingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resolvingText: {
    ...typography.small,
  },
  fueraDeZonaText: {
    ...typography.small,
    flex: 1,
    color: Colors.warningText,
  },
  button: {
    ...clay.buttonPrimary,
    marginTop: 4,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  courierBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.chipBg,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    marginBottom: 2,
  },
  courierBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 6,
  },
  courierBannerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  courierBannerTextWrap: {
    flex: 1,
  },
  courierBannerTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  courierBannerSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: Colors.textSecondary,
  },
})
