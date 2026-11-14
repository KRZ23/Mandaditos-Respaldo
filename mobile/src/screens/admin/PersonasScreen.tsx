import React from 'react'
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet, RefreshControl, Modal, ScrollView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { useCachedQuery, invalidarCache } from '../../hooks/useCachedQuery'
import { FilterChips } from '../../components/admin/FilterChips'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { NewDriverForm } from '../../components/admin/NewDriverForm'
import { DriverInvitationSheet } from '../../components/admin/DriverInvitationSheet'
import { BadgeCatalogSheet } from '../../components/admin/BadgeCatalogSheet'
import { UserBadgesSheet } from '../../components/admin/UserBadgesSheet'
import { Colors, legible } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import {
  ACCOUNT_STATUS_LABELS,
  SUSPENSION_DURATIONS,
  SUSPENSION_LABELS,
  SUSPENSION_HINTS,
  type AdminUser,
  type BadgeCatalogItem,
  type DriverIncidents,
  type DriverInvitation,
  type SuspensionDuration,
} from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/** Los tramos, en el orden en que se leen: del más suave al más duro. */
const OPCIONES_SUSPENSION = SUSPENSION_DURATIONS.map((valor) => ({
  value: valor,
  label: SUSPENSION_LABELS[valor],
  hint: SUSPENSION_HINTS[valor],
}))

/**
 * Las personas de la plataforma (ciclo 39).
 *
 * Con lo que hace falta para decidir sobre alguien sin salir de la pantalla:
 * cuántas entregas hizo, cuántas soltó, y —tocando— el detalle de cada abandono
 * con el texto que escribió. Eso último es lo que el ciclo 38 lleva guardando
 * desde entonces sin que nadie pudiera verlo.
 */

const FILTROS = [
  { valor: undefined, etiqueta: 'Todos' },
  { valor: 'DRIVER', etiqueta: 'Repartidores' },
  { valor: 'CLIENT', etiqueta: 'Clientes' },
] as const

/**
 * Ciclo 85: la cuenta la creó el panel y la persona todavía no creó su
 * contraseña. Solo así el servidor acepta mandar un enlace nuevo.
 */
const invitacionPendiente = (u: AdminUser) => u.invited_at !== null && u.activated_at === null

type AccionPersona =
  | { tipo: 'suspend' | 'restore' | 'invite'; user: AdminUser }
  | { tipo: 'badge-grant' | 'badge-revoke'; user: AdminUser; badge: BadgeCatalogItem }

const COLOR_ESTADO: Record<AdminUser['account_status'], string> = {
  ACTIVE: Colors.success,
  PENDING_REVIEW: Colors.warning,
  SUSPENDED: Colors.error,
}

