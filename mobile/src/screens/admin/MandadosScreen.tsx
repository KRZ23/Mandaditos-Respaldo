import React from 'react'
import { ORDER_STATUS_LABELS } from '../../components/OrderStatusBadge'
import type { OrderStatus } from '../../types'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { errorMessage } from '../../utils/errorMessage'
import { useCachedQuery, invalidarCache } from '../../hooks/useCachedQuery'
import { FilterChips } from '../../components/admin/FilterChips'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors, tint } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { AdminOrder, AdminCandidate } from '../../types/admin'
import { formatDistance } from '../../utils'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { formatCurrency } from '../../utils'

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
  // Plan 93: los traspasos que nadie tomó. Son los que hay que asignar a mano.
  { valor: 'URGENT', etiqueta: 'Urgentes' },
  { valor: 'PENDING_ASSIGNMENT', etiqueta: 'Esperando' },
  { valor: 'ASSIGNED', etiqueta: 'Asignados' },
  { valor: 'PICKED_UP', etiqueta: 'Recogidos' },
  { valor: 'IN_TRANSIT', etiqueta: 'En camino' },
] as const

/** A partir de acá un mandado lleva demasiado vivo y conviene mirarlo. */
const MINUTOS_SOSPECHOSO = 45

/** Cada cuánto se refresca la lista mientras está a la vista. */
const REFRESCO_MS = 15000

/**
 * Insignia de dato. Un `View` con el texto adentro: el `Text` con fondo y
 * bordes redondeados se pintaba en Android con el alto de línea entero y
 * quedaba como un bloque pegado a los botones (2026-11-12).
 */
const Chip = ({ texto, aviso = false }: { texto: string; aviso?: boolean }) => (
  <View style={[styles.chip, aviso && styles.chipAviso]}>
    <Text style={[styles.chipTexto, aviso && styles.chipTextoAviso]}>{texto}</Text>
  </View>
)

