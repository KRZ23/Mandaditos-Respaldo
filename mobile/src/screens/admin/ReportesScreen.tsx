import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { adminService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet, type SheetChoice } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import {
  CHAT_REPORT_LABELS,
  CLAIM_FAULT_LABELS,
  CLAIM_KIND_LABELS,
  CLAIM_STATUS_LABELS,
  type ChatReport,
  type Claim,
  type ClaimFault,
} from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { formatCurrency } from '../../utils'

/**
 * La bandeja de reportes del admin: lo que se reporta desde el chat (ciclo 79)
 * y lo que entra por el Libro de Reclamaciones Virtual (ciclo 44).
 *
 * Google Play pide poder reportar a otro usuario desde la app; el chat va
 * cifrado, así que lo único en claro es lo que quien reportó decidió adjuntar.
 *
 * El libro es otra cosa: es un derecho del consumidor (D.S. 011-2011-PCM,
 * Ley 32495), entra sin cuenta desde la landing y alguien tiene que poder
 * leerlo y responderlo. Existía solo como API — hasta ahora la pantalla era
 * únicamente la del chat.
 *
 * Cerrar un reporte no sanciona a nadie. Suspender sigue en Personas, a
 * propósito: son dos decisiones y no conviene que una arrastre a la otra.
 */

const ROLES: Record<string, string> = {
  CLIENT: 'cliente',
  DRIVER: 'repartidor',
  MERCHANT: 'comercio',
  PLATFORM_ADMIN: 'admin',
}

/** El servidor exige `fault` en toda respuesta (`resolveClaimSchema`). */
const CULPA_CHOICES: SheetChoice[] = [
  { value: 'NINGUNO', label: CLAIM_FAULT_LABELS.NINGUNO, hint: 'No se pudo señalar a nadie' },
  { value: 'MERCHANT', label: CLAIM_FAULT_LABELS.MERCHANT },
  { value: 'DRIVER', label: CLAIM_FAULT_LABELS.DRIVER },
  { value: 'PLATFORM', label: CLAIM_FAULT_LABELS.PLATFORM },
]

type Fuente = 'CHAT' | 'RECLAMOS'
type Cierre = { reporte: ChatReport; outcome: 'RESOLVED' | 'DISMISSED' }

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })

