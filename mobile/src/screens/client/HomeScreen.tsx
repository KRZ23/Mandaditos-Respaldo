import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native'
import BottomSheet, {
  BottomSheetView,
  BottomSheetScrollView,
  BottomSheetTextInput,
} from '@gorhom/bottom-sheet'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { CenterPinMap } from '../../components/CenterPinMap'
import { AutocompleteInput } from '../../components/AutocompleteInput'
import { ErrandDetailsSheet } from '../../components/ErrandDetailsSheet'
import { MAPS_ENABLED, toLngLat, type CameraRef } from '../../components/MapViewSafe'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useReverseGeocode } from '../../hooks/useReverseGeocode'
import { useRoutePreview } from '../../hooks/useRoutePreview'
import { useErrandDraftStore } from '../../store/errandDraftStore'
import { Colors } from '../../theme/colors'
import { clay, typography, radius, clayShadow } from '../../theme/claymorphism'
import type { Coordinates } from '../../types'

// Posiciones de reposo de la hoja. La baja deja el mapa casi entero a la
// vista para colocar el pin; la alta da sitio a las sugerencias y al detalle.
const PICKING_SNAP_POINTS = ['32%', '62%']
const DETAILS_SNAP_POINTS = ['48%', '88%']

const STEP_COPY = {
  pickup: {
    title: '¿Dónde compramos?',
    subtitle: 'Mueve el mapa para poner el punto en la tienda',
    cta: 'Confirmar punto de compra',
    icon: 'storefront-outline' as const,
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
    subtitle: 'Cuéntanos qué comprar y cuánto gastar',
    cta: '',
    icon: 'receipt-outline' as const,
    color: Colors.primary,
  },
}