export const MandadosScreen = () => {
  const bottomSpace = useBottomSpace()
  const [filtro, setFiltro] = React.useState<string | undefined>(undefined)
  const [accion, setAccion] = React.useState<{ tipo: 'cancel' | 'release' | 'assign'; order: AdminOrder } | null>(null)
  /** Plan 93: a quién se le puede asignar el mandado elegido, por cercanía. */
  const [candidatos, setCandidatos] = React.useState<AdminCandidate[]>([])
  const [buscando, setBuscando] = React.useState<string | null>(null)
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
  //
  // 2026-11-12: y mientras está a la vista se refresca sola cada 15 s. El admin
  // no recibe los eventos de los pedidos, así que un urgente que otro tomó o
  // que se asignó desde otro lado seguía apareciendo como urgente.
  useFocusEffect(
    React.useCallback(() => {
      revalidar()
      const t = setInterval(() => {
        invalidarCache('admin:orders:')
        refrescar()
      }, REFRESCO_MS)
      return () => clearInterval(t)
    }, [revalidar, refrescar]),
  )

  /**
   * Plan 93: abrir "Asignar". Primero se piden los candidatos —solo los que la
   * asignación aceptaría—; sin nadie disponible no tiene sentido abrir la hoja.
   */
  const abrirAsignar = async (order: AdminOrder) => {
    setError(null)
    setBuscando(order.id)
    try {
      const lista = await adminService.orderCandidates(order.id)
      if (lista.length === 0) {
        notify.warning('Nadie disponible', 'No hay repartidores en línea y libres. Coordina con uno y pídele que se conecte.')
        return
      }
      setCandidatos(lista)
      setAccion({ tipo: 'assign', order })
    } catch (err) {
      // 2026-11-12: lo tomó alguien (o se canceló) desde la última vez que se
      // cargó la lista. Se dice eso, con quién lo tiene, y se refresca.
      if ((err as { code?: string })?.code === 'order_gone') {
        notify.info('Ya no espera repartidor', errorMessage(err, 'Este mandado ya no está esperando repartidor.'))
        cargar()
        return
      }
      notify.error('No pudimos cargar a los repartidores', errorMessage(err, 'Intenta de nuevo'))
    } finally {
      setBuscando(null)
    }
  }

  const confirmar = async (reason: string, eleccion?: string) => {
    if (!accion) return
    setEnviando(true)
    setError(null)
    try {
      if (accion.tipo === 'assign') {
        if (!eleccion) return
        await adminService.assignOrder(accion.order.id, eleccion, reason)
        const quien = candidatos.find((c) => c.driverId === eleccion)?.name ?? 'El repartidor'
        notify.success('Mandado asignado', `${quien} ya lo tiene. Avisamos al cliente.`)
      } else if (accion.tipo === 'cancel') {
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
    const esperando = item.status === 'PENDING_ASSIGNMENT'
    // Plan 93: traspaso que nadie tomó. Se resalta más que uno solo viejo.
    const urgente = esperando && !!item.urgent_at
    const minutosUrgente = urgente
      ? Math.max(0, Math.round((Date.now() - Date.parse(item.urgent_at!)) / 60_000))
      : 0

    return (
      <View style={[styles.tarjeta, viejo && styles.tarjetaVieja, urgente && styles.tarjetaUrgente]}>
        {urgente && (
          <View style={styles.franjaUrgente}>
            <Ionicons name="flash" size={13} color={Colors.errorText} />
            <Text style={styles.franjaUrgenteTexto}>
              URGENTE · sin repartidor hace {minutosUrgente < 60 ? `${minutosUrgente} min` : `${Math.round(minutosUrgente / 60)} h`}
            </Text>
          </View>
        )}
        <View style={styles.cabecera}>
          <Text style={styles.estado}>{ORDER_STATUS_LABELS[item.status as OrderStatus] ?? item.status}</Text>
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
          <Chip texto={`${formatCurrency(Number(item.delivery_fee))}`} />
          {item.ofertas > 0 && <Chip texto={`${item.ofertas} ${item.ofertas === 1 ? 'oferta' : 'ofertas'}`} />}
          {item.released_count > 0 && (
            <Chip aviso texto={`${item.released_count} ${item.released_count === 1 ? 'reasignación' : 'reasignaciones'}`} />
          )}
          {item.es_relevo && <Chip aviso texto="relevo" />}
          {item.custody_state === 'PENDING_HANDOFF' && <Chip aviso texto="encargo en la calle" />}
        </View>

        <View style={styles.acciones}>
          {/* Plan 93: asignar a mano, tras coordinar con el repartidor. */}
          {esperando && (
            <TouchableOpacity accessibilityRole="button"
              accessibilityLabel="Asignar este mandado a un repartidor"
              style={[styles.accion, urgente && styles.accionPrincipal]}
              disabled={buscando === item.id}
              onPress={() => abrirAsignar(item)}
            >
              <Ionicons name="person-add-outline" size={16} color={urgente ? Colors.white : Colors.textPrimary} />
              <Text style={[styles.accionTexto, urgente && styles.accionTextoPrincipal]}>
                {buscando === item.id ? 'Buscando…' : 'Asignar'}
              </Text>
            </TouchableOpacity>
          )}
          {tieneRepartidor && (
            <TouchableOpacity accessibilityRole="button"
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
          <TouchableOpacity accessibilityRole="button"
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

      <FilterChips
        opciones={FILTROS}
        valor={filtro}
        onChange={setFiltro}
        accessibilityLabel="Filtrar mandados por estado"
      />

      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        renderItem={renderOrder}
        contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          cargando ? (
            <RowListSkeleton label="Cargando mandados" />
          ) : (
            fallo ? (
              <EmptyState
                icon="cloud-offline-outline"
                title="No pudimos cargar los mandados"
                subtitle="Revisa tu conexión e intenta de nuevo"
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
          )
        }
      />

      <ReasonSheet
        visible={accion !== null}
        title={
          accion?.tipo === 'cancel'
            ? '¿Cancelar este mandado?'
            : accion?.tipo === 'assign'
              ? '¿A quién se lo asignas?'
              : '¿Quitárselo al repartidor?'
        }
        description={
          accion?.tipo === 'cancel'
            ? 'Se cancela y se borra. Avisamos al cliente y al repartidor, y queda registrado con tu nombre.'
            : accion?.tipo === 'assign'
              ? `Asígnalo solo después de hablar con el repartidor. Se le asigna por ${formatCurrency(Number(accion.order.delivery_fee))}, la tarifa publicada, y le llega al instante.`
              : 'El mandado vuelve a la bolsa para que lo tome otro. El cliente lo conserva.'
        }
        // Plan 93: los candidatos llegan del más cercano al más lejano.
        choices={
          accion?.tipo === 'assign'
            ? candidatos.map((c) => ({
                value: c.driverId,
                label: c.name,
                hint: `a ${formatDistance(c.distanceMeters)} del recojo${c.vehiclePlate ? ` · ${c.vehiclePlate}` : ''}`,
              }))
            : undefined
        }
        choiceLabel={accion?.tipo === 'assign' ? 'En línea y libres, del más cercano' : undefined}
        confirmLabel={accion?.tipo === 'cancel' ? 'Cancelar mandado' : accion?.tipo === 'assign' ? 'Asignar' : 'Reasignar'}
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
  // Sin `paddingHorizontal`: el `AppHeader` ya trae el suyo y debe llegar a los
  // bordes como en el resto de las vistas. Con el padding acá quedaba hundido,
  // con las esquinas redondeadas flotando, y los filtros no podían desplazarse
  // de lado a lado. El margen vive ahora en el contenido de la lista.
  container: { flex: 1, backgroundColor: Colors.background },
  lista: { paddingHorizontal: 20, gap: 12 },
  tarjeta: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 8,
    ...clayShadow,
  },
  // Un mandado que lleva demasiado vivo se marca: es el que hay que mirar.
  tarjetaVieja: { borderWidth: 1, borderColor: Colors.warningBorder },
  // Plan 93: urgente pesa más que viejo.
  tarjetaUrgente: { borderWidth: 1.5, borderColor: Colors.errorBorder },
  franjaUrgente: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: Colors.errorBg,
  },
  franjaUrgenteTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontWeight: '800',
    color: Colors.errorText,
  },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  estado: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700', color: Colors.textSecondary },
  tiempo: { ...typography.small, color: Colors.textSecondary },
  tiempoViejo: { color: Colors.warningText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  descripcion: { ...typography.body, color: Colors.textPrimary },
  metaFila: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  meta: { ...typography.small, color: Colors.textSecondary, marginRight: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: Colors.background,
  },
  chipAviso: { backgroundColor: tint(Colors.warning, 0.14) },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', lineHeight: 16, color: Colors.textSecondary },
  chipTextoAviso: { color: Colors.warningText },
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
  accionPrincipal: { backgroundColor: Colors.primary },
  accionTextoPrincipal: { color: Colors.white, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  accionTexto: { ...typography.small, color: Colors.textPrimary },
  accionTextoRojo: { color: Colors.errorText },
})