export const ReportesScreen = () => {
  const bottomSpace = useBottomSpace()
  const [fuente, setFuente] = React.useState<Fuente>('CHAT')
  const [reportes, setReportes] = React.useState<ChatReport[]>([])
  const [reclamos, setReclamos] = React.useState<Claim[]>([])
  const [soloAbiertos, setSoloAbiertos] = React.useState(true)
  // En `true` desde el arranque: la lectura sale al enfocar, y en el primer
  // render la lista vacía decía "Sin reportes" antes de haber preguntado.
  const [cargando, setCargando] = React.useState(true)
  const [cerrando, setCerrando] = React.useState<Cierre | null>(null)
  const [porResponder, setPorResponder] = React.useState<Claim | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    // Las dos bandejas son independientes: si una falla (y la otra no), la
    // buena no se pierde. Se avisa solo la que falló.
    const [chat, libro] = await Promise.allSettled([adminService.chatReports(), adminService.claims()])
    if (chat.status === 'fulfilled') setReportes(chat.value)
    else notifyError(chat.reason, 'No se pudo cargar la bandeja')
    if (libro.status === 'fulfilled') setReclamos(libro.value)
    else notifyError(libro.reason, 'No se pudo cargar el libro de reclamaciones')
    setCargando(false)
  }, [])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const cerrar = async (nota: string) => {
    if (!cerrando) return
    setEnviando(true)
    setError(null)
    try {
      await adminService.resolveChatReport(cerrando.reporte.id, cerrando.outcome, nota)
      notify.success(cerrando.outcome === 'RESOLVED' ? 'Reporte resuelto' : 'Reporte descartado')
      setCerrando(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo cerrar el reporte'))
    } finally {
      setEnviando(false)
    }
  }

  const responder = async (texto: string, fault?: string) => {
    if (!porResponder) return
    // La hoja ya no deja confirmar sin elegir culpa (choices es obligatorio);
    // esto es por si algún día se le quita.
    if (!fault) {
      setError('Elige quién tuvo la culpa')
      return
    }
    setEnviando(true)
    setError(null)
    try {
      await adminService.resolveClaim(porResponder.code, fault as ClaimFault, texto)
      notify.success(`Respuesta asentada en ${porResponder.code}`)
      setPorResponder(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo registrar la respuesta'))
    } finally {
      setEnviando(false)
    }
  }

  const renderReporte = ({ item }: { item: ChatReport }) => (
    <View style={styles.tarjeta}>
      <View style={styles.cabecera}>
        <Text style={styles.motivo}>{CHAT_REPORT_LABELS[item.reason]}</Text>
        <Text style={styles.fecha}>{item.createdAt.slice(0, 16).replace('T', ' ')}</Text>
      </View>

      <Text style={styles.personas}>
        <Text style={styles.nombre}>{item.reporter.name}</Text> ({ROLES[item.reporter.role] ?? item.reporter.role})
        {' reportó a '}
        <Text style={styles.nombre}>{item.reported.name}</Text> ({ROLES[item.reported.role] ?? item.reported.role})
      </Text>

      <View style={styles.metaFila}>
        <Text style={[styles.meta, item.reported.totalReports > 1 && styles.metaAlerta]}>
          {item.reported.totalReports} {item.reported.totalReports === 1 ? 'reporte' : 'reportes'} en total
        </Text>
        {item.reported.accountStatus !== 'ACTIVE' && (
          <Text style={[styles.meta, styles.metaAlerta]}>cuenta {item.reported.accountStatus.toLowerCase()}</Text>
        )}
      </View>

      {item.details ? <Text style={styles.detalle}>{item.details}</Text> : null}

      {item.messageExcerpt ? (
        <View style={styles.extracto}>
          <Text style={styles.extractoTitulo}>Mensajes adjuntos</Text>
          <Text style={styles.extractoTexto}>{item.messageExcerpt}</Text>
        </View>
      ) : (
        <Text style={styles.sinExtracto}>Sin mensajes adjuntos: el chat está cifrado.</Text>
      )}

      <View style={styles.acciones}>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.accion, styles.accionGris]}
          onPress={() => {
            setError(null)
            setCerrando({ reporte: item, outcome: 'DISMISSED' })
          }}
        >
          <Ionicons name="close" size={16} color={Colors.textSecondary} />
          <Text style={[styles.accionTexto, { color: Colors.textSecondary }]}>Descartar</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.accion, styles.accionVerde]}
          onPress={() => {
            setError(null)
            setCerrando({ reporte: item, outcome: 'RESOLVED' })
          }}
        >
          <Ionicons name="checkmark" size={16} color={Colors.success} />
          <Text style={[styles.accionTexto, { color: Colors.successText }]}>Resolver</Text>
        </TouchableOpacity>
      </View>
    </View>
  )

  const renderReclamo = ({ item }: { item: Claim }) => {
    const vencido = item.status === 'ABIERTO' && new Date(item.dueAt).getTime() < Date.now()
    const culpa = item.fault ? CLAIM_FAULT_LABELS[item.fault] : null
    return (
      <View style={styles.tarjeta}>
        <View style={styles.cabecera}>
          <Text style={styles.motivo}>
            {CLAIM_KIND_LABELS[item.kind]} · {item.code}
          </Text>
          <Text
            style={[
              styles.estado,
              item.status === 'ABIERTO' && styles.estadoAbierto,
              item.status === 'CERRADO' && styles.estadoCerrado,
            ]}
          >
            {CLAIM_STATUS_LABELS[item.status]}
          </Text>
        </View>

        <Text style={styles.personas}>
          <Text style={styles.nombre}>{item.claimantName}</Text> · {item.claimantDoc}
        </Text>
        <Text style={styles.meta}>
          {item.claimantEmail}
          {item.claimantPhone ? ` · ${item.claimantPhone}` : ''}
        </Text>

        {item.claimantIsMinor && item.guardianName ? (
          <Text style={styles.meta}>
            Reclama un menor — apoderado: {item.guardianName} ({item.guardianDoc})
          </Text>
        ) : null}

        <Text style={styles.meta}>
          {item.serviceDetail}
          {item.amount !== null ? ` · ${formatCurrency(item.amount)}` : ''}
        </Text>

        <Text style={styles.detalle}>{item.detail}</Text>

        <View style={styles.extracto}>
          <Text style={styles.extractoTitulo}>Lo que pide</Text>
          <Text style={styles.extractoTexto}>{item.request}</Text>
        </View>

        <View style={styles.metaFila}>
          <Text style={styles.meta}>Registrado {fechaHora(item.createdAt)}</Text>
          <Text style={[styles.meta, vencido && styles.metaAlerta]}>
            {vencido ? 'Plazo vencido' : `Responde antes del ${fecha(item.dueAt)}`}
          </Text>
          {item.orderId ? <Text style={styles.meta}>pedido #{item.orderId.slice(0, 8)}</Text> : null}
        </View>

        {item.resolution ? (
          <View style={styles.extracto}>
            <Text style={styles.extractoTitulo}>Respuesta{culpa ? ` — culpa de ${culpa.toLowerCase()}` : ''}</Text>
            <Text style={styles.extractoTexto}>{item.resolution}</Text>
            {item.resolvedAt ? <Text style={styles.meta}>Respondido {fechaHora(item.resolvedAt)}</Text> : null}
          </View>
        ) : null}

        {item.status === 'ABIERTO' && (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.accionPrimaria}
            onPress={() => {
              setError(null)
              setPorResponder(item)
            }}
          >
            <Ionicons name="create-outline" size={16} color={Colors.primary} />
            <Text style={styles.accionPrimariaTexto}>Responder</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  const reclamosVisibles = React.useMemo(
    () => (soloAbiertos ? reclamos.filter((c) => c.status === 'ABIERTO') : reclamos),
    [reclamos, soloAbiertos],
  )

  const vacioChat = cargando ? (
    <RowListSkeleton label="Cargando reportes" />
  ) : (
    <EmptyState icon="shield-checkmark-outline" title="Sin reportes" subtitle="No hay reportes por revisar" />
  )

  const vacioReclamos = cargando ? (
    <RowListSkeleton label="Cargando reclamos" />
  ) : soloAbiertos && reclamos.length > 0 ? (
    <EmptyState
      icon="book-outline"
      title="Ninguno abierto"
      subtitle="Todos los reclamos del libro ya fueron respondidos — mira en “Todos”"
    />
  ) : (
    <EmptyState
      icon="book-outline"
      title="Sin reclamos"
      subtitle="Todavía no se registró ninguno en el Libro de Reclamaciones"
    />
  )

  return (
    <View style={styles.container}>
      <AppHeader title="Reportes" />
      <Text style={styles.subtitulo}>
        {fuente === 'CHAT'
          ? 'Reportes hechos desde el chat. Para sancionar a alguien, suspéndelo en Personas.'
          : 'Libro de Reclamaciones: lo que entra desde la landing. Se responde acá dentro del plazo de 15 días hábiles.'}
      </Text>

      <View style={styles.filtros}>
        {(
          [
            ['CHAT', 'Del chat'],
            ['RECLAMOS', 'Libro de reclamaciones'],
          ] as const
        ).map(([valor, etiqueta]) => (
          <TouchableOpacity
            accessibilityRole="button"
            key={valor}
            style={[styles.filtro, fuente === valor && styles.filtroActivo]}
            onPress={() => setFuente(valor)}
          >
            <Text style={[styles.filtroTexto, fuente === valor && styles.filtroTextoActivo]}>{etiqueta}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {fuente === 'RECLAMOS' && (
        <View style={styles.filtros}>
          {[true, false].map((v) => (
            <TouchableOpacity
              accessibilityRole="button"
              key={String(v)}
              style={[styles.filtro, soloAbiertos === v && styles.filtroActivo]}
              onPress={() => setSoloAbiertos(v)}
            >
              <Text style={[styles.filtroTexto, soloAbiertos === v && styles.filtroTextoActivo]}>
                {v ? 'Abiertos' : 'Todos'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {fuente === 'CHAT' ? (
        <FlatList
          data={reportes}
          keyExtractor={(r) => r.id}
          renderItem={renderReporte}
          contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
          refreshControl={
            <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
          }
          ListEmptyComponent={vacioChat}
        />
      ) : (
        <FlatList
          data={reclamosVisibles}
          keyExtractor={(c) => c.id}
          renderItem={renderReclamo}
          contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
          refreshControl={
            <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
          }
          ListEmptyComponent={vacioReclamos}
        />
      )}

      <ReasonSheet
        visible={cerrando !== null}
        title={cerrando?.outcome === 'RESOLVED' ? 'Resolver el reporte' : 'Descartar el reporte'}
        description={
          cerrando?.outcome === 'RESOLVED'
            ? 'Anota qué se hizo: hablar con la persona, suspenderla, devolver un pago. Queda registrado con tu nombre.'
            : 'Anota por qué no procede. Queda registrado con tu nombre.'
        }
        confirmLabel={cerrando?.outcome === 'RESOLVED' ? 'Resolver' : 'Descartar'}
        busy={enviando}
        error={error}
        onClose={() => setCerrando(null)}
        onConfirm={cerrar}
      />

      <ReasonSheet
        visible={porResponder !== null}
        title={porResponder ? `Responder el ${CLAIM_KIND_LABELS[porResponder.kind].toLowerCase()} ${porResponder.code}` : ''}
        description="Queda asentada en el libro con tu nombre. Avísale al reclamante por el correo o el teléfono que dejó: el plazo legal son 15 días hábiles desde el registro."
        confirmLabel="Registrar respuesta"
        choices={CULPA_CHOICES}
        choiceLabel="¿Quién tuvo la culpa?"
        busy={enviando}
        error={error}
        onClose={() => setPorResponder(null)}
        onConfirm={responder}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  subtitulo: {
    paddingHorizontal: 20,
    ...typography.small,
    color: Colors.textSecondary,
    marginBottom: 12,
    marginTop: 4,
  },
  filtros: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginBottom: 12 },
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
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  motivo: { ...typography.bodyBold, color: Colors.errorText },
  fecha: { ...typography.small, color: Colors.textSecondary },
  estado: { ...typography.small, color: Colors.successText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  estadoAbierto: { color: Colors.warningText },
  estadoCerrado: { color: Colors.textDisabled },
  personas: { ...typography.body, color: Colors.textPrimary },
  nombre: { fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  metaFila: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  meta: { ...typography.small, color: Colors.textSecondary },
  metaAlerta: { color: Colors.warningText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  detalle: { ...typography.body, color: Colors.textPrimary, fontStyle: 'italic' },
  extracto: { backgroundColor: Colors.background, borderRadius: radius.md, padding: 12, gap: 4 },
  extractoTitulo: { ...typography.small, color: Colors.textSecondary, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  extractoTexto: { ...typography.small, color: Colors.textPrimary },
  sinExtracto: { ...typography.small, color: Colors.textDisabled },
  acciones: { flexDirection: 'row', gap: 8 },
  accion: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  accionGris: { backgroundColor: Colors.background },
  accionVerde: { backgroundColor: Colors.successBg },
  accionTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  accionPrimaria: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    marginTop: 4,
  },
  accionPrimariaTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700', color: Colors.primaryText },
})