export const HomeScreen = () => {
  const step = useErrandDraftStore((s) => s.step)
  const pickupAddress = useErrandDraftStore((s) => s.pickupAddress)
  const pickupCoords = useErrandDraftStore((s) => s.pickupCoords)
  const deliveryAddress = useErrandDraftStore((s) => s.deliveryAddress)
  const deliveryCoords = useErrandDraftStore((s) => s.deliveryCoords)
  const setStep = useErrandDraftStore((s) => s.setStep)
  const setPickup = useErrandDraftStore((s) => s.setPickup)
  const setDelivery = useErrandDraftStore((s) => s.setDelivery)

  const insets = useSafeAreaInsets()
  const { location, refresh } = useDeviceLocation()
  const cameraRef = useRef<CameraRef>(null)
  const sheetRef = useRef<BottomSheet>(null)
  const seededRef = useRef(false)
  const [sheetHeight, setSheetHeight] = useState(260)
  const [containerHeight, setContainerHeight] = useState(0)

  const isPicking = step !== 'details'
  const activeCoords = step === 'delivery' ? deliveryCoords : pickupCoords
  const activeAddress = step === 'delivery' ? deliveryAddress : pickupAddress

  // Solo geocodificamos al revés mientras se está eligiendo un punto: en el
  // paso de detalles el mapa ya no se mueve y sería un request de más.
  const { address: resolvedAddress, isResolving } = useReverseGeocode(isPicking ? activeCoords : null)

  // OSRM solo se consulta al final, con los dos puntos fijos — no en cada
  // arrastre (el demo server admite ~1 req/s).
  const { route, info } = useRoutePreview(
    step === 'details' ? pickupCoords : null,
    step === 'details' ? deliveryCoords : null,
  )

  const moveCameraTo = useCallback((coords: Coordinates) => {
    cameraRef.current?.easeTo({ center: toLngLat(coords), zoom: 16, duration: 500 })
  }, [])

  // Arranque estilo inDrive: al abrir, el punto de compra ya está donde el
  // usuario está parado, con su dirección resuelta, sin tocar nada.
  useEffect(() => {
    if (!location || seededRef.current) return
    seededRef.current = true
    if (useErrandDraftStore.getState().pickupCoords) return
    setPickup('', location)
    moveCameraTo(location)
  }, [location, setPickup, moveCameraTo])

  // Mapa → texto. Leemos el borrador con getState() para no reaccionar a
  // nuestro propio cambio de dirección.
  useEffect(() => {
    if (!resolvedAddress) return
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(resolvedAddress, draft.pickupCoords)
    } else if (draft.step === 'delivery') {
      setDelivery(resolvedAddress, draft.deliveryCoords)
    }
  }, [resolvedAddress, setPickup, setDelivery])

  const handleCenterSettled = useCallback((coords: Coordinates) => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(draft.pickupAddress, coords)
    } else if (draft.step === 'delivery') {
      setDelivery(draft.deliveryAddress, coords)
    }
  }, [setPickup, setDelivery])

  // Texto → mapa. El autocompletado ya trae coordenadas, así que no hay que
  // geocodificar de nuevo.
  const handleSelectSuggestion = useCallback((address: string, coords: Coordinates) => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(address, coords)
    } else {
      setDelivery(address, coords)
    }
    moveCameraTo(coords)
  }, [setPickup, setDelivery, moveCameraTo])

  const handleChangeText = useCallback((text: string) => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      setPickup(text, draft.pickupCoords)
    } else {
      setDelivery(text, draft.deliveryCoords)
    }
  }, [setPickup, setDelivery])

  const handleLocateMe = useCallback(async () => {
    const coords = await refresh()
    handleCenterSettled(coords)
    moveCameraTo(coords)
  }, [refresh, handleCenterSettled, moveCameraTo])

  const handleConfirm = useCallback(() => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'pickup') {
      // La cámara no se mueve al cambiar de paso, así que la entrega arranca
      // sobre el mismo punto — y con su misma dirección, que ya resolvimos.
      setDelivery(draft.pickupAddress, draft.pickupCoords)
      setStep('delivery')
    } else if (draft.step === 'delivery') {
      setStep('details')
    }
  }, [setStep, setDelivery])

  // Al retroceder hay que devolver la cámara al punto de ese paso: si no, el
  // pin aparecería sobre un lugar distinto al que dice el campo.
  const handleBack = useCallback(() => {
    const draft = useErrandDraftStore.getState()
    if (draft.step === 'details') {
      setStep('delivery')
      if (draft.deliveryCoords) moveCameraTo(draft.deliveryCoords)
    } else if (draft.step === 'delivery') {
      setStep('pickup')
      if (draft.pickupCoords) moveCameraTo(draft.pickupCoords)
    }
  }, [setStep, moveCameraTo])

  const snapPoints = useMemo(
    () => (step === 'details' ? DETAILS_SNAP_POINTS : PICKING_SNAP_POINTS),
    [step],
  )

  // Cada paso tiene su propio par de posiciones: al cambiar, la hoja vuelve a
  // la baja para que el mapa quede despejado.
  useEffect(() => {
    sheetRef.current?.snapToIndex(0)
  }, [step])

  // `position` es la coordenada Y del borde superior de la hoja dentro del
  // contenedor; de ahí sale el alto real que tapa del mapa.
  const sheetPositionRef = useRef<number | null>(null)
  const handleSheetChange = useCallback((_index: number, position: number) => {
    sheetPositionRef.current = position
    if (containerHeight > 0) setSheetHeight(Math.max(0, containerHeight - position))
  }, [containerHeight])

  // El primer `onChange` puede llegar antes de que midamos el contenedor; sin
  // esto el `contentInset` del mapa se quedaría con el valor por defecto.
  useEffect(() => {
    const position = sheetPositionRef.current
    if (containerHeight > 0 && position !== null) {
      setSheetHeight(Math.max(0, containerHeight - position))
    }
  }, [containerHeight])

  // Al escribir una dirección aparecen las sugerencias: la hoja sube para que
  // no queden cortadas.
  const handleSearchFocusChange = useCallback((focused: boolean) => {
    if (focused) sheetRef.current?.snapToIndex(1)
  }, [])

  // Con `keyboardBehavior="interactive"` la hoja sube por encima de su snap
  // point al abrirse el teclado, así que `sheetHeight` puede acercarse al alto
  // del contenedor. El área del pin va de `top: 0` a `bottom: inset`: si el
  // inset se come el contenedor, esa área colapsa y el pin queda clipeado —y no
  // reaparece al volver al tab, porque la hoja no re-emite `onChange` si no
  // cambió de posición. Se limita al snap point más alto de la selección, así
  // el comportamiento en reposo no cambia.
  const mapInset =
    containerHeight > 0 ? Math.min(sheetHeight, containerHeight * 0.62) : sheetHeight

  const copy = STEP_COPY[step]
  const canConfirm = Boolean(activeCoords) && activeAddress.trim().length > 0

  const markers = [
    step !== 'pickup' && pickupCoords ? { coords: pickupCoords, color: Colors.mapStore } : null,
    step === 'details' && deliveryCoords ? { coords: deliveryCoords, color: Colors.mapDelivery } : null,
  ].filter((m): m is { coords: Coordinates; color: string } => m !== null)

  const fitPoints =
    step === 'details'
      ? route.length > 0
        ? route
        : [pickupCoords, deliveryCoords].filter((p): p is Coordinates => p !== null)
      : []

  const pickingContent = (
    <>
      {step === 'delivery' && (
        <TouchableOpacity style={styles.fixedRow} onPress={handleBack}>
          <Ionicons name="storefront" size={16} color={Colors.mapStore} />
          <Text style={styles.fixedRowText} numberOfLines={1}>{pickupAddress}</Text>
          <Ionicons name="create-outline" size={16} color={Colors.textDisabled} />
        </TouchableOpacity>
      )}

      <AutocompleteInput
        value={activeAddress}
        onChangeText={handleChangeText}
        onSelectAddress={handleSelectSuggestion}
        placeholder={step === 'pickup' ? 'Busca la tienda o mueve el mapa' : 'Busca la dirección o mueve el mapa'}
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

      <TouchableOpacity
        style={[styles.button, { backgroundColor: copy.color }, !canConfirm && styles.buttonDisabled]}
        onPress={handleConfirm}
        disabled={!canConfirm}
      >
        <Text style={styles.buttonText}>{copy.cta}</Text>
        <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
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
      <CenterPinMap
        style={StyleSheet.absoluteFill}
        // Si ya había un borrador en curso, el mapa abre sobre ese punto y no
        // sobre la ubicación del dispositivo.
        initialCenter={activeCoords ?? location}
        pinColor={copy.color}
        showPin={isPicking}
        onCenterSettled={handleCenterSettled}
        bottomInset={mapInset}
        markers={markers}
        route={route}
        fitPoints={fitPoints}
        cameraRef={cameraRef}
      />

      {/* El mapa va a pantalla completa, así que esta tarjeta flota sobre la
          barra de estado: el inset real evita que quede debajo del notch. */}
      <View style={[styles.topCard, { paddingTop: insets.top + 12 }]} pointerEvents="box-none">
        <View style={styles.topCardInner}>
          {step !== 'pickup' && (
            <TouchableOpacity style={styles.backButton} onPress={handleBack}>
              <Ionicons name="chevron-back" size={20} color={Colors.textPrimary} />
            </TouchableOpacity>
          )}
          <View style={styles.topCardText}>
            <Text style={styles.topTitle}>{copy.title}</Text>
            <Text style={styles.topSubtitle}>{copy.subtitle}</Text>
          </View>
          <View style={styles.steps}>
            {(['pickup', 'delivery', 'details'] as const).map((s) => (
              <View
                key={s}
                style={[styles.stepDot, step === s && { backgroundColor: copy.color, width: 18 }]}
              />
            ))}
          </View>
        </View>
      </View>

      {isPicking && MAPS_ENABLED && (
        <TouchableOpacity
          style={[styles.locateButton, { bottom: mapInset + 16 }]}
          onPress={handleLocateMe}
        >
          <Ionicons name="locate" size={20} color={Colors.primary} />
        </TouchableOpacity>
      )}

      {MAPS_ENABLED ? (
        <BottomSheet
          ref={sheetRef}
          index={0}
          snapPoints={snapPoints}
          // Nunca se cierra del todo: sin hoja no hay forma de seguir el flujo.
          enablePanDownToClose={false}
          // Con snap points explícitos, el dimensionado automático solo añadiría
          // una posición extra que no controlamos.
          enableDynamicSizing={false}
          keyboardBehavior="interactive"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          onChange={handleSheetChange}
          backgroundStyle={styles.sheetBackground}
          handleIndicatorStyle={styles.sheetHandleIndicator}
        >
          {step === 'details' ? (
            <BottomSheetScrollView
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps="handled"
            >
              <ErrandDetailsSheet
                routeInfo={info}
                onBack={handleBack}
                InputComponent={BottomSheetTextInput}
              />
            </BottomSheetScrollView>
          ) : (
            <BottomSheetView style={styles.sheetContent}>{pickingContent}</BottomSheetView>
          )}
        </BottomSheet>
      ) : (
        // Sin mapa (web) una hoja arrastrable no tiene sentido: no hay nada
        // debajo que despejar.
        <View style={styles.sheetNoMap}>
          {step === 'details' ? (
            <ErrandDetailsSheet routeInfo={info} onBack={handleBack} />
          ) : (
            pickingContent
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  topCard: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    // `paddingTop` lo pone el componente con el inset real del dispositivo.
    paddingHorizontal: 16,
  },
  topCardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...clayShadow,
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
  locateButton: {
    position: 'absolute',
    right: 16,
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
    paddingBottom: 24,
    gap: 10,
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
  button: {
    ...clay.buttonPrimary,
    marginTop: 4,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
