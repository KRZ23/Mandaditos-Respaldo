import React, { useCallback, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { AppHeader } from '../../components/AppHeader'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { orderService } from '../../services'
import type { DriverHistoryItem } from '../../services/orderService'
import { categoryLabel } from '../../config/errandDetails'
import { notifyError } from '../../utils/errorMessage'
import { formatCurrency, formatDate } from '../../utils'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing, typography } from '../../theme/claymorphism'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * Historial del repartidor (2026-11-09): los mandados que entregó, del más
 * nuevo al más viejo, de 30 en 30. Antes no tenía dónde verlos: Ganancias
 * suma, pero no dice qué llevó ni a dónde.
 */
export const HistoryScreen = () => {
  const bottomSpace = useBottomSpace()
  const [items, setItems] = useState<DriverHistoryItem[]>([])
  const [cargado, setCargado] = useState(false)
  const [refrescando, setRefrescando] = useState(false)
  const [cargandoMas, setCargandoMas] = useState(false)
  const [hayMas, setHayMas] = useState(true)
  const pidiendo = useRef(false)

  const cargar = useCallback(async () => {
    try {
      const data = await orderService.getDriverHistory()
      setItems(data)
      setHayMas(data.length === 30)
    } catch (err) {
      notifyError(err, 'No pudimos cargar tu historial')
    } finally {
      setCargado(true)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void cargar()
    }, [cargar]),
  )

  const masViejos = async () => {
    const ultimo = items[items.length - 1]?.deliveredAt
    if (!hayMas || !ultimo || pidiendo.current) return
    pidiendo.current = true
    setCargandoMas(true)
    try {
      const data = await orderService.getDriverHistory(ultimo)
      setItems((prev) => [...prev, ...data.filter((d) => !prev.some((p) => p.id === d.id))])
      setHayMas(data.length === 30)
    } catch (err) {
      notifyError(err, 'No pudimos cargar más mandados')
    } finally {
      pidiendo.current = false
      setCargandoMas(false)
    }
  }

  const refrescar = async () => {
    setRefrescando(true)
    await cargar()
    setRefrescando(false)
  }

  const total = items.reduce((s, i) => s + i.fee, 0)

  return (
    <View style={styles.container}>
      <AppHeader title="Historial" subtitle="Los mandados que entregaste" />
      {!cargado ? (
        <RowListSkeleton count={5} lines={3} label="Cargando tu historial" style={styles.lista} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
          refreshControl={<RefreshControl refreshing={refrescando} onRefresh={refrescar} tintColor={Colors.primary} />}
          onEndReached={masViejos}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            items.length > 0 ? (
              <Text style={styles.resumen}>
                {items.length}
                {hayMas ? '+' : ''} {items.length === 1 ? 'mandado' : 'mandados'} · {formatCurrency(total)} en tarifas
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              icon="time-outline"
              title="Todavía no entregaste mandados"
              subtitle="Cuando termines uno, aparece aquí."
            />
          }
          ListFooterComponent={cargandoMas ? <ActivityIndicator color={Colors.primary} style={styles.mas} /> : null}
          renderItem={({ item }) => <TarjetaHistorial item={item} />}
        />
      )}
    </View>
  )
}

const TarjetaHistorial = ({ item }: { item: DriverHistoryItem }) => {
  const navigation = useNavigation<any>()
  const titulo =
    item.orderKind === 'MERCHANT'
      ? `Pedido de ${item.merchantName ?? 'comercio'}`
      : item.description || categoryLabel(item.category) || 'Mandado'
  const confirmado = item.status === 'COMPLETED_CONFIRMED'
  return (
    // 2026-11-12: toda la tarjeta lleva al detalle (mapa, horarios, cliente y calificación).
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${titulo}, ver detalle`}
      activeOpacity={0.85}
      style={styles.tarjeta}
      onPress={() => navigation.navigate('DriverHistoryDetail', { orderId: item.id })}
    >
      <View style={styles.fila}>
        <View style={styles.flex}>
          <Text style={styles.titulo} numberOfLines={1}>
            {titulo}
          </Text>
          <Text style={styles.meta}>
            {item.deliveredAt ? formatDate(item.deliveredAt) : 'Entregado'}
            {item.clientName ? ` · ${item.clientName}` : ''}
          </Text>
        </View>
        <Text style={styles.monto}>{formatCurrency(item.fee)}</Text>
      </View>

      <View style={styles.ruta}>
        <View style={styles.puntoFila}>
          <View style={[styles.punto, { backgroundColor: Colors.mapStore }]} />
          <Text style={styles.direccion} numberOfLines={1}>
            {item.pickupAddress ?? 'Recojo'}
          </Text>
        </View>
        <View style={styles.puntoFila}>
          <View style={[styles.punto, { backgroundColor: Colors.mapDelivery }]} />
          <Text style={styles.direccion} numberOfLines={1}>
            {item.deliveryAddress ?? 'Entrega'}
          </Text>
        </View>
      </View>

      <View style={styles.pie}>
        <View style={[styles.estado, confirmado ? styles.estadoOk : styles.estadoEspera]}>
          <Text style={[styles.estadoTexto, { color: confirmado ? Colors.successText : Colors.warningText }]}>
            {confirmado ? 'Confirmado' : 'Esperando confirmación'}
          </Text>
        </View>
        {item.rating ? (
          <View style={styles.estrellas} accessibilityLabel={`Calificación ${item.rating} de 5`}>
            <Ionicons name="star" size={14} color={Colors.warning} />
            <Text style={styles.ratingTexto}>{item.rating}</Text>
          </View>
        ) : null}
      </View>
      {item.comment ? (
        <Text style={styles.comentario} numberOfLines={2}>
          “{item.comment}”
        </Text>
      ) : null}
      <View style={styles.verDetalle}>
        <Text style={styles.verDetalleTexto}>Ver detalle</Text>
        <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
      </View>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  lista: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  resumen: {
    ...typography.caption,
    color: Colors.textSecondary,
    marginBottom: spacing.sm,
  },
  mas: { marginVertical: spacing.md },
  tarjeta: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm + 4,
    gap: 10,
    ...clayShadow,
  },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  meta: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  monto: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  ruta: { gap: 6 },
  puntoFila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  punto: { width: 8, height: 8, borderRadius: 4 },
  direccion: { ...typography.caption, color: Colors.textPrimary, flex: 1 },
  pie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  estado: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full },
  estadoOk: { backgroundColor: Colors.successBg },
  estadoEspera: { backgroundColor: Colors.warningBg },
  estadoTexto: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold' },
  estrellas: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ratingTexto: { ...typography.caption, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  comentario: { ...typography.caption, color: Colors.textSecondary, fontStyle: 'italic' },
  verDetalle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  verDetalleTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.primaryText },
})
