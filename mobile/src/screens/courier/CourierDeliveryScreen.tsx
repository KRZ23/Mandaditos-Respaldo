import { RutaPuntos } from '../../components/RutaPuntos'
import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native'
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { CenterPinMap } from '../../components/CenterPinMap'
import { AutocompleteInput } from '../../components/AutocompleteInput'
import { FeeNegotiator } from '../../components/SearchingSheet'
import { MIN_FEE } from '../../store/errandDraftStore'
import { useSearchInsights } from '../../hooks/useSearchInsights'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { bidService, merchantService, orderService, pricingService } from '../../services'
import { OfertasArriba } from '../../components/OfertasArriba'
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import { ScreenState } from '../../components/ScreenState'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useReverseGeocode } from '../../hooks/useReverseGeocode'
import { useRoutePreview } from '../../hooks/useRoutePreview'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { useOrderBids } from '../../hooks/useOrderBids'
import { useSilenciarOfertas } from '../../hooks/useSilenciarOfertas'
import { notify } from '../../store/feedbackStore'
import { errorMessage } from '../../utils/errorMessage'
import { formatDistance, formatDuration } from '../../utils'
import { haversineMeters } from '../../services/maps'
import { dentroDeZonaServicio, MENSAJE_FUERA_DE_ZONA } from '../../config/geo'
import { runCameraCommand, type CameraRef, toLngLat } from '../../components/MapViewSafe'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { Coordinates, Order } from '../../types'
import type { CourierStackParamList } from '../../types/navigation'
import { volverAlSeguimiento } from '../../navigation/courierNav'
import { CancelarCourierButton } from '../../components/courier/CancelarCourierButton'
import { formatCurrency } from '../../utils'

const NO_ROUTE: Coordinates[] = []
/** La espera: mínimo (título a la vista, deja ver las ofertas) y contenido. */
const WAIT_PEEK = 0.22
const WAIT_SNAP_POINTS = [`${WAIT_PEEK * 100}%`, '52%']
const WAIT_IDX_PEEK = 0
const WAIT_IDX_CONTENT = 1

/**
 * Destino y reparto de un pedido de Courier, con la misma lógica que Mandados:
 *
 * 1. `pick`: solo el mapa con el pin. Mientras el dedo lo arrastra, la cabecera
 *    y el panel se apartan; al soltar vuelven con la dirección del punto.
 * 2. `price`: confirmado el punto, se traza la ruta recojo → entrega y recién
 *    ahí se ofrece el precio, que sale de esa distancia.
 *
 * Publicado, la misma pantalla lista las ofertas para elegir repartidor.
 */
