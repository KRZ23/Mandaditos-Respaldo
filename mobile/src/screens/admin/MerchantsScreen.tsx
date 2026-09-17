import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl, Modal, ScrollView, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import {
  MERCHANT_STATUS_LABELS,
  MERCHANT_KIND_LABELS,
  MERCHANT_DOC_KIND_LABELS,
  MERCHANT_DOC_STATUS_LABELS,
  type AdminMerchant,
  type AdminMerchantDocument,
} from '../../types/admin'

const FILTROS_STATUS = [
  { valor: undefined, etiqueta: 'Todos' },
  { valor: 'ACTIVE', etiqueta: 'Activos' },
  { valor: 'PENDING_REVIEW', etiqueta: 'Pendientes' },
  { valor: 'SUSPENDED', etiqueta: 'Suspendidos' },
] as const

const FILTROS_KIND = [
  { valor: undefined, etiqueta: 'Todos' },
  { valor: 'RESTAURANTE', etiqueta: 'Restaurantes' },
  { valor: 'BODEGA', etiqueta: 'Bodegas' },
  { valor: 'LICORERIA', etiqueta: 'Licorerías' },
  { valor: 'FARMACIA', etiqueta: 'Farmacias' },
] as const

const COLOR_ESTADO: Record<AdminMerchant['status'], string> = {
  ACTIVE: Colors.success,
  PENDING_REVIEW: Colors.warning,
  SUSPENDED: Colors.error,
}

const COLOR_DOC_ESTADO: Record<AdminMerchantDocument['status'], string> = {
  PENDING: Colors.warning,
  APPROVED: Colors.success,
  REJECTED: Colors.error,
}

/**
 * Panel de administración de comercios (ciclo 62).
 *
 * El admin puede ver todos los comercios, filtrar por estado y tipo,
 * y gestionar cada uno: aprobar, suspender, reactivar, y revisar documentos.
 */
