import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { REFUND_STATUS_LABELS, type AdminRefund } from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { formatCurrency } from '../../utils'

/**
 * Reembolsos de comida (ciclo 81).
 *
 * Cancelar un pedido pagado —el local por un incidente, o el admin— devuelve el
 * dinero solo, desde la cuenta de Mercado Pago del comercio. Cuando eso falla
 * (cuenta desconectada, Mercado Pago caído) queda acá como "Falló" y llega una
 * push al equipo: es dinero de un cliente y alguien tiene que reintentarlo.
 */

const CULPA: Record<AdminRefund['fault'], string> = {
  MERCHANT: 'del local',
  DRIVER: 'del repartidor',
  PLATFORM: 'de la plataforma',
}

export const ReembolsosScreen = () => {
  const bottomSpace = useBottomSpace()
  const [soloFallidos, setSoloFallidos] = React.useState(true)
  const [lista, setLista] = React.useState<AdminRefund[]>([])
  // En `true` desde el arranque: la lectura sale al enfocar, y en el primer
  // render la lista vacía decía "Bandeja vacía" antes de haber preguntado.
  const [cargando, setCargando] = React.useState(true)
  const [reintentando, setReintentando] = React.useState<AdminRefund | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      setLista(await adminService.refunds(soloFallidos ? 'FAILED' : undefined))
    } catch (err) {
      notifyError(err, 'No se pudieron cargar los reembolsos')
    } finally {
      setCargando(false)
    }
  }, [soloFallidos])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const reintentar = async (motivo: string) => {
    if (!reintentando) return
    setEnviando(true)
    setError(null)
    try {
      await adminService.retryRefund(reintentando.id, motivo)
      notify.success('Reembolso reenviado a Mercado Pago')
      setReintentando(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo reintentar'))
    } finally {
      setEnviando(false)
    }
  }

  const render = ({ item }: { item: AdminRefund }) => (
    <View style={styles.tarjeta}>
      <View style={styles.cabecera}>
        <Text style={styles.monto}>{formatCurrency(item.amount)}</Text>
        <Text style={[styles.estado, item.status === 'FAILED' && styles.estadoFallo]}>
          {REFUND_STATUS_LABELS[item.status]}
        </Text>
      </View>
      <Text style={styles.linea}>
        {item.merchantName ?? 'Comercio'} · pedido #{item.orderId.slice(0, 8)} · {item.kind === 'TOTAL' ? 'total' : 'parcial'}
      </Text>
      <Text style={styles.meta}>
        Culpa {CULPA[item.fault]} · lo absorbe {item.borneBy === 'MERCHANT' ? 'el local' : 'la plataforma'} · {item.method}
      </Text>
      <Text style={styles.notas}>{item.notes}</Text>
      <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString('es-PE', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })}</Text>
      {item.status === 'FAILED' && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.boton}
          onPress={() => {
            setError(null)
            setReintentando(item)
          }}
        >
          <Ionicons name="refresh" size={16} color={Colors.primary} />
          <Text style={styles.botonTexto}>Reintentar</Text>
        </TouchableOpacity>
      )}
    </View>
  )

  return (
    <View style={styles.container}>
      <AppHeader title="Reembolsos" />
      <View style={styles.filtros}>
        {[true, false].map((v) => (
          <TouchableOpacity accessibilityRole="button"
            key={String(v)}
            style={[styles.filtro, soloFallidos === v && styles.filtroActivo]}
            onPress={() => setSoloFallidos(v)}
          >
            <Text style={[styles.filtroTexto, soloFallidos === v && styles.filtroTextoActivo]}>
              {v ? 'Fallidos' : 'Todos'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={lista}
        keyExtractor={(r) => r.id}
        renderItem={render}
        contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />}
        ListEmptyComponent={
          cargando ? (
            <RowListSkeleton label="Cargando reembolsos" />
          ) : (
            <EmptyState
              icon="checkmark-done-outline"
              title={soloFallidos ? 'Nada pendiente' : 'Sin reembolsos'}
              subtitle={soloFallidos ? 'No hay reembolsos fallidos por reintentar' : 'Todavía no hubo devoluciones'}
            />
          )
        }
      />

      <ReasonSheet
        visible={reintentando !== null}
        title="Reintentar el reembolso"
        description={`Se vuelve a pedir a Mercado Pago que devuelva ${reintentando ? formatCurrency(reintentando.amount) : ''} desde la cuenta del comercio. Si falló porque desconectó su cuenta, pídele que la reconecte antes. Queda registrado con tu nombre.`}
        confirmLabel="Reintentar"
        busy={enviando}
        error={error}
        onClose={() => setReintentando(null)}
        onConfirm={reintentar}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  filtros: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginBottom: 12, marginTop: 4 },
  filtro: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  filtroActivo: { borderColor: Colors.primary },
  filtroTexto: { ...typography.small, color: Colors.textSecondary, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  filtroTextoActivo: { color: Colors.primaryText },
  lista: { paddingHorizontal: 20, gap: 12 },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 6, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monto: { ...typography.title, color: Colors.textPrimary },
  estado: { ...typography.small, color: Colors.successText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  estadoFallo: { color: Colors.errorText },
  linea: { ...typography.body, color: Colors.textPrimary },
  meta: { ...typography.small, color: Colors.textSecondary },
  notas: { ...typography.small, color: Colors.textPrimary, fontStyle: 'italic' },
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    marginTop: 4,
  },
  botonTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700', color: Colors.primaryText },
})
