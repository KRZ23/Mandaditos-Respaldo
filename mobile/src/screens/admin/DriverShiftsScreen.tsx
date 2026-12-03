/**
 * Ciclo 60–61: Panel admin de turnos de repartidores.
 *
 * Lista suscripciones con filtro por estado, permite asignar turnos,
 * cancelar activos/pendientes y ver historial.
 */

import React from 'react'
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { apiService, adminService } from '../../services'
import { AppHeader } from '../../components/AppHeader'
import { DriverPicker } from '../../components/admin/DriverPicker'
import { FilterChips } from '../../components/admin/FilterChips'
import type { AdminUser } from '../../types/admin'
import { useCachedQuery, invalidarCache } from '../../hooks/useCachedQuery'
import { Colors, tint, legible } from '../../theme/colors'
import { clay, typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import { confirmar } from '../../store/dialogoStore'
import { notifyError } from '../../utils/errorMessage'
import { formatCurrency } from '../../utils'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { HojaModal } from '../../components/HojaModal'

type ShiftType = 'MORNING' | 'NIGHT' | 'BOTH'
type StatusFilter = 'ALL' | 'ACTIVE' | 'PENDING' | 'EXPIRED' | 'CANCELLED'

interface Subscription {
  id: string
  driverId: string
  driverName: string
  driverEmail: string
  shiftType: ShiftType
  status: string
  paidAmount: number
  paymentMethod: string | null
  startsAt: string
  endsAt: string
  createdAt: string
}

const SHIFT_LABELS: Record<ShiftType, { label: string; icon: string; color: string }> = {
  MORNING: { label: 'Diurno', icon: 'sunny-outline', color: Colors.warning },
  NIGHT: { label: 'Nocturno', icon: 'moon-outline', color: Colors.info },
  BOTH: { label: 'Ambos', icon: 'time-outline', color: Colors.success },
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'Activo', color: Colors.success },
  PENDING: { label: 'Pendiente', color: Colors.warning },
  EXPIRED: { label: 'Vencido', color: Colors.textSecondary },
  CANCELLED: { label: 'Cancelado', color: Colors.error },
}

const STATUS_FILTERS = [
  { valor: 'ALL', etiqueta: 'Todos' },
  { valor: 'ACTIVE', etiqueta: 'Activos' },
  { valor: 'PENDING', etiqueta: 'Pendientes' },
  { valor: 'CANCELLED', etiqueta: 'Cancelados' },
] as const satisfies readonly { valor: StatusFilter; etiqueta: string }[]

