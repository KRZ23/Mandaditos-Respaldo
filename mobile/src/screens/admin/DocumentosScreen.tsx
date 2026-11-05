import React from 'react'
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl, Image, Modal } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import { API_BASE_URL } from '../../config/api'
import { adminService, apiService } from '../../services'
import { useAuthStore } from '../../store/authStore'
import { notify } from '../../store/feedbackStore'
import { notifyError, errorMessage } from '../../utils/errorMessage'
import { EmptyState } from '../../components/EmptyState'
import { RowListSkeleton } from '../../components/skeleton'
import { ReasonSheet } from '../../components/admin/ReasonSheet'
import { AppHeader } from '../../components/AppHeader'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { DOCUMENT_LABELS, type PendingDocument } from '../../types/admin'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * La bandeja de revisión (ciclo 39).
 *
 * El DS 006-2025-MTC pide licencia y SOAT vigentes antes de dejar repartir.
 * Acá se miran y se aprueban; al aprobar el último, la cuenta se activa sola.
 *
 * La imagen se pide con la cabecera de sesión, no por URL pública: son
 * documentos de identidad, y la ruta que los sirve comprueba que quien mira sea
 * el dueño o un admin.
 */
export const DocumentosScreen = () => {
  const bottomSpace = useBottomSpace()
  const insets = useSafeAreaInsets()
  const token = useAuthStore((s) => s.token)
  const [docs, setDocs] = React.useState<PendingDocument[]>([])
  // En `true` desde el arranque: la lectura sale al enfocar, y en el primer
  // render la lista vacía decía "Bandeja vacía" antes de haber preguntado.
  const [cargando, setCargando] = React.useState(true)
  const [rechazando, setRechazando] = React.useState<PendingDocument | null>(null)
  const [enviando, setEnviando] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [viendo, setViendo] = React.useState<PendingDocument | null>(null)

  // Ciclo 80: el `<Image>` del visor manda el token del store en la cabecera, y
  // con un acceso de 15 minutos puede estar vencido. Se renueva antes de abrir;
  // el store recibe el nuevo y el visor se pinta ya con él.
  const abrirVisor = React.useCallback(async (doc: PendingDocument) => {
    await apiService.getValidToken().catch(() => null)
    setViendo(doc)
  }, [])

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      setDocs(await adminService.pendingDocuments())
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

  const aprobar = async (doc: PendingDocument) => {
    try {
      const r = await adminService.approveDocument(doc.id)
      notify.success(
        'Documento aprobado',
        r.cuentaActivada
          ? `${doc.repartidor} ya puede trabajar: tiene todo en regla.`
          : 'Le faltan otros documentos para poder activarse.',
      )
      cargar()
    } catch (err) {
      notifyError(err, 'No se pudo aprobar')
    }
  }

  const rechazar = async (reason: string) => {
    if (!rechazando) return
    setEnviando(true)
    setError(null)
    try {
      await adminService.rejectDocument(rechazando.id, reason)
      notify.success('Documento rechazado', 'Le dijimos qué tiene que corregir.')
      setRechazando(null)
      cargar()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo rechazar'))
    } finally {
      setEnviando(false)
    }
  }

  const renderDoc = ({ item }: { item: PendingDocument }) => (
    <View style={styles.tarjeta}>
      <View style={styles.cabecera}>
        <Text style={styles.tipo}>{DOCUMENT_LABELS[item.kind]}</Text>
        {item.expires_at && (
          <Text style={styles.vence}>vence {item.expires_at.slice(0, 10)}</Text>
        )}
      </View>

      <Text style={styles.repartidor}>{item.repartidor}</Text>
      <View style={styles.metaFila}>
        {item.phone && <Text style={styles.meta}>{item.phone}</Text>}
        {item.vehicle_plate && <Text style={styles.meta}>{item.vehicle_plate}</Text>}
      </View>

      <TouchableOpacity accessibilityRole="button" style={styles.verArchivo} onPress={() => abrirVisor(item)}>
        <Ionicons name="eye-outline" size={16} color={Colors.textPrimary} />
        <Text style={styles.verArchivoTexto}>Ver el documento</Text>
      </TouchableOpacity>

      <View style={styles.acciones}>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.accion, styles.accionRoja]}
          onPress={() => {
            setError(null)
            setRechazando(item)
          }}
        >
          <Ionicons name="close" size={16} color={Colors.error} />
          <Text style={[styles.accionTexto, { color: Colors.errorText }]}>Rechazar</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={[styles.accion, styles.accionVerde]} onPress={() => aprobar(item)}>
          <Ionicons name="checkmark" size={16} color={Colors.success} />
          <Text style={[styles.accionTexto, { color: Colors.successText }]}>Aprobar</Text>
        </TouchableOpacity>
      </View>
    </View>
  )

  return (
    <View style={styles.container}>
      <AppHeader title="Documentos" />
      <Text style={styles.subtitulo}>
        Licencia y SOAT vigentes son obligatorios para repartir. Aprobar el último activa la cuenta.
      </Text>

      <FlatList
        data={docs}
        keyExtractor={(d) => d.id}
        renderItem={renderDoc}
        contentContainerStyle={[styles.lista, { paddingBottom: bottomSpace.scroll }]}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={cargar} tintColor={Colors.primary} />
        }
        ListEmptyComponent={
          cargando ? (
            <RowListSkeleton label="Cargando documentos" avatar lines={2} />
          ) : (
            <EmptyState
              icon="checkmark-done-outline"
              title="Bandeja vacía"
              subtitle="No hay documentos esperando revisión"
            />
          )
        }
      />

      <ReasonSheet
        visible={rechazando !== null}
        title="¿Qué está mal?"
        description="Este texto SÍ se le muestra al repartidor: es lo que le dice qué corregir. Su cuenta pasa a revisión hasta que lo suba de nuevo."
        confirmLabel="Rechazar"
        destructive
        busy={enviando}
        error={error}
        onClose={() => setRechazando(null)}
        onConfirm={rechazar}
      />

      <Modal visible={viendo !== null} animationType="fade" onRequestClose={() => setViendo(null)}>
        <View style={[styles.visor, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity accessibilityLabel="Cerrar documento" accessibilityRole="button" style={styles.cerrarVisor} onPress={() => setViendo(null)}>
            <Ionicons name="close" size={24} color={Colors.white} />
          </TouchableOpacity>
          {viendo && (
            <Image
              // La cabecera va acá porque la ruta exige sesión: sin ella el
              // servidor responde 401 y se vería un hueco.
              source={{
                uri: `${API_BASE_URL}/documents/${viendo.id}/file`,
                headers: { Authorization: `Bearer ${token ?? ''}` },
              }}
              style={styles.imagen}
              resizeMode="contain"
            />
          )}
          <Text style={styles.visorNota}>
            Si es un PDF no se verá acá. Ábrelo desde un navegador con tu sesión.
          </Text>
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
  subtitulo: {
    paddingHorizontal: 20, ...typography.small, color: Colors.textSecondary, marginBottom: 12, marginTop: 4 },
  lista: { paddingHorizontal: 20, gap: 12 },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tipo: { ...typography.bodyBold, color: Colors.textPrimary },
  vence: { ...typography.small, color: Colors.textSecondary },
  repartidor: { ...typography.body, color: Colors.textPrimary },
  metaFila: { flexDirection: 'row', gap: 12 },
  meta: { ...typography.small, color: Colors.textSecondary },
  verArchivo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  verArchivoTexto: { ...typography.small, color: Colors.textPrimary },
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
  accionRoja: { backgroundColor: Colors.errorBg },
  accionVerde: { backgroundColor: Colors.successBg },
  accionTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  visor: { flex: 1, backgroundColor: Colors.black, alignItems: 'center' },
  cerrarVisor: { alignSelf: 'flex-end', marginRight: 16, marginBottom: 8, padding: 8 },
  imagen: { flex: 1, width: '100%' },
  visorNota: { ...typography.small, color: Colors.onPrimaryMuted, padding: 16, textAlign: 'center' },
})
