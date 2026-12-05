import React, { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DeliveryMap } from './DeliveryMap'
import { useRoutePreview } from '../hooks/useRoutePreview'
import { Colors } from '../theme/colors'
import { typography, radius, spacing } from '../theme/claymorphism'
import { formatCurrency, formatDistance, formatDuration } from '../utils'
import { BID_MAX_MULTIPLIER } from '../config/bids'
import { MIN_FEE } from '../store/errandDraftStore'
import { categoryLabel, deliveryModeLabel } from '../config/errandDetails'
import type { Coordinates, Order } from '../types'
import { HojaModal } from './HojaModal'
import Animated, { ZoomIn } from 'react-native-reanimated'

// ============================================================
// Solicitud: el mandado de cerca, antes de comprometerse (2026-11-09)
// ============================================================
// La lista del inicio es solo para mirar qué hay. Tocar un pedido —mandado o
// Courier— abre esto: la ruta en el mapa (dónde estás, A y B), lo que paga el
// cliente y las direcciones. Recién aquí se acepta por la tarifa publicada o se
// ofrece otra, como en inDrive. "Aceptar" sigue siendo una oferta al precio del
// cliente (ciclo 27): quien elige es el cliente.

/** Cuánto sube cada atajo de "Ofrece tu tarifa", sobre lo que pide el cliente. */
const SUBIDAS = [1, 2, 3] as const

const redondear = (n: number) => Math.round(n * 2) / 2

interface Props {
  /** El pedido a mirar; `null` cierra. */
  order: Order | null
  myCoords: Coordinates | null
  /** Metros hasta el recojo (en línea recta), si hay posición. */
  toPickup?: number
  isOnline: boolean
  /** Mi oferta viva en este pedido, si la tengo. */
  myBid?: { amount: number; expiresAt: string } | null
  clienteRechazoOferta?: boolean
  busy: boolean
  /** Motivo del último rechazo al ofertar, dentro de la hoja. */
  error: string | null
  /** El rechazo fue una regla (penalidad, fuera de línea), no un fallo: ámbar. */
  errorEsRegla?: boolean
  onBid: (amount: number) => void
  /** "Otro monto": la hoja de siempre, con el stepper. */
  onCustomBid: () => void
  onWithdraw: () => void
  onClose: () => void
}

