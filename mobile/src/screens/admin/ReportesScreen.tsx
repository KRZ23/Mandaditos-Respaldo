import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native'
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
import { CHAT_REPORT_LABELS, type ChatReport } from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * La bandeja de reportes del chat (ciclo 79).
 *
 * Google Play pide poder reportar a otro usuario desde la app; esto es el otro
 * lado: alguien tiene que leerlos. El chat va cifrado, así que lo único en
 * claro es lo que quien reportó decidió adjuntar.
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

type Cierre = { reporte: ChatReport; outcome: 'RESOLVED' | 'DISMISSED' }

export const ReportesScreen = () => {
  const bottomSpace = useBottomSpace()
  const [reportes, setReportes] = React.useState<ChatReport[]>([])
  const [cargando, setCargando] = React.useState(false)
  const [cerrando, setCerrando] = React.useState<Cierre | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      setReportes(await adminService.chatReports())
    } catch (err) {
      notifyError(err, 'No se pudo cargar la bandeja')
    } finally {
      setCargando(false)
    }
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

  return (
    <View style={styles.container}>
      <AppHeader title="Reportes" />
      <Text style={styles.subtitulo}>
        Reportes hechos desde el chat. Para sancionar a alguien, suspéndelo en Personas.
      </Text>

      <FlatList
        data={reportes}
        keyExtractor={(r) => r.id}
        renderItem={renderReporte}
        contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          <EmptyState icon="shield-checkmark-outline" title="Sin reportes" subtitle="No hay reportes por revisar" />
        }
      />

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
  lista: { paddingHorizontal: 20, gap: 12 },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  motivo: { ...typography.bodyBold, color: Colors.errorText },
  fecha: { ...typography.small, color: Colors.textSecondary },
  personas: { ...typography.body, color: Colors.textPrimary },
  nombre: { fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  metaFila: { flexDirection: 'row', gap: 12 },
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
  accionVerde: { backgroundColor: 'rgba(52, 199, 89, 0.10)' },
  accionTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
})
