import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl, Modal, ScrollView, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { LocationPickerField } from '../../components/LocationPickerField'
import { FilterChips } from '../../components/admin/FilterChips'
import { DriverInvitationSheet } from '../../components/admin/DriverInvitationSheet'
import type { Coordinates } from '../../types'
import type { DriverInvitation } from '../../types/admin'
import { Colors, legible, tint } from '../../theme/colors'
import { typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import {
  MERCHANT_STATUS_LABELS,
  MERCHANT_KIND_LABELS,
  MERCHANT_DOC_KIND_LABELS,
  MERCHANT_DOC_STATUS_LABELS,
  type AdminMerchant,
  type AdminMerchantDocument,
} from '../../types/admin'
import { useBottomSpace, usePageSheetTop } from '../../hooks/useBottomSpace'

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
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
  const bottomSpace = useBottomSpace()
  const sheetTop = usePageSheetTop()
  const insets = useSafeAreaInsets()
  const [merchants, setMerchants] = React.useState<AdminMerchant[]>([])
  const [filtroStatus, setFiltroStatus] = React.useState<string | undefined>(undefined)
  const [filtroKind, setFiltroKind] = React.useState<string | undefined>(undefined)
  // En `true` desde el arranque: la lectura sale al enfocar, y en el primer
  // render la lista vacía decía "Bandeja vacía" antes de haber preguntado.
  const [cargando, setCargando] = React.useState(true)
  const [detalle, setDetalle] = React.useState<AdminMerchant | null>(null)
  const [accion, setAccion] = React.useState<{ tipo: 'approve' | 'suspend' | 'restore'; merchant: AdminMerchant } | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // ── Estado para crear comercio ──
  const [showCreate, setShowCreate] = React.useState(false)
  const [form, setForm] = React.useState({
    merchantName: '', kind: 'RESTAURANTE' as string, address: '', phone: '',
    email: '', firstName: '', lastName: '', userPhone: '',
  })
  /**
   * El enlace para que el dueño cree su contraseña, al terminar el alta.
   *
   * El admin ya no la escribe: el campo la ocultaba sin forma de verla, el
   * teclado le cambiaba la primera letra, y el primer comercio dado de alta
   * así no pudo entrar al panel con la que le dieron.
   */
  const [invitacion, setInvitacion] = React.useState<
    { nombre: string; comercio: string; invitation: DriverInvitation } | null
  >(null)
  /** Punto elegido en el mapa. Reemplaza los campos de latitud y longitud. */
  const [ubicacion, setUbicacion] = React.useState<Coordinates | null>(null)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [formSending, setFormSending] = React.useState(false)
  /**
   * El correo ya tiene cuenta (casi siempre de cliente). No es un error: se
   * pregunta si esa persona es la dueña y, si lo es, se le liga el comercio.
   */
  const [cuentaExistente, setCuentaExistente] = React.useState<{ nombre: string; sinContrasena: boolean } | null>(null)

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

  const handleCreate = async (vincular = false) => {
    if (!form.merchantName.trim() || !form.address.trim() || !form.email.trim() || !form.firstName.trim() || !form.lastName.trim()) {
      setFormError('Nombre comercio, dirección, email, nombre y apellido son obligatorios')
      return
    }
    if (!ubicacion) {
      setFormError('Elige la ubicación del comercio en el mapa')
      return
    }

    setFormSending(true)
    setFormError(null)
    try {
      const creado = await adminService.createMerchantWithUser({
        merchantName: form.merchantName.trim(),
        kind: form.kind,
        address: form.address.trim(),
        phone: form.phone.trim() || undefined,
        lat: ubicacion.latitude,
        lng: ubicacion.longitude,
        email: form.email.trim().toLowerCase(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        userPhone: form.userPhone.trim() || undefined,
        reason: vincular
          ? `Admin creó comercio "${form.merchantName.trim()}" y lo vinculó a la cuenta existente "${form.email.trim()}"`
          : `Admin creó comercio "${form.merchantName.trim()}" y usuario "${form.email.trim()}"`,
        linkExistingUser: vincular || undefined,
      })
      if (!creado.linkedExistingUser) notify.success('Comercio y usuario creados correctamente')
      else if (creado.panelPasswordEmailSent === true)
        notify.success('Comercio creado. Le mandamos a su correo el enlace para crear su contraseña del panel')
      else if (creado.panelPasswordEmailSent === false)
        notify.warning('Comercio creado, pero no salió el correo. Que entre al panel con “¿Olvidaste tu contraseña?”')
      else notify.success('Comercio creado. Su dueño entra al panel con su correo y contraseña de siempre')
      setCuentaExistente(null)
      setShowCreate(false)
      if (creado.invitation?.link) {
        setInvitacion({
          nombre: form.firstName.trim(),
          comercio: form.merchantName.trim(),
          invitation: {
            link: creado.invitation.link,
            expiresAt: creado.invitation.expiresAt,
            emailSent: creado.invitation.emailSent,
          },
        })
      }
      setForm({ merchantName: '', kind: 'RESTAURANTE', address: '', phone: '', email: '', firstName: '', lastName: '', userPhone: '' })
      setUbicacion(null)
      cargar()
    } catch (err) {
      const e = (err as { code?: string; datos?: { nombre?: string; sinContrasena?: boolean } } | null) ?? {}
      if (e.code === 'cuenta_existente') {
        setCuentaExistente({
          nombre: e.datos?.nombre ?? 'esta persona',
          sinContrasena: Boolean(e.datos?.sinContrasena),
        })
        return
      }
      setFormError(errorMessage(err))
    } finally {
      setFormSending(false)
    }
  }

  const renderFiltros = () => (
    <View style={styles.filtrosContainer}>
      <FilterChips
        opciones={FILTROS_STATUS}
        valor={filtroStatus}
        onChange={setFiltroStatus}
        accessibilityLabel="Filtrar comercios por estado"
      />
      <FilterChips
        opciones={FILTROS_KIND}
        valor={filtroKind}
        onChange={setFiltroKind}
        accessibilityLabel="Filtrar comercios por rubro"
      />
    </View>
  )

  const renderMerchant = ({ item }: { item: AdminMerchant }) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${MERCHANT_KIND_LABELS[item.kind]}, ${MERCHANT_STATUS_LABELS[item.status]}`}
      style={[ui.card, clayShadow]}
      onPress={() => abrirDetalle(item)}
      activeOpacity={0.8}
    >
      <View style={ui.fila}>
        <View style={[ui.rubro, { backgroundColor: tint(COLOR_ESTADO[item.status], 0.14) }]}>
          <Ionicons name={ICONO_RUBRO[item.kind]} size={20} color={legible(COLOR_ESTADO[item.status])} />
        </View>
        <View style={ui.flex}>
          <Text style={ui.nombre} numberOfLines={1}>{item.name}</Text>
          <Text style={ui.sub} numberOfLines={1}>
            {MERCHANT_KIND_LABELS[item.kind]} · {item.address}
          </Text>
        </View>
        <EstadoChip status={item.status} />
      </View>
      <View style={ui.chips}>
        <Chip icono="checkmark-circle" texto={`${item.docs_aprobados} ${item.docs_aprobados === 1 ? 'documento' : 'documentos'}`} />
        {item.docs_pendientes > 0 ? (
          <Chip aviso icono="time" texto={`${item.docs_pendientes} por revisar`} />
        ) : null}
        {item.docs_rechazados > 0 ? (
          <Chip error icono="close-circle" texto={`${item.docs_rechazados} rechazado${item.docs_rechazados === 1 ? '' : 's'}`} />
        ) : null}
        <Chip icono="people" texto={`${item.usuarios_asociados} ${item.usuarios_asociados === 1 ? 'usuario' : 'usuarios'}`} />
      </View>
    </TouchableOpacity>
  )

  const renderDetalle = () => {
    if (!detalle) return null
    const documentos = detalle.documents ?? []
    const usuarios = detalle.users ?? []
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDetalle(null)}>
        <View style={[styles.detalleContainer, { paddingTop: sheetTop }]}>
          <View style={ui.cabecera}>
            <TouchableOpacity accessibilityLabel="Cerrar" accessibilityRole="button" onPress={() => setDetalle(null)} style={ui.cerrar}>
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={ui.cabeceraTitulo} numberOfLines={1}>Comercio</Text>
          </View>

          <ScrollView contentContainerStyle={[ui.detalle, { paddingBottom: bottomSpace.scroll }]} showsVerticalScrollIndicator={false}>
            {/* Quién es */}
            <View style={[ui.card, ui.hero, clayShadow]}>
              <View style={[ui.rubroGrande, { backgroundColor: tint(COLOR_ESTADO[detalle.status], 0.14) }]}>
                <Ionicons name={ICONO_RUBRO[detalle.kind]} size={30} color={legible(COLOR_ESTADO[detalle.status])} />
              </View>
              <Text style={ui.heroNombre} numberOfLines={2}>{detalle.name}</Text>
              <Text style={ui.sub}>{MERCHANT_KIND_LABELS[detalle.kind]}</Text>
              <View style={{ marginTop: 10 }}>
                <EstadoChip status={detalle.status} />
              </View>
            </View>

            {/* Datos */}
            <Text style={ui.seccion}>Datos</Text>
            <View style={[ui.card, ui.lista, clayShadow]}>
              <Dato icono="location" etiqueta="Dirección" valor={detalle.address} />
              {detalle.phone ? <Dato icono="call" etiqueta="Teléfono" valor={detalle.phone} /> : null}
              <Dato icono="bicycle" etiqueta="Radio de reparto" valor={`${detalle.delivery_radius_km} km`} />
              <Dato icono="timer" etiqueta="Preparación por defecto" valor={`${detalle.default_prep_minutes} min`} ultimo />
            </View>

            {/* Documentos */}
            <Text style={ui.seccion}>Documentos</Text>
            <View style={[ui.card, ui.lista, clayShadow]}>
              {documentos.length === 0 ? (
                <Text style={ui.vacio}>Todavía no subió documentos.</Text>
              ) : (
                documentos.map((doc, i) => (
                  <View key={doc.id} style={[ui.filaLista, i < documentos.length - 1 && ui.conDivisor]}>
                    <View style={[ui.tile, { backgroundColor: tint(COLOR_DOC_ESTADO[doc.status], 0.14) }]}>
                      <Ionicons name="document-text" size={18} color={legible(COLOR_DOC_ESTADO[doc.status])} />
                    </View>
                    <View style={ui.flex}>
                      <Text style={ui.filaTitulo}>{MERCHANT_DOC_KIND_LABELS[doc.kind]}</Text>
                      <Text style={ui.sub} numberOfLines={1}>
                        {doc.expires_at
                          ? `Vence el ${new Date(doc.expires_at).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })}`
                          : 'Sin vencimiento'}
                      </Text>
                      {doc.status === 'REJECTED' && doc.reject_reason ? (
                        <Text style={ui.rechazo}>{doc.reject_reason}</Text>
                      ) : null}
                    </View>
                    <Chip
                      texto={MERCHANT_DOC_STATUS_LABELS[doc.status]}
                      aviso={doc.status === 'PENDING'}
                      exito={doc.status === 'APPROVED'}
                      error={doc.status === 'REJECTED'}
                    />
                  </View>
                ))
              )}
            </View>

            {/* Usuarios */}
            <Text style={ui.seccion}>Quién lo administra</Text>
            <View style={[ui.card, ui.lista, clayShadow]}>
              {usuarios.length === 0 ? (
                <Text style={ui.vacio}>Sin usuarios asignados.</Text>
              ) : (
                usuarios.map((u, i) => (
                  <View key={u.userId ?? u.id ?? `${u.email}-${i}`} style={[ui.filaLista, i < usuarios.length - 1 && ui.conDivisor]}>
                    <View style={ui.inicial}>
                      <Text style={ui.inicialTexto}>
                        {(u.firstName?.charAt(0) ?? '').toUpperCase()}{(u.lastName?.charAt(0) ?? '').toUpperCase()}
                      </Text>
                    </View>
                    <View style={ui.flex}>
                      <Text style={ui.filaTitulo} numberOfLines={1}>{u.firstName} {u.lastName}</Text>
                      <Text style={ui.sub} numberOfLines={1}>{u.email}</Text>
                    </View>
                    <Chip texto={u.role === 'OWNER' ? 'Dueño' : 'Personal'} />
                  </View>
                ))
              )}
            </View>

            {/* Acción según el estado */}
            {detalle.status === 'PENDING_REVIEW' && (
              <TouchableOpacity accessibilityRole="button"
                style={[ui.accion, { backgroundColor: Colors.success }]}
                onPress={() => setAccion({ tipo: 'approve', merchant: detalle })}
              >
                <Ionicons name="checkmark-circle" size={20} color={Colors.white} />
                <Text style={ui.accionTexto}>Aprobar comercio</Text>
              </TouchableOpacity>
            )}
            {detalle.status === 'ACTIVE' && (
              <TouchableOpacity accessibilityRole="button"
                style={[ui.accion, ui.accionSuave]}
                onPress={() => setAccion({ tipo: 'suspend', merchant: detalle })}
              >
                <Ionicons name="ban" size={18} color={Colors.errorText} />
                <Text style={[ui.accionTexto, { color: Colors.errorText }]}>Suspender comercio</Text>
              </TouchableOpacity>
            )}
            {detalle.status === 'SUSPENDED' && (
              <TouchableOpacity accessibilityRole="button"
                style={[ui.accion, { backgroundColor: Colors.success }]}
                onPress={() => setAccion({ tipo: 'restore', merchant: detalle })}
              >
                <Ionicons name="refresh" size={20} color={Colors.white} />
                <Text style={ui.accionTexto}>Reactivar comercio</Text>
              </TouchableOpacity>
            )}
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
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomSpace.scrollWithFab }]}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />}
        ListEmptyComponent={
          cargando ? (
            <RowListSkeleton label="Cargando comercios" avatar />
          ) : (
              <EmptyState
                icon="storefront-outline"
                title="Sin comercios"
                subtitle="No hay comercios que coincidan con los filtros"
              />
          )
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
      <TouchableOpacity accessibilityLabel="Nuevo comercio" accessibilityRole="button"
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        onPress={() => setShowCreate(true)}
        activeOpacity={0.8}
      >
        <Ionicons name="add" size={28} color={Colors.white} />
      </TouchableOpacity>

      {/* Modal de creación */}
      {showCreate && (
        <Modal visible animationType="slide" presentationStyle="pageSheet">
          <KeyboardAvoidingView style={[{ flex: 1 }, { paddingBottom: teclado }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.createContainer, { paddingTop: sheetTop }]}>
              <View style={styles.createHeader}>
                <TouchableOpacity accessibilityLabel="Cerrar" accessibilityRole="button" onPress={() => { setShowCreate(false); setFormError(null); setCuentaExistente(null) }} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={Colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.createTitle}>Nuevo Comercio</Text>
                <View style={{ width: 32 }} />
              </View>

              <ScrollView
                style={styles.createScroll}
                contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
                keyboardShouldPersistTaps="handled"
              >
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
                    <TouchableOpacity accessibilityRole="button"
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

                <LocationPickerField
                  value={ubicacion}
                  onChange={(coords, direccion) => {
                    setUbicacion(coords)
                    // La dirección del punto elegido rellena el campo si está
                    // vacío: el admin escribe menos y los dos datos concuerdan.
                    setForm((f) => (f.address.trim() ? f : { ...f, address: direccion }))
                  }}
                  label="Ubicación en el mapa"
                />

                {/* Sección: Usuario */}
                <Text style={[styles.createSectionTitle, { marginTop: 20 }]}>Datos del usuario</Text>

                <Text style={styles.createLabel}>Email *</Text>
                <TextInput
                  style={styles.createInput}
                  value={form.email}
                  onChangeText={(t) => {
                    setForm({ ...form, email: t })
                    // Otro correo, otra persona: la pregunta ya no corresponde.
                    setCuentaExistente(null)
                  }}
                  placeholder="restaurante@mandaditos.pe"
                  placeholderTextColor={Colors.textSecondary + '80'}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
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

                {cuentaExistente && (
                  <View style={styles.cuentaExistenteBox} accessibilityLiveRegion="polite">
                    <Text style={styles.cuentaExistenteTitulo}>
                      Este correo ya es la cuenta de {cuentaExistente.nombre}
                    </Text>
                    <Text style={styles.cuentaExistenteTexto}>
                      Si es la dueña del comercio, vincúlalo a esa cuenta: entra al panel con su misma
                      contraseña, sigue pidiendo como cliente en la app y puede pasar a modo comercio
                      desde su perfil. No se le manda invitación.
                    </Text>
                    {cuentaExistente.sinContrasena && (
                      <Text style={styles.cuentaExistenteTexto}>
                        Entra a la app con Google y no tiene contraseña: le mandamos a su correo el
                        enlace para crear la del panel web. Por seguridad no te lo mostramos.
                      </Text>
                    )}
                  </View>
                )}

                <TouchableOpacity accessibilityRole="button"
                  style={[styles.createSubmitBtn, formSending && { opacity: 0.6 }]}
                  onPress={() => handleCreate(cuentaExistente !== null)}
                  disabled={formSending}
                  activeOpacity={0.8}
                >
                  {formSending ? (
                    <ActivityIndicator color={Colors.white} />
                  ) : (
                    <>
                      <Ionicons name={cuentaExistente ? 'link' : 'checkmark-circle'} size={20} color={Colors.white} />
                      <Text style={styles.createSubmitText}>
                        {cuentaExistente ? 'Vincular y crear comercio' : 'Crear Comercio'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <View style={{ height: 40 }} />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}

      <DriverInvitationSheet
        visible={invitacion !== null}
        nombre={invitacion?.nombre ?? ''}
        comercio={invitacion?.comercio}
        invitation={invitacion?.invitation ?? null}
        onClose={() => setInvitacion(null)}
      />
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
  listContent: {
    padding: 16,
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
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.warningText,
  },
  docStatus: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    marginLeft: 8,
  },
  docStatusText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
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
    color: Colors.white,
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
    color: Colors.primaryText,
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
    color: Colors.errorText,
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
    color: Colors.white,
  },
  cuentaExistenteBox: {
    backgroundColor: Colors.warning + '1A',
    borderRadius: radius.md,
    padding: 12,
    marginTop: 12,
    gap: 4,
  },
  cuentaExistenteTitulo: {
    ...typography.bodyBold,
    color: Colors.warningText,
  },
  cuentaExistenteTexto: {
    ...typography.small,
    color: Colors.textPrimary,
  },
})

type Icono = keyof typeof Ionicons.glyphMap

const ICONO_RUBRO: Record<AdminMerchant['kind'], Icono> = {
  RESTAURANTE: 'restaurant',
  BODEGA: 'storefront',
  LICORERIA: 'wine',
  FARMACIA: 'medkit',
  OTRO: 'bag-handle',
}

/** Insignia en píldora: un View con el texto adentro (un Text con fondo se ve como bloque en Android). */
const Chip = ({
  texto,
  icono,
  aviso,
  exito,
  error,
}: {
  texto: string
  icono?: Icono
  aviso?: boolean
  exito?: boolean
  error?: boolean
}) => {
  const color = error ? Colors.error : aviso ? Colors.warning : exito ? Colors.success : null
  return (
    <View style={[ui.chip, color ? { backgroundColor: tint(color, 0.14) } : null]}>
      {icono ? <Ionicons name={icono} size={12} color={color ? legible(color) : Colors.textSecondary} /> : null}
      <Text style={[ui.chipTexto, color ? { color: legible(color) } : null]}>{texto}</Text>
    </View>
  )
}

const EstadoChip = ({ status }: { status: AdminMerchant['status'] }) => (
  <Chip
    texto={MERCHANT_STATUS_LABELS[status]}
    exito={status === 'ACTIVE'}
    aviso={status === 'PENDING_REVIEW'}
    error={status === 'SUSPENDED'}
  />
)

const Dato = ({ icono, etiqueta, valor, ultimo }: { icono: Icono; etiqueta: string; valor: string; ultimo?: boolean }) => (
  <View style={[ui.filaLista, !ultimo && ui.conDivisor]}>
    <View style={ui.tile}>
      <Ionicons name={icono} size={18} color={Colors.textSecondary} />
    </View>
    <View style={ui.flex}>
      <Text style={ui.sub}>{etiqueta}</Text>
      <Text style={ui.filaTitulo}>{valor}</Text>
    </View>
  </View>
)

// Rediseño 2026-11-12: lista y detalle con el lenguaje de las pantallas nuevas.
const ui = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rubro: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  nombre: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  sub: { ...typography.small, color: Colors.textSecondary, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.background,
  },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', lineHeight: 16, color: Colors.textSecondary },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  cerrar: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  cabeceraTitulo: { ...typography.title, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary, flex: 1 },
  detalle: { padding: spacing.md, gap: 0 },
  hero: { alignItems: 'center', paddingVertical: spacing.lg },
  rubroGrande: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  heroNombre: { ...typography.headline, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary, textAlign: 'center' },
  seccion: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
  lista: { paddingVertical: 4 },
  filaLista: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  conDivisor: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  tile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },
  filaTitulo: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  rechazo: { ...typography.small, color: Colors.errorText, marginTop: 2 },
  vacio: { ...typography.caption, color: Colors.textSecondary, paddingVertical: 12 },
  inicial: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  inicialTexto: { ...typography.caption, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText },
  accion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    borderRadius: radius.lg,
    marginTop: spacing.lg,
  },
  accionSuave: { backgroundColor: Colors.errorSurface, borderWidth: 1, borderColor: Colors.errorBorder },
  accionTexto: { ...typography.bodyBold, color: Colors.white },
})