export const SolicitudSheet = ({
  order,
  myCoords,
  toPickup,
  isOnline,
  myBid,
  clienteRechazoOferta = false,
  busy,
  error,
  errorEsRegla = false,
  onBid,
  onCustomBid,
  onWithdraw,
  onClose,
}: Props) => {
  const insets = useSafeAreaInsets()
  // Vibra cuando llega el rechazo con la hoja abierta: es la señal que no se
  // puede perder, y el aviso global no se ve por encima de esta hoja.
  useEffect(() => {
    if (clienteRechazoOferta && order) Vibration.vibrate(400)
  }, [clienteRechazoOferta, order])
  // El pedido se recuerda mientras la hoja se cierra, para que no se vacíe a
  // mitad de la animación.
  const [shown, setShown] = useState<Order | null>(order)
  // 2026-12-05. El mapa de la hoja es de solo mirar; para moverlo se amplía.
  const [mapaAmpliado, setMapaAmpliado] = useState(false)
  useEffect(() => { setMapaAmpliado(false) }, [order?.id])
  useEffect(() => {
    if (order) setShown(order)
  }, [order])

  const o = order ?? shown
  // En un relevo el encargo ya no está en el recojo: está donde lo dejó el
  // repartidor anterior (difuminado hasta aceptar).
  const pickup: Coordinates | null = o
    ? o.isHandoff && o.handoffLat != null && o.handoffLng != null
      ? { latitude: o.handoffLat, longitude: o.handoffLng }
      : o.pickupLat != null && o.pickupLng != null
        ? { latitude: o.pickupLat, longitude: o.pickupLng }
        : null
    : null
  const delivery: Coordinates | null =
    o && o.deliveryLat != null && o.deliveryLng != null ? { latitude: o.deliveryLat, longitude: o.deliveryLng } : null
  const { route, info } = useRoutePreview(pickup, delivery)

  if (!o) return null

  const fee = o.deliveryFee
  const max = Math.max(MIN_FEE, fee * BID_MAX_MULTIPLIER)
  const ofertas = SUBIDAS.map((d) => redondear(fee + d)).filter((v) => v <= max)
  const esCourier = o.orderKind === 'MERCHANT'
  const bloqueado = busy || !isOnline

  // Distancia hasta el recojo y largo del recorrido: en el mapa chico y en el ampliado.
  const chipsDelMapa = (
    <>
      {toPickup !== undefined && (
        <View style={styles.mapaChip}>
          <Ionicons name="navigate" size={13} color={Colors.textPrimary} />
          <Text style={styles.mapaChipTexto}>a {formatDistance(toPickup)} de ti</Text>
        </View>
      )}
      {info && (
        <View style={[styles.mapaChip, styles.mapaChipRuta]}>
          <Ionicons name="flag" size={13} color={Colors.white} />
          <Text style={[styles.mapaChipTexto, styles.mapaChipTextoRuta]}>
            {formatDuration(info.durationSeconds)} · {formatDistance(info.distanceMeters)}
          </Text>
        </View>
      )}
    </>
  )

  return (
    <HojaModal visible={order !== null} onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.fondo, { paddingTop: insets.top + spacing.sm }]}>
        <View style={styles.hoja}>
          <Text style={styles.titulo} accessibilityRole="header">
            {esCourier ? 'Pedido de Courier' : 'Solicitud de mandado'}
          </Text>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingBottom: insets.bottom + spacing.md }}
            showsVerticalScrollIndicator={false}
          >
            {/* El mapa: tú, A (recojo) y B (entrega), con la ruta. Sin gestos
                dentro de la hoja (se peleaban con el desplazamiento); tocarlo
                lo amplía, y ahí sí se arrastra y se hace zoom. */}
            <Pressable
              style={styles.mapa}
              onPress={() => setMapaAmpliado(true)}
              accessibilityRole="button"
              accessibilityLabel="Ampliar el mapa de la ruta"
            >
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <DeliveryMap
                  storeCoords={pickup}
                  deliveryCoords={delivery}
                  currentLocation={myCoords}
                  tripRoute={route}
                  markerStyle="errand"
                  fitAll
                  interactive={false}
                />
              </View>
              <View style={styles.mapaChips} pointerEvents="none">
                {chipsDelMapa}
              </View>
              <View style={styles.ampliar} pointerEvents="none">
                <Ionicons name="expand" size={14} color={Colors.textPrimary} />
                <Text style={styles.mapaChipTexto}>Ampliar</Text>
              </View>
            </Pressable>

            {/* Precio y qué es */}
            <View style={styles.precioFila}>
              <View>
                <Text style={styles.precio}>{formatCurrency(fee)}</Text>
                <Text style={styles.precioNota}>Lo que ofrece el cliente</Text>
              </View>
              <View style={[styles.tipo, esCourier && styles.tipoCourier]}>
                <Ionicons name={esCourier ? 'storefront' : 'cube'} size={14} color={esCourier ? Colors.primaryText : Colors.successText} />
                <Text style={[styles.tipoTexto, { color: esCourier ? Colors.primaryText : Colors.successText }]}>
                  {esCourier ? o.merchantName || 'Courier' : 'Mandado'}
                </Text>
              </View>
            </View>

            {o.itemDescription ? (
              <Text style={styles.descripcion} numberOfLines={3}>
                {o.itemDescription}
              </Text>
            ) : null}

            {/* A → B */}
            <View style={styles.ruta}>
              <View style={styles.rutaFila}>
                <View style={[styles.punto, { backgroundColor: Colors.mapStore }]}>
                  <Text style={styles.puntoLetra}>A</Text>
                </View>
                <Text style={[styles.direccion, o.isHandoff && styles.tachada]} numberOfLines={2}>
                  {o.pickupAddress}
                </Text>
              </View>
              <View style={styles.rutaLinea} />
              <View style={styles.rutaFila}>
                <View style={[styles.punto, { backgroundColor: Colors.textPrimary }]}>
                  <Text style={styles.puntoLetra}>B</Text>
                </View>
                <Text style={styles.direccion} numberOfLines={2}>
                  {o.deliveryAddress}
                </Text>
              </View>
            </View>

            {o.isHandoff && (
              <View style={styles.aviso}>
                <Ionicons name="swap-horizontal" size={16} color={Colors.warningText} />
                <Text style={styles.avisoTexto}>
                  Encargo ya recogido: búscalo donde está el repartidor anterior
                  {o.handoffIsApproximate ? ' (el punto exacto lo ves al aceptar)' : ''}.
                </Text>
              </View>
            )}

            {/* Lo que el cliente dejó dicho: decide antes de aceptar. */}
            {!esCourier && (
              <View style={styles.etiquetas}>
                {categoryLabel(o.itemCategory) ? (
                  <Text style={styles.etiqueta}>{categoryLabel(o.itemCategory)}</Text>
                ) : null}
                <Text style={styles.etiqueta}>{deliveryModeLabel(o.deliveryMode)}</Text>
                {o.recipientType === 'OTHER' ? <Text style={styles.etiqueta}>Para otra persona</Text> : null}
              </View>
            )}
            {o.driverNotes ? (
              <View style={styles.nota}>
                <Ionicons name="chatbubble-ellipses-outline" size={15} color={Colors.textSecondary} />
                <Text style={styles.notaTexto}>{o.driverNotes}</Text>
              </View>
            ) : null}

            <View style={styles.separador} />

            {!isOnline && (
              <View style={styles.aviso}>
                <Ionicons name="power" size={16} color={Colors.warningText} />
                <Text style={styles.avisoTexto}>Ponte en línea (interruptor de arriba) para aceptar u ofertar.</Text>
              </View>
            )}

            {error ? (
              <View style={[styles.error, errorEsRegla && styles.errorRegla]} accessibilityLiveRegion="assertive">
                <Ionicons
                  name={errorEsRegla ? 'time-outline' : 'alert-circle'}
                  size={16}
                  color={errorEsRegla ? Colors.warningText : Colors.errorText}
                />
                <Text style={[styles.errorTexto, errorEsRegla && styles.errorTextoRegla]}>{error}</Text>
              </View>
            ) : null}

            {/* 2026-11-12: el aviso global (toast) se dibuja DEBAJO de esta
                hoja —en iOS un Modal tapa todo—, así que el rechazo se dice acá,
                grande y con vibración, o el repartidor no se entera. */}
            {clienteRechazoOferta && !myBid && (
              <Animated.View
                entering={ZoomIn.springify().damping(14)}
                style={styles.rechazo}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
              >
                <View style={styles.rechazoIcono}>
                  <Ionicons name="close" size={20} color={Colors.white} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.rechazoTitulo}>El cliente rechazó tu oferta</Text>
                  <Text style={styles.rechazoTexto}>Puedes ofrecer otro precio o pasar a otro mandado.</Text>
                </View>
              </Animated.View>
            )}

            {myBid ? (
              // Ya ofertó: lo que queda es esperar a que el cliente elija.
              <View style={styles.esperando}>
                <ActivityIndicator size="small" color={Colors.primary} />
                <View style={styles.flex}>
                  <Text style={styles.esperandoTitulo}>Ofertaste {formatCurrency(myBid.amount)}</Text>
                  <Text style={styles.esperandoTexto}>Esperando a que el cliente elija.</Text>
                </View>
                <TouchableOpacity onPress={onWithdraw} disabled={busy} accessibilityRole="button" style={styles.retirar}>
                  <Text style={styles.retirarTexto}>Retirar</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.aceptar, bloqueado && styles.deshabilitado]}
                  onPress={() => onBid(fee)}
                  disabled={bloqueado}
                  accessibilityRole="button"
                  accessibilityLabel={`Aceptar por ${formatCurrency(fee)}`}
                >
                  {busy ? (
                    <ActivityIndicator color={Colors.white} />
                  ) : (
                    <Text style={styles.aceptarTexto} textBreakStrategy="simple">
                      Aceptar por {formatCurrency(fee)}
                    </Text>
                  )}
                </TouchableOpacity>

                <Text style={styles.ofreceTitulo}>Ofrece tu tarifa</Text>
                <View style={styles.ofertas}>
                  {ofertas.map((monto) => (
                    <TouchableOpacity
                      key={monto}
                      style={[styles.oferta, bloqueado && styles.deshabilitado]}
                      onPress={() => onBid(monto)}
                      disabled={bloqueado}
                      accessibilityRole="button"
                      accessibilityLabel={`Ofrecer ${formatCurrency(monto)}`}
                    >
                      <Text style={styles.ofertaTexto}>{formatCurrency(monto)}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={[styles.oferta, styles.ofertaOtro, bloqueado && styles.deshabilitado]}
                    onPress={onCustomBid}
                    disabled={bloqueado}
                    accessibilityRole="button"
                    accessibilityLabel="Ofrecer otro monto"
                  >
                    <Ionicons name="create-outline" size={16} color={Colors.primaryText} />
                    <Text style={styles.ofertaTexto}>Otro</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            <Pressable onPress={onClose} accessibilityRole="button" style={styles.omitir}>
              <Text style={styles.omitirTexto}>{myBid ? 'Cerrar' : 'Omitir'}</Text>
            </Pressable>
          </ScrollView>

          {mapaAmpliado && (
            <View style={styles.mapaGrande}>
              <DeliveryMap
                storeCoords={pickup}
                deliveryCoords={delivery}
                currentLocation={myCoords}
                tripRoute={route}
                markerStyle="errand"
                fitAll
              />
              <TouchableOpacity
                style={styles.cerrarMapa}
                onPress={() => setMapaAmpliado(false)}
                accessibilityRole="button"
                accessibilityLabel="Cerrar el mapa"
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={Colors.textPrimary} />
              </TouchableOpacity>
              <View style={[styles.mapaChips, styles.mapaChipsGrande]} pointerEvents="none">
                {chipsDelMapa}
              </View>
            </View>
          )}
        </View>
      </View>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fondo: {
    flex: 1,
    paddingHorizontal: spacing.sm + 4,
  },
  hoja: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    overflow: 'hidden',
  },
  titulo: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    textAlign: 'center',
    marginBottom: spacing.sm + 4,
  },
  mapa: {
    height: 290,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: Colors.background,
  },
  mapaChips: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  mapaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    boxShadow: `0 2px 8px ${Colors.textPrimary}26`,
  },
  mapaChipRuta: { backgroundColor: Colors.textPrimary },
  ampliar: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    boxShadow: `0 2px 8px ${Colors.textPrimary}26`,
  },
  // Ocupa la hoja entera, por encima del contenido que se desplaza.
  mapaGrande: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: Colors.background,
  },
  mapaChipsGrande: { top: 16, right: 72 },
  cerrarMapa: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    boxShadow: `0 2px 8px ${Colors.textPrimary}26`,
  },
  mapaChipTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  mapaChipTextoRuta: { color: Colors.white },
  precioFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  precio: {
    ...typography.metric,
    color: Colors.textPrimary,
  },
  precioNota: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  tipo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: Colors.successBg,
    maxWidth: '50%',
  },
  tipoCourier: { backgroundColor: Colors.chipBg },
  tipoTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  descripcion: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    marginTop: spacing.sm,
  },
  ruta: {
    marginTop: spacing.md,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  rutaFila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rutaLinea: {
    width: 2,
    height: 14,
    backgroundColor: Colors.border,
    marginLeft: 10,
    marginVertical: 2,
  },
  punto: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  puntoLetra: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
  },
  direccion: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  tachada: { textDecorationLine: 'line-through', color: Colors.textSecondary },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm },
  etiqueta: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textSecondary,
    backgroundColor: Colors.background,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  nota: {
    flexDirection: 'row',
    gap: 8,
    marginTop: spacing.sm,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  notaTexto: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  aviso: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    marginTop: spacing.sm,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.warningBg,
  },
  avisoTexto: { ...typography.caption, color: Colors.warningText, flex: 1 },
  rechazo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    backgroundColor: Colors.errorSurface,
    borderColor: Colors.errorBorder,
  },
  rechazoIcono: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rechazoTitulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.errorText },
  rechazoTexto: { ...typography.small, color: Colors.textPrimary, marginTop: 1 },
  separador: { height: 1, backgroundColor: Colors.border, marginVertical: spacing.md },
  error: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.errorBg,
    marginBottom: spacing.sm,
  },
  errorTexto: { ...typography.caption, color: Colors.errorText, flex: 1 },
  errorRegla: { backgroundColor: Colors.warningBg },
  errorTextoRegla: { color: Colors.warningText },
  aceptar: {
    minHeight: 56,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aceptarTexto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 19,
    color: Colors.white,
  },
  deshabilitado: { opacity: 0.45 },
  ofreceTitulo: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  ofertas: { flexDirection: 'row', gap: 8 },
  oferta: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  ofertaOtro: { backgroundColor: Colors.surface },
  ofertaTexto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  esperando: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
  },
  esperandoTitulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold' },
  esperandoTexto: { ...typography.small, color: Colors.textSecondary },
  retirar: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  retirarTexto: { ...typography.bodyBold, color: Colors.errorText },
  omitir: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  omitirTexto: { ...typography.bodyBold, color: Colors.textSecondary },
})
