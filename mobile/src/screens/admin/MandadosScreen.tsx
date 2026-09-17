import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { errorMessage } from '../../utils/errorMessage'
import { useCachedQuery, invalidarCache } from '../../hooks/useCachedQuery'
import { EmptyState } from '../../components/EmptyState'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { AdminOrder } from '../../types/admin'

/**
 * Los mandados vivos, con las dos salidas de emergencia (ciclo 39).
 *
 * Lo que antes se hacía con UPDATE a mano en Supabase: soltar uno que se quedó
 * con un repartidor que no avanza, o cancelar el que ya no tiene arreglo.
 *
 * El barrido del ciclo 38 se ocupa solo de casi todo esto. Lo que queda para
 * acá es lo que el barrido no puede saber: que el cliente llamó, que el
 * repartidor avisó por otro lado, que hay un problema que no cabe en un plazo.
 */

const FILTROS = [
  { valor: undefined, etiqueta: 'Todos' },
  { valor: 'PENDING_ASSIGNMENT', etiqueta: 'Esperando' },
  { valor: 'ASSIGNED', etiqueta: 'Asignados' },
  { valor: 'PICKED_UP', etiqueta: 'Recogidos' },
  { valor: 'IN_TRANSIT', etiqueta: 'En camino' },
] as const

/** A partir de acá un mandado lleva demasiado vivo y conviene mirarlo. */
const MINUTOS_SOSPECHOSO = 45