export const MerchantsScreen = () => {
  const insets = useSafeAreaInsets()
  const [merchants, setMerchants] = React.useState<AdminMerchant[]>([])
  const [filtroStatus, setFiltroStatus] = React.useState<string | undefined>(undefined)
  const [filtroKind, setFiltroKind] = React.useState<string | undefined>(undefined)
  const [cargando, setCargando] = React.useState(false)
  const [detalle, setDetalle] = React.useState<AdminMerchant | null>(null)
  const [accion, setAccion] = React.useState<{ tipo: 'approve' | 'suspend' | 'restore'; merchant: AdminMerchant } | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // ── Estado para crear comercio ──
  const [showCreate, setShowCreate] = React.useState(false)
  const [form, setForm] = React.useState({
    merchantName: '', kind: 'RESTAURANTE' as string, address: '', phone: '',
    lat: '', lng: '', email: '', password: '', firstName: '', lastName: '', userPhone: '',
  })
  const [formError, setFormError] = React.useState<string | null>(null)
  const [formSending, setFormSending] = React.useState(false)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      setMerchants(await adminService.merchants({ status: filtroStatus, kind: filtroKind }))
    } catch (err) {
      notifyError(err, 'No se pudieron cargar los comercios')
    } finally {
      setCargando(false)
    }
  }, [filtroStatus, filtroKind])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const abrirDetalle = async (merchant: AdminMerchant) => {
    try {
      const det = await adminService.merchantDetail(merchant.id)
      setDetalle(det)
    } catch (err) {
      notifyError(err, 'No se pudo cargar el detalle')
    }
  }

  const confirmar = async (reason: string) => {
    if (!accion) return
    setEnviando(true)
    setError(null)
    try {
      switch (accion.tipo) {
        case 'approve':
          await adminService.approveMerchant(accion.merchant.id, reason)
          notify.success('Comercio aprobado')
          break
        case 'suspend':
          await adminService.suspendMerchant(accion.merchant.id, reason)
          notify.success('Comercio suspendido')
          break
        case 'restore':
          await adminService.restoreMerchant(accion.merchant.id, reason)
          notify.success('Comercio reactivado')
          break
      }
      setAccion(null)
      setDetalle(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setEnviando(false)
    }
  }

  const handleCreate = async () => {
    if (!form.merchantName.trim() || !form.address.trim() || !form.email.trim() || !form.password.trim() || !form.firstName.trim() || !form.lastName.trim()) {
      setFormError('Nombre comercio, dirección, email, contraseña, nombre y apellido son obligatorios')
      return
    }
    if (form.password.length < 8) {
      setFormError('La contraseña debe tener al menos 8 caracteres')
      return
    }
    const lat = parseFloat(form.lat)
    const lng = parseFloat(form.lng)
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setFormError('Las coordenadas deben ser números válidos')
      return
    }

    setFormSending(true)
    setFormError(null)
    try {
      await adminService.createMerchantWithUser({
        merchantName: form.merchantName.trim(),
        kind: form.kind,
        address: form.address.trim(),
        phone: form.phone.trim() || undefined,
        lat,
        lng,
        email: form.email.trim().toLowerCase(),
        password: form.password,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        userPhone: form.userPhone.trim() || undefined,
        reason: `Admin creó comercio "${form.merchantName.trim()}" y usuario "${form.email.trim()}"`,
      })
      notify.success('Comercio y usuario creados correctamente')
      setShowCreate(false)
      setForm({ merchantName: '', kind: 'RESTAURANTE', address: '', phone: '', lat: '', lng: '', email: '', password: '', firstName: '', lastName: '', userPhone: '' })
      cargar()
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setFormSending(false)
    }
  }

  const renderFiltros = () => (
    <View style={styles.filtrosContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtrosScroll}>
        {FILTROS_STATUS.map((f) => (
          <TouchableOpacity
            key={f.valor ?? 'all'}
            style={[styles.filtroChip, filtroStatus === f.valor && styles.filtroChipActivo]}
            onPress={() => setFiltroStatus(f.valor)}
          >
            <Text style={[styles.filtroChipText, filtroStatus === f.valor && styles.filtroChipTextActivo]}>
              {f.etiqueta}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtrosScroll}>
        {FILTROS_KIND.map((f) => (
          <TouchableOpacity
            key={f.valor ?? 'all'}
            style={[styles.filtroChip, filtroKind === f.valor && styles.filtroChipActivo]}
            onPress={() => setFiltroKind(f.valor)}
          >
            <Text style={[styles.filtroChipText, filtroKind === f.valor && styles.filtroChipTextActivo]}>
              {f.etiqueta}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  )

  const renderMerchant = ({ item }: { item: AdminMerchant }) => (
    <TouchableOpacity style={styles.card} onPress={() => abrirDetalle(item)} activeOpacity={0.7}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
          <View style={[styles.statusBadge, { backgroundColor: COLOR_ESTADO[item.status] + '20' }]}>
            <Text style={[styles.statusText, { color: COLOR_ESTADO[item.status] }]}>
              {MERCHANT_STATUS_LABELS[item.status]}
            </Text>
          </View>
        </View>
        <Text style={styles.cardKind}>{MERCHANT_KIND_LABELS[item.kind]}</Text>
      </View>

      <View style={styles.cardBody}>
        <Text style={styles.cardAddress} numberOfLines={1}>
          <Ionicons name="location-outline" size={12} color={Colors.textSecondary} /> {item.address}
        </Text>
        <View style={styles.cardStats}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{item.docs_aprobados}</Text>
            <Text style={styles.statLabel}>Docs OK</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, item.docs_pendientes > 0 && { color: Colors.warning }]}>
              {item.docs_pendientes}
            </Text>
            <Text style={styles.statLabel}>Pendientes</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{item.usuarios_asociados}</Text>
            <Text style={styles.statLabel}>Usuarios</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  )

  const renderDetalle = () => {
    if (!detalle) return null
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet">
        <View style={[styles.detalleContainer, { paddingTop: insets.top }]}>
          <View style={styles.detalleHeader}>
            <TouchableOpacity onPress={() => setDetalle(null)} style={styles.closeButton}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.detalleTitle} numberOfLines={1}>{detalle.name}</Text>
            <View style={[styles.statusBadge, { backgroundColor: COLOR_ESTADO[detalle.status] + '20' }]}>
              <Text style={[styles.statusText, { color: COLOR_ESTADO[detalle.status] }]}>
                {MERCHANT_STATUS_LABELS[detalle.status]}
              </Text>
            </View>
          </View>

          <ScrollView style={styles.detalleScroll}>
            {/* Info básica */}
            <View style={styles.detalleSection}>
              <Text style={styles.detalleSectionTitle}>Información</Text>
              <Text style={styles.detalleLabel}>Tipo: {MERCHANT_KIND_LABELS[detalle.kind]}</Text>
              <Text style={styles.detalleLabel}>Dirección: {detalle.address}</Text>
              {detalle.phone && <Text style={styles.detalleLabel}>Teléfono: {detalle.phone}</Text>}
              <Text style={styles.detalleLabel}>Radio: {detalle.delivery_radius_km} km</Text>
              <Text style={styles.detalleLabel}>Prep. default: {detalle.default_prep_minutes} min</Text>
            </View>

            {/* Documentos */}
            <View style={styles.detalleSection}>
              <Text style={styles.detalleSectionTitle}>Documentos</Text>
              {detalle.documents && detalle.documents.length > 0 ? (
                detalle.documents.map((doc) => (
                  <View key={doc.id} style={styles.docItem}>
                    <View style={styles.docInfo}>
                      <Text style={styles.docKind}>{MERCHANT_DOC_KIND_LABELS[doc.kind]}</Text>
                      <Text style={styles.docFile}>{doc.file_name}</Text>
                      {doc.expires_at && (
                        <Text style={styles.docExpiry}>Vence: {new Date(doc.expires_at).toLocaleDateString('es-PE')}</Text>
                      )}
                    </View>
                    <View style={[styles.docStatus, { backgroundColor: COLOR_DOC_ESTADO[doc.status] + '20' }]}>
                      <Text style={[styles.docStatusText, { color: COLOR_DOC_ESTADO[doc.status] }]}>
                        {MERCHANT_DOC_STATUS_LABELS[doc.status]}
                      </Text>
                    </View>
                  </View>
                ))
              ) : (
                <Text style={styles.emptyText}>Sin documentos</Text>
              )}
            </View>

            {/* Usuarios */}
            <View style={styles.detalleSection}>
              <Text style={styles.detalleSectionTitle}>Usuarios</Text>
              {detalle.users && detalle.users.length > 0 ? (
                detalle.users.map((user) => (
                  <View key={user.id} style={styles.userItem}>
                    <Text style={styles.userName}>{user.firstName} {user.lastName}</Text>
                    <Text style={styles.userRole}>{user.role}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.emptyText}>Sin usuarios asignados</Text>
              )}
            </View>

            {/* Acciones */}
            <View style={styles.accionesContainer}>
              {detalle.status === 'PENDING_REVIEW' && (
                <TouchableOpacity
                  style={[styles.accionBoton, { backgroundColor: Colors.success }]}
                  onPress={() => setAccion({ tipo: 'approve', merchant: detalle })}
                >
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={styles.accionBotonText}>Aprobar</Text>
                </TouchableOpacity>
              )}
              {detalle.status === 'ACTIVE' && (
                <TouchableOpacity
                  style={[styles.accionBoton, { backgroundColor: Colors.error }]}
                  onPress={() => setAccion({ tipo: 'suspend', merchant: detalle })}
                >
                  <Ionicons name="ban" size={20} color="#fff" />
                  <Text style={styles.accionBotonText}>Suspender</Text>
                </TouchableOpacity>
              )}
              {detalle.status === 'SUSPENDED' && (
                <TouchableOpacity
                  style={[styles.accionBoton, { backgroundColor: Colors.success }]}
                  onPress={() => setAccion({ tipo: 'restore', merchant: detalle })}
                >
                  <Ionicons name="refresh" size={20} color="#fff" />
                  <Text style={styles.accionBotonText}>Reactivar</Text>
                </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </View>
      </Modal>
    )
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Comercios" />
      {renderFiltros()}

      <FlatList
        data={merchants}
        keyExtractor={(item) => item.id}
        renderItem={renderMerchant}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />}
        ListEmptyComponent={
          !cargando ? (
            <EmptyState
              icon="storefront-outline"
              title="Sin comercios"
              subtitle="No hay comercios que coincidan con los filtros"
            />
          ) : null
        }
      />

      {renderDetalle()}

      {accion && (
        <ReasonSheet
          visible
          title={
            accion.tipo === 'approve' ? 'Aprobar comercio' :
            accion.tipo === 'suspend' ? 'Suspender comercio' :
            'Reactivar comercio'
          }
          description={
            accion.tipo === 'approve' ? 'El comercio podrá vender en la plataforma' :
            accion.tipo === 'suspend' ? 'El comercio no podrá recibir pedidos' :
            'El comercio volverá a estar activo'
          }
          confirmLabel={accion.tipo === 'approve' ? 'Aprobar' : accion.tipo === 'suspend' ? 'Suspender' : 'Reactivar'}
          destructive={accion.tipo === 'suspend'}
          busy={enviando}
          error={error}
          onConfirm={confirmar}
          onClose={() => { setAccion(null); setError(null) }}
        />
      )}

      {/* FAB para crear comercio */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        onPress={() => setShowCreate(true)}
        activeOpacity={0.8}
      >
        <Ionicons name="add" size={28} color="#fff" />
      </TouchableOpacity>

      {/* Modal de creación */}
      {showCreate && (
        <Modal visible animationType="slide" presentationStyle="pageSheet">
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.createContainer, { paddingTop: insets.top }]}>
              <View style={styles.createHeader}>
                <TouchableOpacity onPress={() => { setShowCreate(false); setFormError(null) }} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={Colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.createTitle}>Nuevo Comercio</Text>
                <View style={{ width: 32 }} />
              </View>

              <ScrollView style={styles.createScroll} keyboardShouldPersistTaps="handled">
                {/* Sección: Comercio */}
                <Text style={styles.createSectionTitle}>Datos del comercio</Text>

                <Text style={styles.createLabel}>Nombre del comercio *</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.merchantName}
                  onChangeText={(t) => setForm({ ...form, merchantName: t })}
                  placeholder="Ej: Pollería El Buen Sabor"
                  placeholderTextColor={Colors.textSecondary + '80'}
                />

                <Text style={styles.createLabel}>Tipo *</Text>
                <View style={styles.createKindRow}>
                  {(['RESTAURANTE', 'BODEGA', 'LICORERIA', 'FARMACIA', 'OTRO'] as const).map((k) => (
                    <TouchableOpacity
                      key={k}
                      style={[styles.createKindChip, form.kind === k && styles.createKindChipActive]}
                      onPress={() => setForm({ ...form, kind: k })}
                    >
                      <Text style={[styles.createKindText, form.kind === k && styles.createKindTextActive]}>
                        {MERCHANT_KIND_LABELS[k as keyof typeof MERCHANT_KIND_LABELS]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.createLabel}>Dirección *</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.address}
                  onChangeText={(t) => setForm({ ...form, address: t })}
                  placeholder="Av. Grau 100, Paita"
                  placeholderTextColor={Colors.textSecondary + '80'}
                />

                <Text style={styles.createLabel}>Teléfono del comercio</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.phone}
                  onChangeText={(t) => setForm({ ...form, phone: t })}
                  placeholder="073555111"
                  placeholderTextColor={Colors.textSecondary + '80'}
                  keyboardType="phone-pad"
                />

                <View style={styles.createRow}>
                  <View style={styles.createHalf}>
                    <Text style={styles.createLabel}>Latitud *</Text>
                    <TextInput
                      style={styles.createInput}
                      value={form.lat}
                      onChangeText={(t) => setForm({ ...form, lat: t })}
                      placeholder="-5.0892"
                      placeholderTextColor={Colors.textSecondary + '80'}
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <View style={styles.createHalf}>
                    <Text style={styles.createLabel}>Longitud *</Text>
                    <TextInput
                      style={styles.createInput}
                      value={form.lng}
                      onChangeText={(t) => setForm({ ...form, lng: t })}
                      placeholder="-81.1144"
                      placeholderTextColor={Colors.textSecondary + '80'}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>

                {/* Sección: Usuario */}
                <Text style={[styles.createSectionTitle, { marginTop: 20 }]}>Datos del usuario</Text>

                <Text style={styles.createLabel}>Email *</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.email}
                  onChangeText={(t) => setForm({ ...form, email: t })}
                  placeholder="restaurante@mandaditos.pe"
                  placeholderTextColor={Colors.textSecondary + '80'}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />

                <Text style={styles.createLabel}>Contraseña *</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.password}
                  onChangeText={(t) => setForm({ ...form, password: t })}
                  placeholder="Mínimo 8 caracteres"
                  placeholderTextColor={Colors.textSecondary + '80'}
                  secureTextEntry
                />

                <View style={styles.createRow}>
                  <View style={styles.createHalf}>
                    <Text style={styles.createLabel}>Nombre *</Text>
                    <TextInput
                      style={styles.createInput}
                      value={form.firstName}
                      onChangeText={(t) => setForm({ ...form, firstName: t })}
                      placeholder="Juan"
                      placeholderTextColor={Colors.textSecondary + '80'}
                    />
                  </View>
                  <View style={styles.createHalf}>
                    <Text style={styles.createLabel}>Apellido *</Text>
                    <TextInput
                      style={styles.createInput}
                      value={form.lastName}
                      onChangeText={(t) => setForm({ ...form, lastName: t })}
                      placeholder="Pérez"
                      placeholderTextColor={Colors.textSecondary + '80'}
                    />
                  </View>
                </View>

                <Text style={styles.createLabel}>Teléfono del usuario</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.userPhone}
                  onChangeText={(t) => setForm({ ...form, userPhone: t })}
                  placeholder="999111222"
                  placeholderTextColor={Colors.textSecondary + '80'}
                  keyboardType="phone-pad"
                />

                {formError && (
                  <View style={styles.createErrorBox}>
                    <Text style={styles.createErrorText}>{formError}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.createSubmitBtn, formSending && { opacity: 0.6 }]}
                  onPress={handleCreate}
                  disabled={formSending}
                  activeOpacity={0.8}
                >
                  {formSending ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={20} color="#fff" />
                      <Text style={styles.createSubmitText}>Crear Comercio</Text>
                    </>
                  )}
                </TouchableOpacity>

                <View style={{ height: 40 }} />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  filtrosContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
  },
  filtrosScroll: {
    flexGrow: 0,
  },
  filtroChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: Colors.surface,
    marginRight: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filtroChipActivo: {
    backgroundColor: Colors.primary + '15',
    borderColor: Colors.primary,
  },
  filtroChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  filtroChipTextActivo: {
    color: Colors.primary,
  },
  listContent: {
    padding: 16,
    paddingBottom: 100,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    marginBottom: 12,
    ...clayShadow,
  },
  cardHeader: {
    padding: 14,
    paddingBottom: 8,
  },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  cardName: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cardKind: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  cardBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  cardAddress: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  cardStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  stat: {
    alignItems: 'center',
  },
  statValue: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  statLabel: {
    ...typography.small,
    color: Colors.textSecondary,
    fontSize: 10,
  },
  // Detalle modal
  detalleContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  detalleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 12,
  },
  closeButton: {
    padding: 4,
  },
  detalleTitle: {
    ...typography.title,
    color: Colors.textPrimary,
    flex: 1,
  },
  detalleScroll: {
    flex: 1,
    padding: 16,
  },
  detalleSection: {
    marginBottom: 20,
  },
  detalleSectionTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    marginBottom: 8,
  },
  detalleLabel: {
    ...typography.body,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  docItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
  },
  docInfo: {
    flex: 1,
  },
  docKind: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  docFile: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  docExpiry: {
    ...typography.small,
    color: Colors.warning,
  },
  docStatus: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    marginLeft: 8,
  },
  docStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  userItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
  },
  userName: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  userRole: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    fontStyle: 'italic',
  },
  accionesContainer: {
    gap: 12,
    marginTop: 20,
    paddingBottom: 40,
  },
  accionBoton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: radius.lg,
    gap: 8,
  },
  accionBotonText: {
    ...typography.bodyBold,
    color: '#fff',
  },
  // ── FAB ──
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  // ── Create form ──
  createContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  createHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  createTitle: {
    ...typography.title,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  createScroll: {
    flex: 1,
    padding: 16,
  },
  createSectionTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    marginBottom: 12,
    marginTop: 4,
  },
  createLabel: {
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 4,
    marginTop: 8,
  },
  createInput: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...typography.body,
    color: Colors.textPrimary,
  },
  createRow: {
    flexDirection: 'row',
    gap: 12,
  },
  createHalf: {
    flex: 1,
  },
  createKindRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  createKindChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  createKindChipActive: {
    backgroundColor: Colors.primary + '15',
    borderColor: Colors.primary,
  },
  createKindText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  createKindTextActive: {
    color: Colors.primary,
  },
  createErrorBox: {
    backgroundColor: Colors.error + '10',
    borderRadius: radius.md,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.error + '30',
  },
  createErrorText: {
    ...typography.small,
    color: Colors.error,
  },
  createSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    padding: 14,
    marginTop: 20,
    gap: 8,
  },
  createSubmitText: {
    ...typography.bodyBold,
    color: '#fff',
  },
})
