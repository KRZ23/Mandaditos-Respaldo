import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl, Modal, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { useCachedQuery, invalidarCache } from '../../hooks/useCachedQuery'
import { EmptyState } from '../../components/EmptyState'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import {
  ACCOUNT_STATUS_LABELS,
  SUSPENSION_DURATIONS,
  SUSPENSION_LABELS,
  SUSPENSION_HINTS,
  type AdminUser,
  type DriverIncidents,
  type SuspensionDuration,
} from '../../types/admin'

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

const COLOR_ESTADO: Record<AdminUser['account_status'], string> = {
  ACTIVE: Colors.success,
  PENDING_REVIEW: Colors.warning,
  SUSPENDED: Colors.error,
}

export const PersonasScreen = () => {
  const insets = useSafeAreaInsets()
  const [rol, setRol] = React.useState<string | undefined>('DRIVER')
  const [accion, setAccion] = React.useState<{ tipo: 'suspend' | 'restore'; user: AdminUser } | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [detalle, setDetalle] = React.useState<{ user: AdminUser; datos: DriverIncidents } | null>(null)

  // Cambiar de rol ya no vacía la lista: lo visto se recuerda y se vuelve a
  // pintar al instante.
  const {
    dato: users = [],
    cargando,
    fallo,
    refrescar,
    revalidar,
  } = useCachedQuery(`admin:users:${rol ?? 'todos'}`, () => adminService.users({ role: rol }))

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
    const esRepartidor = item.role === 'DRIVER'
    const esAdmin = item.role === 'PLATFORM_ADMIN'

    return (
      <TouchableOpacity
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
            <Text style={[styles.pillTexto, { color: COLOR_ESTADO[item.account_status] }]}>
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
          </View>
        )}

        {item.suspended_reason && (
          <Text style={styles.motivo} numberOfLines={2}>
            Suspendido: {item.suspended_reason}
          </Text>
        )}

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
            {item.account_status === 'SUSPENDED' ? (
              <TouchableOpacity
                style={styles.accion}
                onPress={() => {
                  setError(null)
                  setAccion({ tipo: 'restore', user: item })
                }}
              >
                <Ionicons name="refresh-outline" size={16} color={Colors.success} />
                <Text style={[styles.accionTexto, { color: Colors.success }]}>Restaurar</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.accion, styles.accionRoja]}
                onPress={() => {
                  setError(null)
                  setAccion({ tipo: 'suspend', user: item })
                }}
              >
                <Ionicons name="ban-outline" size={16} color={Colors.error} />
                <Text style={[styles.accionTexto, { color: Colors.error }]}>Suspender</Text>
              </TouchableOpacity>
            )}
            {esRepartidor && (
              <TouchableOpacity style={styles.accion} onPress={() => abrirIncidentes(item)}>
                <Ionicons name="document-text-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.accionTexto}>Historial</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </TouchableOpacity>
    )
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Personas" />

      <View style={styles.filtros}>
        {FILTROS.map((f) => (
          <TouchableOpacity
            key={f.etiqueta}
            style={[styles.filtro, rol === f.valor && styles.filtroActivo]}
            onPress={() => setRol(f.valor)}
          >
            <Text style={[styles.filtroTexto, rol === f.valor && styles.filtroTextoActivo]}>
              {f.etiqueta}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        renderItem={renderUser}
        contentContainerStyle={styles.lista}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          fallo ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="No pudimos cargar las personas"
              subtitle="Revisá tu conexión e intentá de nuevo"
              buttonLabel="Reintentar"
              onButtonPress={refrescar}
            />
          ) : (
            <EmptyState icon="people-outline" title="Sin personas" subtitle="No hay nadie con este filtro" />
          )
        }
      />

      <ReasonSheet
        visible={accion !== null}
        title={accion?.tipo === 'suspend' ? '¿Suspender esta cuenta?' : '¿Restaurar la cuenta?'}
        description={
          accion?.tipo === 'suspend'
            ? 'Se cierra su sesión de inmediato y no podrá volver a entrar. Si tiene un mandado en curso, vuelve a la bolsa.'
            : 'Podrá volver a entrar. Tendrá que iniciar sesión de nuevo.'
        }
        confirmLabel={accion?.tipo === 'suspend' ? 'Suspender' : 'Restaurar'}
        destructive={accion?.tipo === 'suspend'}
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
            <TouchableOpacity onPress={() => setDetalle(null)} style={styles.cerrar}>
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.modalContenido}>
            {detalle?.datos.resumen && (
              <View style={styles.resumenFila}>
                <View style={styles.resumenCaja}>
                  <Text style={styles.resumenValor}>{detalle.datos.resumen.completados}</Text>
                  <Text style={styles.resumenEtiqueta}>completados</Text>
                </View>
                <View style={styles.resumenCaja}>
                  <Text style={[styles.resumenValor, { color: Colors.warning }]}>
                    {detalle.datos.resumen.abandonos}
                  </Text>
                  <Text style={styles.resumenEtiqueta}>abandonos</Text>
                </View>
                <View style={styles.resumenCaja}>
                  <Text style={[styles.resumenValor, { color: Colors.error }]}>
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
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  titulo: { ...typography.headline, color: Colors.textPrimary, marginBottom: 12 },
  filtros: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  filtro: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: Colors.surface },
  filtroActivo: { backgroundColor: Colors.primary },
  filtroTexto: { ...typography.small, color: Colors.textSecondary },
  filtroTextoActivo: { color: '#FFFFFF', fontWeight: '700' },
  lista: { paddingBottom: 24, gap: 12 },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nombre: { ...typography.bodyBold, color: Colors.textPrimary, flex: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  pillTexto: { ...typography.small, fontWeight: '700' },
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
  chipAviso: { color: Colors.warning },
  chipGrave: { color: Colors.error, backgroundColor: 'rgba(255, 59, 48, 0.08)' },
  motivo: { ...typography.small, color: Colors.error },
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
  accionRoja: { backgroundColor: 'rgba(255, 59, 48, 0.08)' },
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
  modalContenido: { paddingBottom: 32, gap: 10 },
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
  incidenteMotivo: { ...typography.small, fontWeight: '700', color: Colors.textPrimary },
  incidenteFecha: { ...typography.small, color: Colors.textSecondary },
  incidenteMandado: { ...typography.small, color: Colors.textSecondary },
  incidenteTexto: { ...typography.small, color: Colors.textPrimary },
  incidenteAviso: { ...typography.small, color: Colors.error, fontWeight: '700' },
})