export const MandadosScreen = () => {
  const [filtro, setFiltro] = React.useState<string | undefined>(undefined)
  const [accion, setAccion] = React.useState<{ tipo: 'cancel' | 'release'; order: AdminOrder } | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // Cambiar de filtro ya no vacía la lista: lo visto se recuerda y se vuelve
  // a pintar al instante.
  const {
    dato: orders = [],
    cargando,
    fallo,
    refrescar,
    revalidar,
  } = useCachedQuery(`admin:orders:${filtro ?? 'todos'}`, () => adminService.orders(filtro))

  /** Tras cancelar o liberar, lo guardado deja de ser cierto. */
  const cargar = React.useCallback(() => {
    invalidarCache('admin:orders:')
    refrescar()
  }, [refrescar])

  // Al volver a la pantalla se revalida, pero solo si lo guardado venció:
  // sin esto la lista quedaría congelada mientras la pantalla siga montada.
  useFocusEffect(
    React.useCallback(() => {
      revalidar()
    }, [revalidar]),
  )

  const confirmar = async (reason: string) => {
    if (!accion) return
    setEnviando(true)
    setError(null)
    try {
      if (accion.tipo === 'cancel') {
        await adminService.cancelOrder(accion.order.id, reason)
        notify.success('Mandado cancelado', 'Avisamos al cliente y al repartidor.')
      } else {
        await adminService.releaseOrder(accion.order.id, reason)
        notify.success('Mandado liberado', 'Vuelve a estar disponible para la flota.')
      }
      setAccion(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo completar'))
    } finally {
      setEnviando(false)
    }
  }

  const renderOrder = ({ item }: { item: AdminOrder }) => {
    const viejo = item.minutos_de_vida > MINUTOS_SOSPECHOSO
    const tieneRepartidor = item.repartidor != null

    return (
      <View style={[styles.tarjeta, viejo && styles.tarjetaVieja]}>
        <View style={styles.cabecera}>
          <Text style={styles.estado}>{item.status}</Text>
          <Text style={[styles.tiempo, viejo && styles.tiempoViejo]}>
            {item.minutos_de_vida < 60
              ? `${item.minutos_de_vida} min`
              : `${Math.round(item.minutos_de_vida / 60)} h`}
          </Text>
        </View>

        <Text style={styles.descripcion} numberOfLines={1}>
          {item.item_description ?? 'Sin descripción'}
        </Text>

        <View style={styles.metaFila}>
          <Ionicons name="person-outline" size={13} color={Colors.textSecondary} />
          <Text style={styles.meta}>{item.cliente}</Text>
          {tieneRepartidor && (
            <>
              <Ionicons name="bicycle-outline" size={13} color={Colors.textSecondary} />
              <Text style={styles.meta}>{item.repartidor}</Text>
            </>
          )}
        </View>

        <View style={styles.chips}>
          <Text style={styles.chip}>S/ {Number(item.delivery_fee).toFixed(2)}</Text>
          {item.ofertas > 0 && <Text style={styles.chip}>{item.ofertas} ofertas</Text>}
          {item.released_count > 0 && (
            <Text style={[styles.chip, styles.chipAviso]}>{item.released_count} reasignaciones</Text>
          )}
          {item.es_relevo && <Text style={[styles.chip, styles.chipAviso]}>relevo</Text>}
          {item.custody_state === 'PENDING_HANDOFF' && (
            <Text style={[styles.chip, styles.chipAviso]}>encargo en la calle</Text>
          )}
        </View>

        <View style={styles.acciones}>
          {tieneRepartidor && (
            <TouchableOpacity
              style={styles.accion}
              onPress={() => {
                setError(null)
                setAccion({ tipo: 'release', order: item })
              }}
            >
              <Ionicons name="swap-horizontal" size={16} color={Colors.textPrimary} />
              <Text style={styles.accionTexto}>Reasignar</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.accion, styles.accionRoja]}
            onPress={() => {
              setError(null)
              setAccion({ tipo: 'cancel', order: item })
            }}
          >
            <Ionicons name="close-circle-outline" size={16} color={Colors.error} />
            <Text style={[styles.accionTexto, styles.accionTextoRojo]}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Mandados" />

      <View style={styles.filtros}>
        {FILTROS.map((f) => (
          <TouchableOpacity
            key={f.etiqueta}
            style={[styles.filtro, filtro === f.valor && styles.filtroActivo]}
            onPress={() => setFiltro(f.valor)}
          >
            <Text style={[styles.filtroTexto, filtro === f.valor && styles.filtroTextoActivo]}>
              {f.etiqueta}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        renderItem={renderOrder}
        contentContainerStyle={styles.lista}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          fallo ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="No pudimos cargar los mandados"
              subtitle="Revisá tu conexión e intentá de nuevo"
              buttonLabel="Reintentar"
              onButtonPress={refrescar}
            />
          ) : (
            <EmptyState
              icon="checkmark-done-outline"
              title="Nada que atender"
              subtitle="No hay mandados con este filtro"
            />
          )
        }
      />

      <ReasonSheet
        visible={accion !== null}
        title={accion?.tipo === 'cancel' ? '¿Cancelar este mandado?' : '¿Quitárselo al repartidor?'}
        description={
          accion?.tipo === 'cancel'
            ? 'Se cancela y se borra. Avisamos al cliente y al repartidor, y queda registrado con tu nombre.'
            : 'El mandado vuelve a la bolsa para que lo tome otro. El cliente lo conserva.'
        }
        confirmLabel={accion?.tipo === 'cancel' ? 'Cancelar mandado' : 'Reasignar'}
        destructive={accion?.tipo === 'cancel'}
        busy={enviando}
        error={error}
        onClose={() => setAccion(null)}
        onConfirm={confirmar}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  filtros: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  filtro: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: Colors.surface,
  },
  filtroActivo: { backgroundColor: Colors.primary },
  filtroTexto: { ...typography.small, color: Colors.textSecondary },
  filtroTextoActivo: { color: '#FFFFFF', fontWeight: '700' },
  lista: { paddingBottom: 24, gap: 12 },
  tarjeta: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 8,
    ...clayShadow,
  },
  // Un mandado que lleva demasiado vivo se marca: es el que hay que mirar.
  tarjetaVieja: { borderWidth: 1, borderColor: 'rgba(255, 149, 0, 0.4)' },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  estado: { ...typography.small, fontWeight: '700', color: Colors.textSecondary },
  tiempo: { ...typography.small, color: Colors.textSecondary },
  tiempoViejo: { color: Colors.warning, fontWeight: '700' },
  descripcion: { ...typography.body, color: Colors.textPrimary },
  metaFila: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  meta: { ...typography.small, color: Colors.textSecondary, marginRight: 6 },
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
  accionTextoRojo: { color: Colors.error },
})
