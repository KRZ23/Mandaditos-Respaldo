import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRoute, type RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { AppHeader } from '../../components/AppHeader'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ScreenState } from '../../components/ScreenState'
import { UserAvatar } from '../../components/UserAvatar'
import { orderService } from '../../services'
import type { DriverHistoryDetail } from '../../services/orderService'
import { useNavigationRoute } from '../../hooks/useNavigationRoute'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { categoryLabel } from '../../config/errandDetails'
import { errorMessage } from '../../utils/errorMessage'
import { formatCurrency, formatDistance } from '../../utils'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing, typography } from '../../theme/claymorphism'
import type { Coordinates } from '../../types'
import type { RootStackParamList } from '../../types/navigation'

type Icono = keyof typeof Ionicons.glyphMap

const PAGO: Record<string, string> = { EFECTIVO: 'Efectivo', YAPE: 'Yape', PLIN: 'Plin', TARJETA: 'Tarjeta' }

const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' }) : null
const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' }) : null
const minutosEntre = (a: string | null, b: string | null) =>
  a && b ? Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 60_000)) : null

const punto = (lat: number | null, lng: number | null): Coordinates | null =>
  lat != null && lng != null ? { latitude: lat, longitude: lng } : null

/**
 * Un mandado del historial del repartidor (2026-11-12): el viaje de A a B en
 * el mapa, cuándo pasó cada cosa, a quién se lo llevó, lo que cobró y lo que
 * le dejaron de calificación. Antes el historial era solo una lista.
 */
export const HistoryDetailScreen = () => {
  const { orderId } = useRoute<RouteProp<RootStackParamList, 'DriverHistoryDetail'>>().params
  const bottomSpace = useBottomSpace()
  const [d, setD] = useState<DriverHistoryDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setError(null)
    try {
      setD(await orderService.getDriverHistoryDetail(orderId))
    } catch (err) {
      setError(errorMessage(err, 'No pudimos cargar el mandado'))
    }
  }, [orderId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const recojo = d ? punto(d.pickupLat, d.pickupLng) : null
  const entrega = d ? punto(d.deliveryLat, d.deliveryLng) : null
  const ruta = useNavigationRoute(recojo, entrega)

  if (!d || error) {
    return (
      <View style={styles.container}>
        <AppHeader title="Mandado" leading="back" />
        <ScreenState loading={!d && !error} error={error} onRetry={cargar} />
      </View>
    )
  }

  const esComida = d.orderKind === 'MERCHANT'
  const titulo = esComida ? `Pedido de ${d.merchantName ?? 'comercio'}` : d.description || categoryLabel(d.category) || 'Mandado'
  const confirmado = d.status === 'COMPLETED_CONFIRMED'
  const duracion = minutosEntre(d.assignedAt, d.deliveredAt)

  const momentos: { icono: Icono; texto: string; cuando: string | null }[] = [
    { icono: 'checkmark-circle', texto: 'Te eligieron', cuando: d.assignedAt },
    { icono: 'cube', texto: esComida ? 'Llegaste al local' : 'Llegaste al recojo', cuando: d.arrivedAt },
    { icono: 'navigate', texto: 'Saliste a la entrega', cuando: d.pickedUpAt },
    { icono: 'flag', texto: 'Entregaste', cuando: d.deliveredAt },
  ]

  return (
    <View style={styles.container}>
      <AppHeader title="Mandado" subtitle={fecha(d.deliveredAt) ?? undefined} leading="back" />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace.scroll }]} showsVerticalScrollIndicator={false}>
        {/* El viaje entero, de A a B. */}
        <View style={[styles.mapa, clayShadow]}>
          <DeliveryMap
            storeCoords={recojo}
            deliveryCoords={entrega}
            currentLocation={null}
            tripRoute={ruta}
            markerStyle="errand"
            fitAll
            // Vive dentro del scroll: con gestos, arrastrar el mapa y
            // desplazar la pantalla se pelean.
            interactive={false}
          />
        </View>

        <View style={[styles.card, clayShadow]}>
          <View style={styles.filaEntre}>
            <View style={styles.flex}>
              <Text style={styles.titulo} numberOfLines={2}>{titulo}</Text>
              {esComida && d.description ? <Text style={styles.sub} numberOfLines={2}>{d.description}</Text> : null}
            </View>
            <View style={[styles.chip, confirmado ? styles.chipOk : styles.chipEspera]}>
              <Text style={[styles.chipTexto, { color: confirmado ? Colors.successText : Colors.warningText }]}>
                {confirmado ? 'Confirmado' : 'Sin confirmar'}
              </Text>
            </View>
          </View>

          <View style={styles.cifras}>
            <Cifra valor={formatCurrency(d.fee)} etiqueta="Tu tarifa" />
            <Cifra valor={d.routeKm != null ? formatDistance(d.routeKm * 1000) : '—'} etiqueta="Recorrido" />
            <Cifra valor={duracion != null ? `${duracion} min` : '—'} etiqueta="Duración" />
          </View>
          {d.paymentMethod ? (
            <Text style={styles.nota}>
              {esComida ? 'La comida ya estaba pagada; cobraste solo el reparto' : `Cobro: ${PAGO[d.paymentMethod] ?? d.paymentMethod}`}
            </Text>
          ) : null}
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Recorrido</Text>
          <Parada color={Colors.mapStore} icono="cube" etiqueta={esComida ? `Recojo · ${d.merchantName ?? 'Local'}` : 'Recojo'} direccion={d.pickupAddress} />
          <View style={styles.conector} />
          <Parada color={Colors.mapDelivery} icono="flag" etiqueta="Entrega" direccion={d.deliveryAddress} />
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Cómo fue</Text>
          {momentos.map((m, i) => (
            <View key={m.texto} style={styles.momento}>
              <View style={styles.momentoRiel}>
                <View style={[styles.momentoIcono, !m.cuando && styles.momentoIconoVacio]}>
                  <Ionicons name={m.icono} size={14} color={m.cuando ? Colors.white : Colors.textDisabled} />
                </View>
                {i < momentos.length - 1 ? <View style={styles.momentoLinea} /> : null}
              </View>
              <Text style={[styles.momentoTexto, !m.cuando && styles.momentoTextoVacio]}>{m.texto}</Text>
              <Text style={styles.momentoHora}>{hora(m.cuando) ?? '—'}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Cliente</Text>
          <View style={styles.cliente}>
            <UserAvatar
              userId={d.client.id}
              photoFileName={d.client.photoFileName}
              firstName={d.client.name.split(' ')[0]}
              lastName={d.client.name.split(' ')[1]}
              size={48}
            />
            <Text style={[styles.titulo, styles.flex]}>{d.client.name}</Text>
          </View>

          <View style={styles.divisor} />
          {d.review ? (
            <View accessibilityLabel={`Te calificó con ${d.review.rating} de 5`}>
              <View style={styles.estrellas}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Ionicons key={n} name={n <= d.review!.rating ? 'star' : 'star-outline'} size={22} color={Colors.warning} />
                ))}
                <Text style={styles.ratingTexto}>{d.review.rating}.0</Text>
              </View>
              {d.review.comment ? (
                <Text style={styles.comentario}>“{d.review.comment}”</Text>
              ) : (
                <Text style={styles.nota}>Te calificó sin dejar comentario.</Text>
              )}
            </View>
          ) : (
            <Text style={styles.nota}>
              {confirmado ? 'No dejó calificación.' : 'Todavía no confirma que lo recibió.'}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  )
}