export function CourierDeliveryScreen() {
  // Android de borde a borde: el teclado no achica la ventana (ver el hook).
  const teclado = useTecladoAndroid()
  const navigation = useNavigation<NativeStackNavigationProp<CourierStackParamList>>()
  const { orderId } = useRoute<RouteProp<CourierStackParamList, 'CourierDelivery'>>().params
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const camera = useRef<CameraRef>(null)

  const [order, setOrder] = useState<Order | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stage, setStage] = useState<'pick' | 'price'>('pick')
  const [point, setPoint] = useState<Coordinates | null>(null)
  const [address, setAddress] = useState('')
  const [typed, setTyped] = useState(false)
  const [addressSelected, setAddressSelected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [quote, setQuote] = useState<number | null>(null)
  const [offer, setOffer] = useState(MIN_FEE)
  const [panelHeight, setPanelHeight] = useState(240)
  const [topHeight, setTopHeight] = useState(120)
  const [mapMoving, setMapMoving] = useState(false)
  const offerEdited = useRef(false)
  const actionPending = useRef(false)

  const { location, isReal, refresh } = useDeviceLocation()
  const { address: resolved, isResolving } = useReverseGeocode(stage === 'pick' ? point : null)

  const fetchOrder = useCallback(async () => {
    try {
      setOrder(await orderService.getById(orderId))
      setError(null)
    } catch (e) {
      setError(errorMessage(e, 'No pudimos cargar el pedido'))
    }
  }, [orderId])
  useFocusEffect(useCallback(() => { void fetchOrder() }, [fetchOrder]))
  useTrackingSocket({ orderId, onOrderStatus: () => { void fetchOrder() } })

  const selecting = !!order?.courierDeliveryPending
  const ready = order?.merchantStatus === 'READY' && order.paymentStatus === 'paid'
  const picking = selecting && stage === 'pick'
  const pickup: Coordinates | null =
    order?.pickupLat != null && order.pickupLng != null ? { latitude: order.pickupLat, longitude: order.pickupLng } : null
  const confirmed: Coordinates | null =
    order?.deliveryLat != null && order.deliveryLng != null ? { latitude: order.deliveryLat, longitude: order.deliveryLng } : null

  const moveCameraTo = useCallback((coords: Coordinates) => {
    const cam = camera.current
    if (!cam) return
    runCameraCommand(() => cam.easeTo({ center: toLngLat(coords), zoom: 16, duration: 500 }))
  }, [])

  // Como en Mandados: el punto B arranca donde está la persona, y la cámara
  // va con él. Antes solo se guardaba el punto: el mapa seguía sobre el
  // comercio, el pin señalaba una cosa y la dirección otra.
  //
  // Mientras no hay ubicación real (permiso negado, simulador) arranca sobre el
  // comercio, igual que la entrega de Mandados arranca sobre el recojo: el pin
  // tiene punto y dirección desde el primer momento, y "Confirmar" no queda
  // apagado sin explicación. Si la ubicación llega después y la persona no
  // movió nada todavía, el punto se va a ella.
  const seededWithLocation = useRef(false)
  const userMovedPin = useRef(false)
  const pickupLat = order?.pickupLat
  const pickupLng = order?.pickupLng
  useEffect(() => {
    if (point || pickupLat == null || pickupLng == null) return
    setPoint({ latitude: pickupLat, longitude: pickupLng })
  }, [point, pickupLat, pickupLng])
  useEffect(() => {
    if (seededWithLocation.current || userMovedPin.current || !isReal || !location) return
    seededWithLocation.current = true
    setPoint(location)
    moveCameraTo(location)
  }, [isReal, location, moveCameraTo])
  useEffect(() => {
    if (resolved && !typed) {
      setAddress(resolved)
      setAddressSelected(true)
    }
  }, [resolved, typed])

  // Como en Mandados, soltar el mapa no borra la dirección: la reemplaza la
  // geocodificación inversa cuando llega. Borrarla dejaba "Confirmar" apagado
  // para siempre si el punto nuevo daba la misma dirección que el anterior
  // (la geocodificación no cambiaba, y nada volvía a escribirla).
  const changePoint = useCallback((p: Coordinates) => {
    userMovedPin.current = true
    setPoint(p)
    setTyped(false)
  }, [])

  // 2026-11-17. "Mi ubicación", como en Mandados: lleva el pin B a donde está
  // la persona. La dirección la pone la geocodificación inversa del punto.
  const [locating, setLocating] = useState(false)
  const locateMe = useCallback(async () => {
    if (locating) return
    setLocating(true)
    try {
      const aqui = await refresh()
      userMovedPin.current = true
      setPoint(aqui)
      setTyped(false)
      moveCameraTo(aqui)
    } catch {
      notify.warning('No pudimos obtener tu ubicación', 'Revisa el permiso de ubicación o mueve el mapa.')
    } finally {
      setLocating(false)
    }
  }, [locating, refresh, moveCameraTo])

  // La ruta solo existe con el destino confirmado: mientras se elige el punto
  // el mapa es del pin, como en Mandados.
  const routeEnd = selecting ? (stage === 'price' ? point : null) : confirmed
  const { route, info } = useRoutePreview(pickup, routeEnd)

  // El precio sugerido sale de la distancia de la ruta que se está dibujando.
  const routeKm = info ? info.distanceMeters / 1000 : undefined
  useEffect(() => {
    if (!pickup || !point || !selecting || stage !== 'price') return
    let active = true
    pricingService
      .quote(pickup, point, routeKm)
      .then((q) => {
        if (!active) return
        setQuote(q.sugerido)
        if (!offerEdited.current) setOffer(q.sugerido)
      })
      .catch(() => { if (active) setQuote(null) })
    return () => { active = false }
  }, [pickup?.latitude, pickup?.longitude, point?.latitude, point?.longitude, selecting, stage, routeKm])

  // Lo demás se aparta mientras el dedo mueve el mapa (solo eligiendo el punto).
  const hidden = picking && mapMoving
  const fade = useRef(new Animated.Value(1)).current
  useEffect(() => {
    Animated.timing(fade, { toValue: hidden ? 0 : 1, duration: 150, useNativeDriver: true }).start()
  }, [hidden, fade])
  const panelSlide = fade.interpolate({ inputRange: [0, 1], outputRange: [panelHeight, 0] })

  const searching = order?.status === 'PENDING_ASSIGNMENT' && !selecting
  const { suggestion } = useSearchInsights(orderId, searching)
  const { bids, choose, reload } = useOrderBids(orderId, searching)
  useSilenciarOfertas(orderId, true)

  useEffect(() => {
    const socket = getTrackingSocket()
    const refresh = () => { void fetchOrder(); reload() }
    const feeChanged = (event: { orderId: string }) => { if (event.orderId === orderId) void fetchOrder() }
    socket.on('connect', refresh)
    socket.on('order:fee', feeChanged)
    return () => {
      socket.off('connect', refresh)
      socket.off('order:fee', feeChanged)
    }
  }, [fetchOrder, reload, orderId])

  useEffect(() => {
    if (order && ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED'].includes(order.status)) {
      volverAlSeguimiento(navigation, orderId)
    }
  }, [order?.status, navigation, orderId])

  const runAction = async (fn: () => Promise<void>) => {
    if (actionPending.current) return
    actionPending.current = true
    setBusy(true)
    try {
      await fn()
    } finally {
      actionPending.current = false
      setBusy(false)
    }
  }

  const updateFee = (fee: number) =>
    runAction(async () => {
      try {
        await orderService.updateDeliveryFee(orderId, fee)
        await fetchOrder()
      } catch (e) {
        notify.warning('No se cambió tu oferta', errorMessage(e, 'Vuelve a intentarlo'))
      }
    })

  // Como en Mandados: la oferta rechazada sale de la vista en el acto, sin
  // esperar al servidor; si el rechazo falla, vuelve.
  const [rechazadas, setRechazadas] = useState<Set<string>>(() => new Set())
  const bidsVisibles = useMemo(() => bids.filter((b) => !rechazadas.has(b.id)), [bids, rechazadas])
  const reject = useCallback(
    (id: string) => {
      setRechazadas((prev) => new Set(prev).add(id))
      bidService
        .reject(orderId, id)
        .then(() => reload())
        .catch((e) => {
          setRechazadas((prev) => {
            const next = new Set(prev)
            next.delete(id)
            return next
          })
          notify.warning('No se pudo rechazar', errorMessage(e, 'Vuelve a intentarlo'))
        })
    },
    [orderId, reload],
  )

  // La espera, como en Mandados: una hoja que se baja con el dedo y deja las
  // ofertas arriba, sobre el mapa. Al llegar la primera, la hoja baja sola a su
  // mínimo para no taparlas.
  const [containerHeight, setContainerHeight] = useState(0)
  const sheetRef = useRef<BottomSheet>(null)
  const hadBids = useRef(false)
  useEffect(() => {
    if (!searching) {
      hadBids.current = false
      return
    }
    if (bidsVisibles.length > 0 && !hadBids.current) sheetRef.current?.snapToIndex(WAIT_IDX_PEEK)
    hadBids.current = bidsVisibles.length > 0
  }, [searching, bidsVisibles.length])
  // Al montar la hoja `onChange` no se dispara: sin esto el mapa seguía
  // reservando el alto del panel del paso anterior y encuadraba mal la ruta.
  useEffect(() => {
    if (!searching || containerHeight <= 0) return
    setPanelHeight(Math.round(containerHeight * parseFloat(WAIT_SNAP_POINTS[WAIT_IDX_CONTENT]) / 100))
  }, [searching, containerHeight])
  const handleSheetChange = useCallback(
    (_index: number, position: number) => {
      if (containerHeight > 0) setPanelHeight(Math.max(0, Math.round(containerHeight - position)))
    },
    [containerHeight],
  )

  const chooseDriver = (id: string) =>
    runAction(async () => {
      const result = await choose(id)
      if (result.ok) volverAlSeguimiento(navigation, orderId)
      else notify.warning(result.message)
    })

  const fueraDeZona = point != null && !dentroDeZonaServicio(point)
  const canConfirmPoint = !!point && addressSelected && address.trim().length >= 5 && !fueraDeZona

  const confirmPoint = () => {
    if (!canConfirmPoint || !point) return
    Keyboard.dismiss()
    if (pickup && haversineMeters(pickup, point) < 30) {
      notify.warning('Elige otro punto', 'La entrega no puede ser el mismo lugar del comercio. Mueve el pin B antes de continuar.')
      return
    }
    setStage('price')
  }

  const backToPick = () => {
    Keyboard.dismiss()
    setStage('pick')
    if (point) moveCameraTo(point)
  }

  const publish = () =>
    runAction(async () => {
      if (!point || !canConfirmPoint || !ready) return
      try {
        await merchantService.confirmDeliveryDestination(orderId, {
          deliveryAddress: address.trim(),
          deliveryLat: point.latitude,
          deliveryLng: point.longitude,
          deliveryFee: offer,
        })
        await fetchOrder()
      } catch (e) {
        notify.warning('Revisa la dirección', errorMessage(e, 'No pudimos confirmar el destino'))
      }
    })

  const markers = useMemo(() => {
    if (!pickup) return []
    const end = selecting ? (stage === 'price' ? point : null) : confirmed
    return [
      { coords: pickup, color: Colors.mapStore, kind: 'package' as const },
      ...(end ? [{ coords: end, color: Colors.mapDelivery, kind: 'flag' as const }] : []),
    ]
  }, [pickup?.latitude, pickup?.longitude, selecting, stage, point, confirmed?.latitude, confirmed?.longitude])

  const fitPoints = useMemo(() => {
    const end = selecting ? (stage === 'price' ? point : null) : confirmed
    if (!pickup || !end) return undefined
    return route.length > 0 ? route : [pickup, end]
  }, [pickup?.latitude, pickup?.longitude, selecting, stage, point, confirmed?.latitude, confirmed?.longitude, route])

  if (!order || error) return <ScreenState loading={!order && !error} error={error} onRetry={fetchOrder} />

  if (selecting && !ready) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Ionicons name="restaurant-outline" size={48} color={Colors.primary} />
        <Text style={styles.title}>El negocio está preparando tu pedido</Text>
        <Text style={styles.text}>Te avisaremos cuando esté listo para confirmar el destino y elegir repartidor.</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={() => volverAlSeguimiento(navigation, orderId)}>
          <Text style={styles.buttonText}>Ver preparación</Text>
        </TouchableOpacity>
      </View>
    )
  }

  const heading = !selecting
    ? { title: 'Elige quién recoge tu pedido', subtitle: 'La compra ya está lista en el negocio' }
    : stage === 'pick'
      ? { title: '¿Dónde entregamos tu pedido?', subtitle: 'Mueve el mapa o busca tu dirección' }
      : { title: 'Ofrece tu precio', subtitle: 'El repartidor puede aceptarlo o proponer otro' }

  const onBack = () => {
    // Atrás es atrás: a "Mis pedidos" o al seguimiento, de donde se vino. Solo
    // sin nada debajo (se abrió desde una notificación) se va al seguimiento.
    if (selecting && stage === 'price') backToPick()
    else if (navigation.canGoBack()) navigation.goBack()
    else volverAlSeguimiento(navigation, orderId)
  }

  return (
    <View style={styles.container} onLayout={(e) => setContainerHeight(Math.round(e.nativeEvent.layout.height))}>
        <CenterPinMap
          initialCenter={point ?? pickup}
          cameraRef={camera}
          showPin={picking}
          pinColor={Colors.mapDelivery}
          pinTarget={picking ? point : null}
          onCenterSettled={picking ? changePoint : undefined}
          // Solo el dedo aparta el panel. Los movimientos de la app (recentrar,
          // encuadrar la ruta) también disparan este evento, y escondían y
          // mostraban el panel solos después de cada soltada.
          onRegionIsChanging={(byUser) => { if (byUser) setMapMoving(true) }}
          onRegionDidChange={() => setMapMoving(false)}
          bottomInset={panelHeight}
          topInset={topHeight}
          markers={markers}
          fitPoints={fitPoints}
          route={routeEnd ? route : NO_ROUTE}
          gesturesEnabled
        />

        <Animated.View
          style={[styles.top, { paddingTop: insets.top + 8, opacity: fade }]}
          pointerEvents={hidden ? 'none' : 'box-none'}
          onLayout={(e) => setTopHeight(Math.round(e.nativeEvent.layout.height))}
          renderToHardwareTextureAndroid
        >
          <View style={styles.topRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={selecting && stage === 'price' ? 'Cambiar el punto de entrega' : 'Volver'}
              style={[styles.back, clayShadow]}
              onPress={onBack}
            >
              <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
            <View style={[styles.heading, clayShadow]}>
              <Text style={styles.title}>{heading.title}</Text>
              <Text style={styles.small}>{heading.subtitle}</Text>
            </View>
          </View>
          {selecting && stage === 'price' && info && route.length > 0 ? (
            <View style={styles.routePill}>
              <Ionicons name="navigate-outline" size={14} color={Colors.primary} />
              <Text style={styles.routePillText}>
                {formatDistance(info.distanceMeters)} · {formatDuration(info.durationSeconds)}
              </Text>
            </View>
          ) : null}
        </Animated.View>

        {picking && (
          <Animated.View
            style={[styles.locateWrapper, { bottom: panelHeight + 12, opacity: fade }]}
            pointerEvents={hidden ? 'none' : 'box-none'}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Usar mi ubicación actual"
              style={[styles.locateButton, clayShadow]}
              onPress={() => void locateMe()}
              disabled={locating}
            >
              {locating ? (
                <ActivityIndicator size="small" color={Colors.primary} />
              ) : (
                <Ionicons name="locate" size={20} color={Colors.primary} />
              )}
            </TouchableOpacity>
          </Animated.View>
        )}

        {selecting ? (
          <>
        {/* Solo el panel esquiva el teclado: si lo hiciera la pantalla entera,
            el mapa se encogería y el pin B saltaría a otro punto. */}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'position' : undefined}
          style={[styles.panelDock, { paddingBottom: teclado }]}
          pointerEvents="box-none"
        >
        <Animated.View
          onLayout={(e) => setPanelHeight(Math.round(e.nativeEvent.layout.height))}
          pointerEvents={hidden ? 'none' : 'auto'}
          style={[
            styles.panel,
            clayShadow,
            {
              maxHeight: windowHeight * 0.58,
              paddingBottom: Math.max(insets.bottom, 16),
              opacity: fade,
              transform: [{ translateY: panelSlide }],
            },
          ]}
        >
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.panelContent}>
            {picking ? (
              <>
                <View style={styles.fixedRow}>
                  <Ionicons name="storefront" size={16} color={Colors.mapStore} />
                  <Text style={styles.fixedRowText} numberOfLines={1}>
                    Recojo · {order.merchantName}
                  </Text>
                </View>
                <AutocompleteInput
                  value={address}
                  onChangeText={(text) => { setAddress(text); setTyped(true); setAddressSelected(false) }}
                  icon="location"
                  iconColor={Colors.mapDelivery}
                  placeholder="Busca la dirección o mueve el mapa"
                  onSelectAddress={(text, p) => {
                    userMovedPin.current = true
                    setPoint(p)
                    setAddress(text)
                    setTyped(true)
                    setAddressSelected(true)
                    moveCameraTo(p)
                  }}
                />
                {/* Hueco de alto fijo: si el aviso apareciera y desapareciera,
                    el panel cambiaría de alto en cada soltada, el mapa se
                    recentraría por el inset nuevo y el pin rebotaría. */}
                <View style={styles.statusSlot} accessibilityLiveRegion="polite">
                  {fueraDeZona ? (
                    <>
                      <Ionicons name="alert-circle" size={16} color={Colors.warning} />
                      <Text style={[styles.small, styles.warningText]} numberOfLines={2}>
                        {MENSAJE_FUERA_DE_ZONA} Mueve el pin dentro de la zona.
                      </Text>
                    </>
                  ) : isResolving ? (
                    <>
                      <ActivityIndicator size="small" color={Colors.textDisabled} />
                      <Text style={styles.small}>Buscando la dirección del punto...</Text>
                    </>
                  ) : null}
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.button, styles.buttonRow, { backgroundColor: Colors.mapDelivery }, !canConfirmPoint && styles.disabled]}
                  disabled={!canConfirmPoint}
                  onPress={confirmPoint}
                >
                  <Text style={styles.buttonText}>Confirmar punto de entrega</Text>
                  <Ionicons name="arrow-forward" size={18} color={Colors.white} />
                </TouchableOpacity>
              </>
            ) : (
              <>
                <RutaPuntos
                  iconoRecojo="storefront"
                  recojo={{ etiqueta: `RECOJO · ${order.merchantName ?? 'Local'}`, detalle: order.itemDescription }}
                  entrega={{ etiqueta: 'ENTREGA · TOCA PARA CAMBIAR', direccion: address }}
                  onEditarEntrega={backToPick}
                />
                <FeeNegotiator
                  fee={offer}
                  suggested={quote}
                  busy={busy}
                  onDraftChange={(fee) => { offerEdited.current = true; setOffer(fee) }}
                  onConfirm={(fee) => { offerEdited.current = true; setOffer(fee) }}
                />
                <Text style={styles.small}>
                  {quote ? `Sugerido para esta ruta: ${formatCurrency(quote)}. ` : ''}El reparto se paga al recibir.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={[styles.button, busy && styles.disabled]}
                  disabled={busy}
                  onPress={publish}
                >
                  {busy ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.buttonText}>Publicar mi oferta y buscar repartidor</Text>}
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </Animated.View>
        </KeyboardAvoidingView>
          </>
        ) : (
          <>
        {/* Las ofertas entran por arriba, la más nueva primero, en el alto que
            deja la hoja. Igual que en Mandados. */}
        {searching && bidsVisibles.length > 0 && containerHeight > 0 ? (
          <OfertasArriba
            bids={bidsVisibles}
            onChoose={chooseDriver}
            onReject={reject}
            busy={busy}
            style={{ top: topHeight + 8 }}
            maxHeight={Math.max(170, containerHeight * (1 - WAIT_PEEK) - topHeight - 20)}
          />
        ) : null}

        <BottomSheet
          ref={sheetRef}
          index={WAIT_IDX_CONTENT}
          snapPoints={WAIT_SNAP_POINTS}
          enablePanDownToClose={false}
          enableDynamicSizing={false}
          onChange={handleSheetChange}
          backgroundStyle={styles.sheetBackground}
          handleIndicatorStyle={styles.sheetHandle}
        >
          <BottomSheetScrollView contentContainerStyle={[styles.panelContent, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.waitHeader}>
              <Text style={styles.title}>
                {bidsVisibles.length
                  ? `${bidsVisibles.length} ${bidsVisibles.length === 1 ? 'oferta' : 'ofertas'} para elegir`
                  : 'Buscando repartidor'}
              </Text>
              {!bidsVisibles.length ? <ActivityIndicator color={Colors.primary} /> : null}
            </View>
            {bidsVisibles.length ? (
              <View style={styles.inlineHint}>
                <Ionicons name="arrow-up" size={14} color={Colors.primaryText} />
                <Text style={[styles.small, styles.hintText]}>Elige arriba, sobre el mapa. Baja esta hoja para verlas mejor.</Text>
              </View>
            ) : null}
            <Text style={styles.small}>
              Oferta publicada: {formatCurrency(Number(order.deliveryFee))}. El precio que aceptes se paga al recibir.
            </Text>
            <RutaPuntos
              iconoRecojo="storefront"
              recojo={{
                etiqueta: `RECOJO · ${order.merchantName ?? 'Local'}`,
                direccion: order.pickupAddress,
                detalle: order.itemDescription,
              }}
              entrega={{ etiqueta: 'ENTREGA', direccion: order.deliveryAddress }}
            />
            {!bidsVisibles.length ? (
              <FeeNegotiator fee={Number(order.deliveryFee)} suggested={suggestion?.suggested ?? null} busy={busy} onConfirm={updateFee} />
            ) : null}
            <CancelarCourierButton order={order} onCancelled={() => { void fetchOrder() }} />
          </BottomSheetScrollView>
        </BottomSheet>
          </>
        )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  top: { position: 'absolute', top: 0, left: 16, right: 16, gap: 8 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  locateWrapper: { position: 'absolute', right: 16 },
  locateButton: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  heading: { flex: 1, padding: 14, gap: 5, borderRadius: radius.lg, backgroundColor: Colors.surface },
  routePill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.surface,
  },
  routePillText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  title: { ...typography.bodyBold, color: Colors.textPrimary, fontSize: 18, lineHeight: 25 },
  small: { ...typography.small, color: Colors.textSecondary, lineHeight: 18 },
  text: { ...typography.caption, color: Colors.textPrimary, lineHeight: 21 },
  warningText: { flex: 1, color: Colors.warningText },
  panelDock: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  panel: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 18,
  },
  scroll: { flexShrink: 1 },
  panelContent: { paddingHorizontal: 20, gap: 14, paddingBottom: 8 },
  fixedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fixedRowText: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary, flex: 1 },
  statusSlot: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, marginTop: -6, marginBottom: -6 },
  stops: { gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: Colors.background },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  label: { ...typography.small, color: Colors.primaryText, fontFamily: 'NunitoSans_800ExtraBold', marginBottom: 2 },
  sheetBackground: { backgroundColor: Colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, ...clayShadow },
  sheetHandle: { backgroundColor: Colors.border, width: 44 },
  waitHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inlineHint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintText: { flex: 1, color: Colors.primaryText },
  button: {
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonRow: { flexDirection: 'row', gap: 8 },
  buttonText: { ...typography.bodyBold, color: Colors.white, textAlign: 'center' },
  disabled: { opacity: 0.5 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16, backgroundColor: Colors.background },
})