export const PersonasScreen = () => {
  const bottomSpace = useBottomSpace()
  const insets = useSafeAreaInsets()
  const [rol, setRol] = React.useState<string | undefined>('DRIVER')
  const [buscar, setBuscar] = React.useState('')
  const [consulta, setConsulta] = React.useState('')
  const [accion, setAccion] = React.useState<AccionPersona | null>(null)
  const [usuarioInsignias, setUsuarioInsignias] = React.useState<AdminUser | null>(null)
  const [catalogoAbierto, setCatalogoAbierto] = React.useState(false)
  const [insignias, setInsignias] = React.useState<BadgeCatalogItem[]>([])
  const [cargandoInsignias, setCargandoInsignias] = React.useState(false)
  const [guardandoInsignia, setGuardandoInsignia] = React.useState(false)
  const [errorCatalogo, setErrorCatalogo] = React.useState<string | null>(null)
  const [altaAbierta, setAltaAbierta] = React.useState(false)
  // El enlace recién creado. Vive solo en memoria: es una credencial y no se
  // guarda en ningún caché.
  const [invitacion, setInvitacion] = React.useState<{
    nombre: string
    invitation: DriverInvitation
    enRevision: boolean
  } | null>(null)

  /**
   * Abre la hoja del enlace cuando la anterior —el formulario o la del
   * motivo— ya se fue. En iOS, presentar un `Modal` mientras otro se está
   * cerrando hace que el nuevo no aparezca.
   */
  const mostrarInvitacion = (datos: NonNullable<typeof invitacion>) => {
    if (Platform.OS === 'ios') setTimeout(() => setInvitacion(datos), 450)
    else setInvitacion(datos)
  }
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [detalle, setDetalle] = React.useState<{ user: AdminUser; datos: DriverIncidents } | null>(null)

  React.useEffect(() => {
    const timer = setTimeout(() => setConsulta(buscar.trim()), 300)
    return () => clearTimeout(timer)
  }, [buscar])

  const cargarInsignias = React.useCallback(async () => {
    setCargandoInsignias(true)
    try {
      setInsignias(await adminService.badges())
    } catch (err) {
      notifyError(err, 'No se pudo cargar el catálogo de insignias')
    } finally {
      setCargandoInsignias(false)
    }
  }, [])

  React.useEffect(() => { void cargarInsignias() }, [cargarInsignias])

  const crearInsignia = async (input: { title: string; description: string; reason: string }) => {
    setGuardandoInsignia(true)
    setErrorCatalogo(null)
    try {
      const creada = await adminService.createBadge(input)
      setInsignias((actuales) => [...actuales, creada].sort((a, b) => a.title.localeCompare(b.title, 'es')))
      notify.success('Insignia creada', 'Ya puedes otorgarla desde la ficha de una persona.')
    } catch (err) {
      setErrorCatalogo(errorMessage(err, 'No se pudo crear la insignia'))
      throw err
    } finally {
      setGuardandoInsignia(false)
    }
  }

  // Cambiar de rol ya no vacía la lista: lo visto se recuerda y se vuelve a
  // pintar al instante.
  const {
    dato: users = [],
    cargando,
    fallo,
    refrescar,
    revalidar,
  } = useCachedQuery(`admin:users:${rol ?? 'todos'}:${consulta}`, () => adminService.users({ role: rol, search: consulta || undefined }))

  /** Tras suspender o restaurar, lo guardado deja de ser cierto. */
  const cargar = React.useCallback(() => {
    invalidarCache('admin:users:')
    refrescar()
  }, [refrescar])

  // Al volver a la pantalla se revalida, pero solo si lo guardado venció:
  // sin esto la lista quedaría congelada mientras la pantalla siga montada.
  useFocusEffect(
    React.useCallback(() => {
      revalidar()
    }, [revalidar]),
  )

  const abrirIncidentes = async (user: AdminUser) => {
    try {
      setDetalle({ user, datos: await adminService.incidents(user.id) })
    } catch (err) {
      notifyError(err, 'No se pudo cargar el historial')
    }
  }

  const elegirInsignia = (badge: BadgeCatalogItem, granted: boolean) => {
    const user = usuarioInsignias
    if (!user) return
    setUsuarioInsignias(null)
    const abrir = () => {
      setError(null)
      setAccion({ tipo: granted ? 'badge-revoke' : 'badge-grant', user, badge })
    }
    if (Platform.OS === 'ios') setTimeout(abrir, 450)
    else abrir()
  }

  const confirmar = async (reason: string, duracion?: string) => {
    if (!accion) return
    setEnviando(true)
    setError(null)
    try {
      if (accion.tipo === 'suspend') {
        // La hoja no deja confirmar sin elegir tramo, así que esto no debería
        // pasar nunca. Si pasara, mejor un error visible que suspender de por
        // vida por un valor que nadie eligió.
        if (!duracion) {
          setError('Elige cuánto dura la suspensión')
          return
        }
        const r = await adminService.suspend(
          accion.user.id,
          reason,
          duracion as SuspensionDuration,
        )
        notify.success(
          'Cuenta suspendida',
          [
            r.suspendedUntil
              ? `Vuelve el ${new Date(r.suspendedUntil).toLocaleDateString('es-PE', {
                  day: 'numeric',
                  month: 'long',
                })}.`
              : 'Es indefinida: solo un admin puede levantarla.',
            r.mandadoLiberado ? 'Su mandado en curso volvió a la bolsa.' : null,
          ]
            .filter(Boolean)
            .join(' '),
        )
      } else if (accion.tipo === 'invite') {
        const r = await adminService.renewDriverInvitation(accion.user.id, reason)
        mostrarInvitacion({
          nombre: accion.user.first_name,
          invitation: r.invitation,
          enRevision: accion.user.account_status === 'PENDING_REVIEW',
        })
      } else if (accion.tipo === 'badge-grant') {
        await adminService.grantBadge(accion.user.id, accion.badge.code, reason)
        notify.success('Insignia otorgada', `${accion.badge.title} ya aparece en el perfil de ${accion.user.first_name}.`)
      } else if (accion.tipo === 'badge-revoke') {
        await adminService.revokeBadge(accion.user.id, accion.badge.code, reason)
        notify.success('Insignia quitada', `${accion.badge.title} ya no aparece en ese perfil.`)
      } else {
        await adminService.restore(accion.user.id, reason)
        notify.success('Cuenta restaurada', 'Tendrá que volver a iniciar sesión.')
      }
      setAccion(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo completar'))
    } finally {
      setEnviando(false)
    }
  }

  const renderUser = ({ item }: { item: AdminUser }) => {
    // Ciclo 89: un repartidor en modo cliente sigue siendo repartidor acá.
    const esRepartidor = item.is_driver || item.role === 'DRIVER'
    const esAdmin = item.role === 'PLATFORM_ADMIN'

    return (
      <TouchableOpacity
        accessibilityRole={esRepartidor ? 'button' : undefined}
        style={styles.tarjeta}
        onPress={() => esRepartidor && abrirIncidentes(item)}
        disabled={!esRepartidor}
        activeOpacity={esRepartidor ? 0.7 : 1}
      >
        <View style={styles.cabecera}>
          <Text style={styles.nombre}>
            {item.first_name} {item.last_name}
          </Text>
          <View style={[styles.pill, { backgroundColor: COLOR_ESTADO[item.account_status] + '22' }]}>
            <Text style={[styles.pillTexto, { color: legible(COLOR_ESTADO[item.account_status]) }]}>
              {ACCOUNT_STATUS_LABELS[item.account_status]}
            </Text>
          </View>
        </View>

        <Text style={styles.email}>{item.email}</Text>

        {esRepartidor && (
          <View style={styles.chips}>
            <Text style={styles.chip}>{item.entregas} entregas</Text>
            {item.abandonos > 0 && (
              <Text style={[styles.chip, styles.chipAviso]}>{item.abandonos} abandonos</Text>
            )}
            {/* El peso de HOY, que es lo que decide si puede ofertar. El total
                histórico de al lado solo crece y no dice cómo va ahora. */}
            {item.peso_abandonos > 0 && (
              <Text style={[styles.chip, styles.chipGrave]}>
                peso {item.peso_abandonos} en 24 h
              </Text>
            )}
            {item.calificacion != null && <Text style={styles.chip}>★ {item.calificacion}</Text>}
            {item.vehicle_plate && <Text style={styles.chip}>{item.vehicle_plate}</Text>}
            {invitacionPendiente(item) && (
              <Text style={[styles.chip, styles.chipAviso]}>Invitación pendiente</Text>
            )}
            {item.role === 'CLIENT' && <Text style={styles.chip}>En modo cliente</Text>}
          </View>
        )}

        {item.suspended_reason && (
          <Text style={styles.motivo} numberOfLines={2}>
            Suspendido: {item.suspended_reason}
          </Text>
        )}

        {item.badges?.length ? (
          <View style={styles.chips}>
            {item.badges.map((badge) => <Text key={badge.code} style={[styles.chip, styles.chipInsignia]}>♢ {badge.title}</Text>)}
          </View>
        ) : null}

        {/* Cuánto le queda. Sin esto, una suspensión de 24 h y una de por vida
            se ven exactamente igual en la lista, que es el problema que el
            ciclo 43 vino a arreglar. */}
        {item.account_status === 'SUSPENDED' && (
          <Text style={styles.motivo}>
            {item.suspended_until
              ? `Hasta el ${new Date(item.suspended_until).toLocaleDateString('es-PE', {
                  day: 'numeric',
                  month: 'long',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : 'Indefinida'}
          </Text>
        )}

        {/* A otro admin no se le ofrece ninguna acción: el servidor lo rechaza,
            y enseñar un botón que siempre falla es peor que no tenerlo. */}
        {!esAdmin && (
          <View style={styles.acciones}>
            <TouchableOpacity accessibilityRole="button" style={styles.accion} onPress={() => setUsuarioInsignias(item)}>
              <Ionicons name="ribbon-outline" size={16} color={Colors.primaryText} />
              <Text style={styles.accionTexto}>Insignias{item.badges?.length ? ` · ${item.badges.length}` : ''}</Text>
            </TouchableOpacity>
            {item.account_status === 'SUSPENDED' ? (
              <TouchableOpacity accessibilityRole="button"
                style={styles.accion}
                onPress={() => {
                  setError(null)
                  setAccion({ tipo: 'restore', user: item })
                }}
              >
                <Ionicons name="refresh-outline" size={16} color={Colors.success} />
                <Text style={[styles.accionTexto, { color: Colors.successText }]}>Restaurar</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity accessibilityRole="button"
                style={[styles.accion, styles.accionRoja]}
                onPress={() => {
                  setError(null)
                  setAccion({ tipo: 'suspend', user: item })
                }}
              >
                <Ionicons name="ban-outline" size={16} color={Colors.error} />
                <Text style={[styles.accionTexto, { color: Colors.errorText }]}>Suspender</Text>
              </TouchableOpacity>
            )}
            {esRepartidor && invitacionPendiente(item) ? (
              <TouchableOpacity accessibilityRole="button"
                style={styles.accion}
                onPress={() => {
                  setError(null)
                  setAccion({ tipo: 'invite', user: item })
                }}
              >
                <Ionicons name="link-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.accionTexto}>Nuevo enlace</Text>
              </TouchableOpacity>
            ) : esRepartidor ? (
              <TouchableOpacity accessibilityRole="button" style={styles.accion} onPress={() => abrirIncidentes(item)}>
                <Ionicons name="document-text-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.accionTexto}>Historial</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </TouchableOpacity>
    )
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Personas" />

      <View style={styles.busqueda}>
        <Ionicons name="search-outline" size={18} color={Colors.textSecondary} />
        <TextInput
          value={buscar}
          onChangeText={setBuscar}
          placeholder="Buscar por nombre o correo"
          placeholderTextColor={Colors.textDisabled}
          style={styles.busquedaInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Buscar persona por nombre o correo"
        />
        {buscar ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Limpiar búsqueda" onPress={() => setBuscar('')}><Ionicons name="close-circle" size={18} color={Colors.textDisabled} /></TouchableOpacity> : null}
      </View>

      <FilterChips
        opciones={FILTROS}
        valor={rol}
        onChange={setRol}
        accessibilityLabel="Filtrar personas por rol"
      />

      <View style={styles.catalogoBarra}>
        <Text style={styles.catalogoAyuda}>Insignias para reconocer a la comunidad</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.configurarInsignias} onPress={() => { setErrorCatalogo(null); setCatalogoAbierto(true) }}>
          <Ionicons name="settings-outline" size={16} color={Colors.primaryText} />
          <Text style={styles.configurarTexto}>Configurar insignias</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        renderItem={renderUser}
        contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scrollWithFab }]}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          cargando ? (
            <RowListSkeleton label="Cargando personas" avatar />
          ) : (
            fallo ? (
              <EmptyState
                icon="cloud-offline-outline"
                title="No pudimos cargar las personas"
                subtitle="Revisa tu conexión e intenta de nuevo"
                buttonLabel="Reintentar"
                onButtonPress={refrescar}
              />
            ) : (
              <EmptyState icon="people-outline" title="Sin personas" subtitle="No hay nadie con este filtro" />
            )
          )
        }
      />

      {/* Alta de repartidores (ciclo 85). Con el filtro de clientes no se
          ofrece: un cliente se registra solo desde la app. */}
      {rol !== 'CLIENT' && (
        <TouchableOpacity accessibilityRole="button"
          style={[styles.fab, { bottom: insets.bottom + 16 }]}
          onPress={() => setAltaAbierta(true)}
          activeOpacity={0.8}
          accessibilityLabel="Nuevo repartidor"
        >
          <Ionicons name="person-add-outline" size={24} color={Colors.white} />
        </TouchableOpacity>
      )}

      <NewDriverForm
        visible={altaAbierta}
        onClose={() => setAltaAbierta(false)}
        onCreated={({ nombre, accountStatus, invitation }) => {
          setAltaAbierta(false)
          mostrarInvitacion({ nombre, invitation, enRevision: accountStatus === 'PENDING_REVIEW' })
          cargar()
        }}
        onEnabled={({ nombre, accountStatus }) => {
          setAltaAbierta(false)
          notify.success(
            `${nombre} ya puede repartir`,
            accountStatus === 'PENDING_REVIEW'
              ? 'Entra a modo repartidor desde su perfil. Antes de ponerse en línea tiene que subir sus documentos.'
              : 'Entra a modo repartidor desde su perfil, con su misma cuenta.',
          )
          cargar()
        }}
      />

      <DriverInvitationSheet
        visible={invitacion !== null}
        nombre={invitacion?.nombre ?? ''}
        invitation={invitacion?.invitation ?? null}
        enRevision={invitacion?.enRevision}
        onClose={() => setInvitacion(null)}
      />

      <BadgeCatalogSheet
        visible={catalogoAbierto}
        badges={insignias}
        busy={guardandoInsignia || cargandoInsignias}
        error={errorCatalogo}
        onClose={() => setCatalogoAbierto(false)}
        onCreate={crearInsignia}
      />

      <UserBadgesSheet
        visible={usuarioInsignias !== null}
        user={usuarioInsignias}
        badges={insignias}
        onClose={() => setUsuarioInsignias(null)}
        onChoose={elegirInsignia}
      />

      <ReasonSheet
        visible={accion !== null}
        title={
          accion?.tipo === 'suspend'
            ? '¿Suspender esta cuenta?'
            : accion?.tipo === 'invite'
              ? '¿Mandar un enlace nuevo?'
              : accion?.tipo === 'badge-grant'
                ? `¿Otorgar “${accion.badge.title}”?`
                : accion?.tipo === 'badge-revoke'
                  ? `¿Quitar “${accion.badge.title}”?`
                  : '¿Restaurar la cuenta?'
        }
        description={
          accion?.tipo === 'suspend'
            ? 'Se cierra su sesión de inmediato y no podrá volver a entrar. Si tiene un mandado en curso, vuelve a la bolsa.'
            : accion?.tipo === 'invite'
              ? 'El enlace anterior deja de servir. Le mandamos el nuevo por correo y te lo mostramos para compartirlo.'
              : accion?.tipo === 'badge-grant'
                ? `La insignia se mostrará en el perfil de ${accion.user.first_name} y, si reparte, también a sus clientes.`
                : accion?.tipo === 'badge-revoke'
                  ? 'La insignia dejará de mostrarse. La concesión anterior quedará en el historial.'
                  : 'Podrá volver a entrar. Tendrá que iniciar sesión de nuevo.'
        }
        confirmLabel={
          accion?.tipo === 'suspend' ? 'Suspender' : accion?.tipo === 'invite' ? 'Mandar enlace' : accion?.tipo === 'badge-grant' ? 'Otorgar' : accion?.tipo === 'badge-revoke' ? 'Quitar insignia' : 'Restaurar'
        }
        destructive={accion?.tipo === 'suspend' || accion?.tipo === 'badge-revoke'}
        choices={accion?.tipo === 'suspend' ? OPCIONES_SUSPENSION : undefined}
        choiceLabel="¿Cuánto dura?"
        busy={enviando}
        error={error}
        onClose={() => setAccion(null)}
        onConfirm={confirmar}
      />

      {/* El historial de incidentes. Acá SÍ se muestra el texto que escribió el
          repartidor: es la única forma de distinguir a quien tuvo un mal día de
          quien abandona siempre, y esa distinción es todo el punto. */}
      <Modal visible={detalle !== null} animationType="slide" onRequestClose={() => setDetalle(null)}>
        <View style={[styles.modal, { paddingTop: insets.top + 16 }]}>
          <View style={styles.modalCabecera}>
            <Text style={styles.titulo}>{detalle?.user.first_name} {detalle?.user.last_name}</Text>
            <TouchableOpacity hitSlop={8} accessibilityLabel="Cerrar" accessibilityRole="button" onPress={() => setDetalle(null)} style={styles.cerrar}>
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={[styles.modalContenido, { paddingBottom: bottomSpace.scroll }]}>
            {detalle?.datos.resumen && (
              <View style={styles.resumenFila}>
                <View style={styles.resumenCaja}>
                  <Text style={styles.resumenValor}>{detalle.datos.resumen.completados}</Text>
                  <Text style={styles.resumenEtiqueta}>completados</Text>
                </View>
                <View style={styles.resumenCaja}>
                  <Text style={[styles.resumenValor, { color: Colors.warningText }]}>
                    {detalle.datos.resumen.abandonos}
                  </Text>
                  <Text style={styles.resumenEtiqueta}>abandonos</Text>
                </View>
                <View style={styles.resumenCaja}>
                  <Text style={[styles.resumenValor, { color: Colors.errorText }]}>
                    {detalle.datos.resumen.custodias_abiertas}
                  </Text>
                  <Text style={styles.resumenEtiqueta}>encargos sin entregar</Text>
                </View>
              </View>
            )}

            <Text style={styles.seccion}>Mandados que soltó</Text>
            {detalle?.datos.incidentes.length === 0 && (
              <Text style={styles.vacio}>Ninguno. Nunca soltó un mandado.</Text>
            )}
            {detalle?.datos.incidentes.map((inc, i) => (
              <View key={i} style={styles.incidente}>
                <View style={styles.incidenteCabecera}>
                  <Text style={styles.incidenteMotivo}>{inc.release_reason ?? 'Sin motivo'}</Text>
                  <Text style={styles.incidenteFecha}>
                    {new Date(inc.released_at).toLocaleDateString('es-PE')}
                  </Text>
                </View>
                {inc.item_description && (
                  <Text style={styles.incidenteMandado} numberOfLines={1}>{inc.item_description}</Text>
                )}
                {inc.release_notes && <Text style={styles.incidenteTexto}>{inc.release_notes}</Text>}
                {inc.custody_state === 'PENDING_HANDOFF' && (
                  <Text style={styles.incidenteAviso}>Todavía tiene este encargo</Text>
                )}
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  // Sin `paddingHorizontal`: el `AppHeader` ya trae el suyo y debe llegar a los
  // bordes como en el resto de las vistas. Con el padding acá quedaba hundido,
  // con las esquinas redondeadas flotando, y los filtros no podían desplazarse
  // de lado a lado. El margen vive ahora en el contenido de la lista.
  container: { flex: 1, backgroundColor: Colors.background },
  busqueda: { marginHorizontal: 20, marginTop: 10, marginBottom: 4, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: radius.md, borderWidth: 1, borderColor: Colors.borderWarm, backgroundColor: Colors.surface, paddingHorizontal: 12 },
  busquedaInput: { flex: 1, ...typography.body, color: Colors.textPrimary },
  titulo: { ...typography.headline, color: Colors.textPrimary, marginBottom: 12 },
  // El fondo deja sitio al botón de alta, que flota sobre la última tarjeta.
  lista: { paddingHorizontal: 20, gap: 12 },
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
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nombre: { ...typography.bodyBold, color: Colors.textPrimary, flex: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  pillTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  email: { ...typography.small, color: Colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    ...typography.small,
    color: Colors.textSecondary,
    backgroundColor: Colors.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  chipAviso: { color: Colors.warningText },
  chipGrave: { color: Colors.errorText, backgroundColor: Colors.errorBg },
  chipInsignia: { color: Colors.primaryText, backgroundColor: Colors.chipBg },
  motivo: { ...typography.small, color: Colors.errorText },
  catalogoBarra: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  catalogoAyuda: { ...typography.small, color: Colors.textSecondary, flex: 1 },
  configurarInsignias: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.surface, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.md, ...clayShadow },
  configurarTexto: { ...typography.small, color: Colors.primaryText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  acciones: { flexDirection: 'row', gap: 8, marginTop: 4 },
  accion: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  accionRoja: { backgroundColor: Colors.errorBg },
  accionTexto: { ...typography.small, color: Colors.textPrimary },
  modal: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  modalCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cerrar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  modalContenido: { gap: 10 },
  resumenFila: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  resumenCaja: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 12,
    alignItems: 'center',
    gap: 2,
  },
  resumenValor: { ...typography.headline, color: Colors.textPrimary },
  resumenEtiqueta: { ...typography.small, color: Colors.textSecondary, textAlign: 'center' },
  seccion: { ...typography.bodyBold, color: Colors.textSecondary, marginTop: 8 },
  vacio: { ...typography.small, color: Colors.textSecondary },
  incidente: { backgroundColor: Colors.surface, borderRadius: radius.md, padding: 12, gap: 4 },
  incidenteCabecera: { flexDirection: 'row', justifyContent: 'space-between' },
  incidenteMotivo: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700', color: Colors.textPrimary },
  incidenteFecha: { ...typography.small, color: Colors.textSecondary },
  incidenteMandado: { ...typography.small, color: Colors.textSecondary },
  incidenteTexto: { ...typography.small, color: Colors.textPrimary },
  incidenteAviso: { ...typography.small, color: Colors.errorText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
})