const Cifra = ({ valor, etiqueta }: { valor: string; etiqueta: string }) => (
  <View style={styles.cifra}>
    <Text style={styles.cifraValor}>{valor}</Text>
    <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
  </View>
)

const Parada = ({ color, icono, etiqueta, direccion }: { color: string; icono: Icono; etiqueta: string; direccion: string | null }) => (
  <View style={styles.parada}>
    <View style={[styles.paradaIcono, { backgroundColor: color }]}>
      <Ionicons name={icono} size={14} color={Colors.white} />
    </View>
    <View style={styles.flex}>
      <Text style={styles.paradaEtiqueta}>{etiqueta}</Text>
      <Text style={styles.paradaDireccion}>{direccion ?? '—'}</Text>
    </View>
  </View>
)

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: 12 },
  mapa: { height: 220, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: Colors.surface },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  filaEntre: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  titulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  sub: { ...typography.caption, color: Colors.textSecondary, marginTop: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full },
  chipOk: { backgroundColor: Colors.successBg },
  chipEspera: { backgroundColor: Colors.warningBg },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold' },
  cifras: { flexDirection: 'row', marginTop: 14, gap: 8 },
  cifra: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: Colors.background },
  cifraValor: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  cifraEtiqueta: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  nota: { ...typography.small, color: Colors.textSecondary, marginTop: 10 },
  seccion: { ...typography.bodyBold, color: Colors.textPrimary, marginBottom: 12 },
  parada: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  paradaIcono: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  paradaEtiqueta: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textSecondary },
  paradaDireccion: { ...typography.caption, color: Colors.textPrimary, marginTop: 1 },
  conector: { width: 2, height: 14, backgroundColor: Colors.border, marginLeft: 13, marginVertical: 2 },
  momento: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 40 },
  momentoRiel: { alignItems: 'center', width: 26 },
  momentoIcono: { width: 26, height: 26, borderRadius: 13, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
  momentoIconoVacio: { backgroundColor: Colors.surface, borderWidth: 2, borderColor: Colors.border },
  momentoLinea: { width: 2, flex: 1, minHeight: 12, backgroundColor: Colors.success },
  momentoTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary, flex: 1, marginTop: 4 },
  momentoTextoVacio: { color: Colors.textDisabled },
  momentoHora: { ...typography.caption, color: Colors.textSecondary, marginTop: 4, fontVariant: ['tabular-nums'] },
  cliente: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divisor: { height: 1, backgroundColor: Colors.border, marginVertical: 14 },
  estrellas: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  ratingTexto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary, marginLeft: 8 },
  comentario: { ...typography.body, color: Colors.textPrimary, fontStyle: 'italic', marginTop: 10 },
})