export const DriverShiftsScreen = () => {
  const bottomSpace = useBottomSpace()
  const [page, setPage] = React.useState(1)
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('ALL')

  // Modal de asignación
  const [assignModalVisible, setAssignModalVisible] = React.useState(false)
  const [selectedDriverId, setSelectedDriverId] = React.useState('')
  const [selectedShiftType, setSelectedShiftType] = React.useState<ShiftType>('MORNING')
  const [assigning, setAssigning] = React.useState(false)
  const [assignError, setAssignError] = React.useState('')

  // Los repartidores se precargan al enfocar la pantalla, no al abrir el
  // modal. `/admin/users` corre cuatro subconsultas correlacionadas por fila
  // —abandonos, entregas, reincidencias y calificación— sobre hasta 200
  // filas, y ninguno de esos datos hace falta acá. Pedirla recién al abrir
  // dejaba el modal con el spinner girando encima del buscador.
  const [drivers, setDrivers] = React.useState<AdminUser[]>([])
  const [driversLoading, setDriversLoading] = React.useState(false)
  const [driversFailed, setDriversFailed] = React.useState(false)
  // Una referencia y no `drivers.length`: como dato del efecto de foco haría
  // que al llegar la lista el efecto se repita y vuelva a pedir las
  // suscripciones sin motivo.
  const driversPedidos = React.useRef(false)

  const fetchDrivers = React.useCallback(async () => {
    setDriversLoading(true)
    setDriversFailed(false)
    try {
      setDrivers(await adminService.users({ role: 'DRIVER' }))
    } catch {
      setDriversFailed(true)
    } finally {
      setDriversLoading(false)
    }
  }, [])

  // Cada combinación de filtro y página se recuerda. Cambiar de filtro y
  // volver ya no vacía la lista ni vuelve a pedirla: antes cualquier cambio
  // dejaba la pantalla en blanco con un spinner encima, aun para un filtro
  // recién visto.
  const claveSubs = `shifts:${statusFilter}:${page}`

  const {
    dato: datosSubs,
    cargando: loading,
    fallo: falloSubs,
    refrescar: refrescarSubs,
    revalidar: revalidarSubs,
  } = useCachedQuery(claveSubs, async () => {
    const params = new URLSearchParams({ page: String(page), limit: '20' })
    if (statusFilter !== 'ALL') params.set('status', statusFilter)
    return apiService.get<{ subscriptions: Subscription[]; total: number }>(
      `/admin/driver-shifts?${params}`,
    )
  })

  const subscriptions = datosSubs?.subscriptions ?? []
  const total = datosSubs?.total ?? 0

  /** Tras escribir, lo guardado ya no refleja la realidad. */
  const recargarSubs = React.useCallback(() => {
    invalidarCache('shifts:')
    refrescarSubs()
  }, [refrescarSubs])

  useFocusEffect(
    React.useCallback(() => {
      // Solo vuelve a pedir si lo guardado venció.
      revalidarSubs()
      // En segundo plano, mientras se lee la lista de suscripciones.
      if (!driversPedidos.current) {
        driversPedidos.current = true
        fetchDrivers()
      }
    }, [revalidarSubs, fetchDrivers]),
  )

  const abrirAsignacion = () => {
    setSelectedDriverId('')
    setAssignError('')
    setAssignModalVisible(true)
    // 2026-12-01: la lista se cargaba una sola vez, al entrar a Turnos, y el
    // panel no se desmonta: un repartidor dado de alta después no aparecía
    // hasta cerrar la app. Se refresca al abrir; mientras, se ve la anterior.
    fetchDrivers()
  }

  const handleAssign = async () => {
    if (!selectedDriverId.trim()) return
    setAssigning(true)
    setAssignError('')
    try {
      await apiService.post('/admin/driver-shifts', {
        driverId: selectedDriverId.trim(),
        shiftType: selectedShiftType,
      })
      setAssignModalVisible(false)
      setSelectedDriverId('')
      recargarSubs()
    } catch (err: any) {
      // Antes se silenciaba: el modal quedaba abierto, sin turno asignado y
      // sin decir por qué.
      const status = err?.status
      if (status === 404) {
        setAssignError('Ese repartidor no existe o la cuenta no es de repartidor.')
      } else if (status === 0) {
        setAssignError('Sin conexión. Verifica la red e intenta de nuevo.')
      } else {
        setAssignError(err?.message || 'No pudimos asignar el turno. Intenta de nuevo.')
      }
    } finally {
      setAssigning(false)
    }
  }

  const handleCancel = async (sub: Subscription) => {
    const ok = await confirmar({
      titulo: 'Cancelar suscripción',
      mensaje: `¿Cancelar el turno ${SHIFT_LABELS[sub.shiftType].label} de ${sub.driverName}?`,
      aceptar: 'Sí, cancelar',
      cancelar: 'No',
      destructivo: true,
    })
    if (!ok) return
    try {
      await apiService.delete(`/admin/driver-shifts/${sub.id}`)
      recargarSubs()
    } catch (err) {
      notifyError(err, 'No se pudo cancelar el turno')
    }
  }

  const renderSubscription = ({ item }: { item: Subscription }) => {
    const shift = SHIFT_LABELS[item.shiftType]
    const status = STATUS_LABELS[item.status] ?? STATUS_LABELS.ACTIVE
    const canCancel = item.status === 'ACTIVE' || item.status === 'PENDING'
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardDriver}>
            <Ionicons name="person-outline" size={18} color={Colors.textPrimary} />
            <Text style={styles.driverName}>{item.driverName}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: tint(status.color, 0x15 / 255, Colors.background) }]}>
            <Text style={[styles.statusText, { color: legible(status.color) }]}>{status.label}</Text>
          </View>
        </View>
        <View style={styles.cardBody}>
          <View style={styles.shiftInfo}>
            <Ionicons name={shift.icon as any} size={16} color={shift.color} />
            <Text style={[styles.shiftLabel, { color: legible(shift.color) }]}>{shift.label}</Text>
          </View>
          <Text style={styles.amount} textBreakStrategy="simple">
            {formatCurrency(item.paidAmount)}
          </Text>
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.dates}>
            {new Date(item.startsAt).toLocaleDateString('es-PE')} – {new Date(item.endsAt).toLocaleDateString('es-PE')}
          </Text>
          {canCancel && (
            <TouchableOpacity accessibilityRole="button" style={styles.cancelBtn} onPress={() => handleCancel(item)}>
              <Ionicons name="close-circle-outline" size={18} color={Colors.error} />
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Turnos" subtitle={`${total} suscripciones`} />

      {/* Filtro de estado */}
      <FilterChips
        opciones={STATUS_FILTERS}
        valor={statusFilter}
        onChange={setStatusFilter}
        accessibilityLabel="Filtrar turnos por estado"
      />

      {/* Botón asignar */}
      <TouchableOpacity accessibilityRole="button" style={styles.assignButton} onPress={abrirAsignacion}>
        <Ionicons name="add-circle-outline" size={20} color={Colors.surface} />
        <Text style={styles.assignButtonText}>Asignar Turno</Text>
      </TouchableOpacity>

      {/* Lista */}
      {loading ? (
        <ActivityIndicator size="large" color={Colors.primary} style={styles.loader} />
      ) : (
        <FlatList
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={refrescarSubs} tintColor={Colors.primary} />
          }
          data={subscriptions}
          keyExtractor={(item) => item.id}
          renderItem={renderSubscription}
          contentContainerStyle={[styles.list, { paddingBottom: bottomSpace.scroll }]}
          ListEmptyComponent={
            falloSubs ? (
              <TouchableOpacity accessibilityRole="button" style={styles.empty} onPress={refrescarSubs}>
                <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
                <Text style={styles.emptyText}>
                  No pudimos cargar las suscripciones. Toca para reintentar.
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.empty}>
                <Ionicons name="time-outline" size={48} color={Colors.textSecondary} />
                <Text style={styles.emptyText}>No hay suscripciones</Text>
              </View>
            )
          }
        />
      )}

      {/* Modal asignar */}
      <HojaModal visible={assignModalVisible} onRequestClose={() => setAssignModalVisible(false)}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable accessible={false} style={styles.modalOverlay} onPress={() => setAssignModalVisible(false)}>
            <Pressable accessible={false} style={[styles.modalContent, { paddingBottom: bottomSpace.footer + spacing.md }]} onPress={(e) => e.stopPropagation()}>
              <Text style={styles.modalTitle}>Asignar Turno</Text>

              <Text style={styles.fieldLabel}>Repartidor</Text>
              <DriverPicker
                value={selectedDriverId}
                onChange={setSelectedDriverId}
                drivers={drivers}
                cargando={driversLoading}
                fallo={driversFailed}
                recargar={fetchDrivers}
              />

              <Text style={styles.fieldLabel}>Tipo de Turno</Text>
              <View style={styles.shiftOptions}>
                {(Object.keys(SHIFT_LABELS) as ShiftType[]).map((type) => {
                  const s = SHIFT_LABELS[type]
                  const selected = selectedShiftType === type
                  return (
                    <TouchableOpacity accessibilityRole="button"
                      key={type}
                      style={[styles.shiftOption, selected && { borderColor: s.color, backgroundColor: tint(s.color, 0x10 / 255, Colors.background) }]}
                      onPress={() => setSelectedShiftType(type)}
                    >
                      <Ionicons name={s.icon as any} size={20} color={selected ? s.color : Colors.textSecondary} />
                      <Text style={[styles.shiftOptionText, { color: selected ? s.color : Colors.textSecondary }]}>{s.label}</Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {assignError ? (
                <View style={styles.assignError}>
                  <Ionicons name="alert-circle-outline" size={16} color={Colors.error} />
                  <Text style={styles.assignErrorText}>{assignError}</Text>
                </View>
              ) : null}

              <View style={styles.modalActions}>
                <TouchableOpacity accessibilityRole="button" style={styles.modalCancelBtn} onPress={() => setAssignModalVisible(false)}>
                  <Text style={styles.modalCancelBtnText}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[styles.confirmBtn, (!selectedDriverId.trim() || assigning) && styles.confirmBtnDisabled]}
                  onPress={handleAssign}
                  disabled={!selectedDriverId.trim() || assigning}
                >
                  {assigning ? (
                    <ActivityIndicator size="small" color={Colors.surface} />
                  ) : (
                    <Text style={styles.confirmBtnText}>Asignar</Text>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </HojaModal>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  // Filtros
  // Asignar
  assignButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  assignButtonText: { ...typography.bodyBold, color: Colors.surface },
  loader: { marginTop: 40 },
  list: { padding: 16 },
  // Cards
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    ...clayShadow,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  cardDriver: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  driverName: { ...typography.bodyBold, flex: 1 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.md },
  statusText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '600' },
  cardBody: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  shiftInfo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shiftLabel: { ...typography.bodyBold },
  amount: { ...typography.bodyBold, color: Colors.primaryText, flexShrink: 0, marginLeft: 12 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dates: { ...typography.caption, flex: 1 },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cancelBtnText: { ...typography.small, color: Colors.errorText },
  // Empty
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { ...typography.body, color: Colors.textSecondary, marginTop: 12 },
  // Modal
  flex: { flex: 1 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
  },
  modalTitle: { ...typography.title, marginBottom: 20 },
  fieldLabel: { ...typography.caption, marginBottom: 6, marginTop: 16, fontFamily: 'NunitoSans_700Bold', fontWeight: '600' },
  shiftOptions: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  shiftOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: Colors.border,
    gap: 4,
  },
  shiftOptionText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '600' },
  assignError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.errorBg,
  },
  assignErrorText: {
    ...typography.small,
    color: Colors.errorText,
    flex: 1,
  },
  modalActions: { flexDirection: 'row', gap: 12 },
  modalCancelBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalCancelBtnText: { ...typography.bodyBold, color: Colors.textSecondary },
  confirmBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  confirmBtnDisabled: { opacity: 0.5 },
  confirmBtnText: { ...typography.bodyBold, color: Colors.surface },
})
