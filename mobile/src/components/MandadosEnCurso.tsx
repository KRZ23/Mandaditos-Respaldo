import React from 'react'
import { View, Text, Pressable, TouchableOpacity, ScrollView, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { HojaModal } from './HojaModal'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow, spacing } from '../theme/claymorphism'
import { formatCurrency } from '../utils'
import type { Order, OrderStatus } from '../types'

// ============================================================
// Los mandados en curso del cliente (2026-11-12)
// ============================================================
// Desde que un cliente puede tener varios mandados vivos, el aviso del mapa no
// puede llevar a "el" seguimiento: hay que elegir cuál. Tarjeta compacta con el
// conteo (misma forma que `ActiveOrderBanner`) y hoja con cada uno y su estado
// (mismo esquema que `OrderActionsSheet`, sobre `HojaModal`).

const ESTADO: Partial<Record<OrderStatus, { texto: string; icono: keyof typeof Ionicons.glyphMap; color: string }>> = {
  PENDING_ASSIGNMENT: { texto: 'Buscando repartidor', icono: 'radio-outline', color: Colors.warningText },
  ASSIGNED: { texto: 'El repartidor va al recojo', icono: 'bicycle', color: Colors.primaryText },
  PICKED_UP: { texto: 'Tu encargo ya fue recogido', icono: 'cube-outline', color: Colors.primaryText },
  IN_TRANSIT: { texto: 'Va en camino a la entrega', icono: 'navigate-outline', color: Colors.primaryText },
  DELIVERED: { texto: 'Entregado: falta que lo confirmes', icono: 'checkmark-circle-outline', color: Colors.successText },
}

interface BannerProps {
  mandados: Order[]
  /** Mensajes sin leer, sumados entre todos. */
  unreadCount?: number
  onPress: () => void
}

/** El aviso del mapa cuando hay más de un mandado (o uno que todavía busca). */
export const MandadosEnCursoBanner = ({ mandados, unreadCount = 0, onPress }: BannerProps) => {
  const total = mandados.length
  const buscando = mandados.filter((o) => o.status === 'PENDING_ASSIGNMENT').length
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${total} ${total === 1 ? 'mandado en curso' : 'mandados en curso'}. Toca para verlos`}
      style={styles.banner}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={styles.icono}>
        <Ionicons name="bicycle" size={18} color={Colors.primary} />
        <View style={[styles.insignia, unreadCount > 0 && styles.insigniaChat]}>
          <Text style={styles.insigniaTexto}>{unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : total}</Text>
        </View>
      </View>
      <View style={styles.flex}>
        <Text style={styles.titulo} numberOfLines={1}>
          {total === 1 ? '1 mandado en curso' : `${total} mandados en curso`}
        </Text>
        <Text style={styles.subtitulo} numberOfLines={1}>
          {buscando > 0
            ? `${buscando} ${buscando === 1 ? 'busca' : 'buscan'} repartidor · Toca para verlos`
            : 'Toca para elegir cuál seguir'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
    </TouchableOpacity>
  )
}

interface SheetProps {
  visible: boolean
  mandados: Order[]
  unreadByOrder: Record<string, number>
  onClose: () => void
  onPick: (order: Order) => void
}

/** La hoja con cada mandado: el que busca vuelve a su espera; el que tiene repartidor, a su seguimiento. */
export const MandadosEnCursoSheet = ({ visible, mandados, unreadByOrder, onClose, onPick }: SheetProps) => {
  const insets = useSafeAreaInsets()
  // La última lista mostrada sigue en pantalla mientras la hoja sale.
  const [ultima, setUltima] = React.useState(mandados)
  React.useEffect(() => {
    if (mandados.length > 0) setUltima(mandados)
  }, [mandados])
  const items = mandados.length > 0 ? mandados : ultima

  return (
    <HojaModal visible={visible} onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessible={false} style={styles.fondo} onPress={onClose}>
        <Pressable accessible={false} style={[styles.hoja, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.agarre} />
          <View style={styles.encabezado}>
            <Text style={styles.hojaTitulo}>Tus mandados en curso</Text>
            <Text style={styles.hojaSubtitulo}>Elige cuál quieres ver.</Text>
          </View>

          <ScrollView style={styles.lista} contentContainerStyle={styles.listaContenido} showsVerticalScrollIndicator={false}>
            {items.map((o) => {
              const estado = ESTADO[o.status]
              const sinLeer = unreadByOrder[o.id] ?? 0
              return (
                <TouchableOpacity
                  key={o.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.itemDescription}. ${estado?.texto ?? ''}`}
                  style={styles.fila}
                  onPress={() => onPick(o)}
                >
                  <View style={styles.filaIcono}>
                    <Ionicons name={estado?.icono ?? 'cube-outline'} size={18} color={estado?.color ?? Colors.textSecondary} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.filaTitulo} numberOfLines={1}>{o.itemDescription}</Text>
                    <Text style={[styles.filaEstado, { color: estado?.color ?? Colors.textSecondary }]} numberOfLines={1}>
                      {estado?.texto ?? o.status}
                    </Text>
                    <Text style={styles.filaRuta} numberOfLines={1}>{o.deliveryAddress}</Text>
                  </View>
                  <View style={styles.filaDerecha}>
                    <Text style={styles.filaTarifa}>{formatCurrency(o.deliveryFee)}</Text>
                    {sinLeer > 0 && (
                      <View style={styles.chatInsignia}>
                        <Ionicons name="chatbubble" size={10} color={Colors.white} />
                        <Text style={styles.chatTexto}>{sinLeer > 9 ? '9+' : sinLeer}</Text>
                      </View>
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // ── Aviso (misma forma que ActiveOrderBanner) ──
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  icono: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  insignia: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
  },
  insigniaChat: { backgroundColor: Colors.error },
  insigniaTexto: {
    ...typography.small,
    fontSize: 10,
    lineHeight: 12,
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  titulo: { ...typography.bodyBold },
  subtitulo: { ...typography.caption, color: Colors.textSecondary },
  // ── Hoja (mismo esquema que OrderActionsSheet) ──
  fondo: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
    maxHeight: '80%',
    ...clayShadow,
  },
  agarre: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.border,
    marginBottom: 8,
  },
  encabezado: { gap: 4, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: Colors.border },
  hojaTitulo: { ...typography.title },
  hojaSubtitulo: { ...typography.caption, color: Colors.textSecondary },
  lista: { flexGrow: 0 },
  listaContenido: { gap: 10, paddingVertical: 4 },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 64,
  },
  filaIcono: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  filaTitulo: { ...typography.bodyBold },
  filaEstado: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  filaRuta: { ...typography.caption, color: Colors.textSecondary },
  filaDerecha: { alignItems: 'flex-end', gap: spacing.xs },
  filaTarifa: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700', color: Colors.successText },
  chatInsignia: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: Colors.error,
  },
  chatTexto: { fontSize: 10, fontFamily: 'NunitoSans_700Bold', color: Colors.white },
})
