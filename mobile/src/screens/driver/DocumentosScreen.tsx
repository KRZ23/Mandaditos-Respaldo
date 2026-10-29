import React from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { elegirImagen } from '../../store/elegirImagenStore'
import { useFocusEffect } from '@react-navigation/native'
import { orderService } from '../../services'
import { useAuthStore } from '../../store/authStore'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { AppHeader } from '../../components/AppHeader'
import { Colors, legible } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { useBottomSpace } from '../../hooks/useBottomSpace'

/**
 * Mis documentos (ciclo 39).
 *
 * Sin esta pantalla, activar `DRIVER_REQUIRES_REVIEW` dejaría a los repartidores
 * nuevos atrapados: entran a la app, no pueden ponerse en línea, y no tienen
 * dónde subir lo que les piden.
 *
 * El DS 006-2025-MTC exige licencia y SOAT vigentes para repartir (`plan/33`).
 */

const TIPOS: { kind: string; label: string; icono: keyof typeof Ionicons.glyphMap; vence: boolean }[] = [
  { kind: 'DNI', label: 'DNI', icono: 'card-outline', vence: false },
  { kind: 'LICENCIA', label: 'Licencia de conducir', icono: 'document-text-outline', vence: true },
  { kind: 'SOAT', label: 'SOAT', icono: 'shield-checkmark-outline', vence: true },
  { kind: 'TARJETA_PROPIEDAD', label: 'Tarjeta de propiedad', icono: 'bicycle-outline', vence: false },
  // Ciclo 77: constancia de inscripción en el registro de repartidores del D.S. 006-2025-MTC.
  { kind: 'REGISTRO_MTC', label: 'Registro de repartidores (MTC)', icono: 'ribbon-outline', vence: false },
]

type Doc = {
  id: string
  kind: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  expires_at: string | null
  reject_reason: string | null
  vencido: boolean
}

const ESTADO_TEXTO: Record<Doc['status'], string> = {
  PENDING: 'En revisión',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
}

const ESTADO_COLOR: Record<Doc['status'], string> = {
  PENDING: Colors.warning,
  APPROVED: Colors.success,
  REJECTED: Colors.error,
}

export const DriverDocumentosScreen = () => {
  const bottomSpace = useBottomSpace()
  const token = useAuthStore((s) => s.token)
  const [docs, setDocs] = React.useState<Doc[]>([])
  const [estado, setEstado] = React.useState<string>('ACTIVE')
  const [cargando, setCargando] = React.useState(false)
  const [subiendo, setSubiendo] = React.useState<string | null>(null)
  // La fecha se pide aparte porque el picker de imágenes no puede recogerla, y
  // sin ella el servidor rechaza la licencia y el SOAT.
  const [pidiendoFecha, setPidiendoFecha] = React.useState<{ kind: string; uri: string } | null>(null)
  const [fecha, setFecha] = React.useState('')
  const [fechaError, setFechaError] = React.useState<string | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    try {
      const r = await orderService.myDocuments()
      setDocs(r.documents as Doc[])
      setEstado(r.accountStatus)
    } catch (err) {
      notifyError(err, 'No se pudieron cargar tus documentos')
    } finally {
      setCargando(false)
    }
  }, [])

  useFocusEffect(
    React.useCallback(() => {
      cargar()
    }, [cargar]),
  )

  const elegirArchivo = async (kind: string, vence: boolean) => {
    // Hoja propia (ciclo 81): foto en el momento o una que ya tenga guardada.
    const uri = await elegirImagen({
      titulo: 'Subir documento',
      descripcion: 'Que se lea completo y sin reflejos.',
      camara: true,
      galeria: true,
    })
    if (!uri) return

    if (vence) {
      setFecha('')
      setFechaError(null)
      setPidiendoFecha({ kind, uri })
      return
    }
    await subir(kind, uri)
  }

  const subir = async (kind: string, uri: string, expiresAt?: string) => {
    setSubiendo(kind)
    try {
      await orderService.uploadDocument(kind, uri, token ?? '', expiresAt)
      notify.success('Documento enviado', 'Lo revisaremos y te avisamos.')
      setPidiendoFecha(null)
      cargar()
    } catch (err) {
      notifyError(err, 'No se pudo subir el documento')
    } finally {
      setSubiendo(null)
    }
  }

  const confirmarFecha = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      setFechaError('Escríbela como 2027-12-31')
      return
    }
    if (fecha <= new Date().toISOString().slice(0, 10)) {
      setFechaError('Esa fecha ya pasó')
      return
    }
    if (pidiendoFecha) subir(pidiendoFecha.kind, pidiendoFecha.uri, fecha)
  }

  const porTipo = (kind: string) => docs.find((d) => d.kind === kind)

  return (
    <View style={styles.pantalla}>
      {/* Se llega con un push desde Perfil y se monta en el stack raíz, fuera
          del drawer: corresponde volver, no abrir menú. */}
      <AppHeader title="Mis documentos" leading="back" />
      <ScrollView style={styles.container} contentContainerStyle={[styles.contenido, { paddingBottom: bottomSpace.scroll }]}>

      {estado === 'PENDING_REVIEW' && (
        <View style={styles.aviso}>
          <Ionicons name="alert-circle" size={20} color={Colors.warning} />
          <Text style={styles.avisoTexto}>
            No puedes tomar mandados hasta que todos tus documentos estén aprobados y vigentes.
          </Text>
        </View>
      )}

      <Text style={styles.explicacion}>
        La ley exige licencia y SOAT vigentes, y la inscripción en el registro de repartidores del
        MTC, para repartir. Los revisamos a mano; te avisamos en cuanto estén listos.
      </Text>

      {cargando && docs.length === 0 && <ActivityIndicator color={Colors.primary} />}

      {TIPOS.map((t) => {
        const doc = porTipo(t.kind)
        const estaSubiendo = subiendo === t.kind

        return (
          <View key={t.kind} style={styles.tarjeta}>
            <View style={styles.cabecera}>
              <Ionicons name={t.icono} size={20} color={Colors.textSecondary} />
              <Text style={styles.tipoNombre}>{t.label}</Text>
              {doc && (
                <Text style={[styles.estado, { color: legible(ESTADO_COLOR[doc.status]) }]}>
                  {doc.vencido ? 'Vencido' : ESTADO_TEXTO[doc.status]}
                </Text>
              )}
            </View>

            {doc?.expires_at && (
              <Text style={[styles.vence, doc.vencido && styles.venceMal]}>
                Vence el {doc.expires_at.slice(0, 10)}
              </Text>
            )}

            {doc?.reject_reason && <Text style={styles.rechazo}>{doc.reject_reason}</Text>}

            <TouchableOpacity accessibilityRole="button"
              style={[styles.boton, doc?.status === 'APPROVED' && !doc.vencido && styles.botonSecundario]}
              onPress={() => elegirArchivo(t.kind, t.vence)}
              disabled={estaSubiendo}
            >
              {estaSubiendo ? (
                <ActivityIndicator size="small" color={Colors.textPrimary} />
              ) : (
                <>
                  <Ionicons name="cloud-upload-outline" size={16} color={Colors.textPrimary} />
                  <Text style={styles.botonTexto}>
                    {doc ? 'Subir uno nuevo' : 'Subir documento'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )
      })}

      <Modal visible={pidiendoFecha !== null} transparent animationType="fade">
        <KeyboardAvoidingView style={styles.modalFondo}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalCaja}>
            <Text style={styles.modalTitulo}>¿Cuándo vence?</Text>
            <Text style={styles.modalTexto}>
              Escribe la fecha como aparece en el documento, en formato año-mes-día.
            </Text>
            <TextInput
              style={styles.modalInput}
              value={fecha}
              onChangeText={(t) => {
                setFecha(t)
                setFechaError(null)
              }}
              placeholder="2027-12-31"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              autoFocus
            />
            {fechaError && <Text style={styles.modalError}>{fechaError}</Text>}
            <View style={styles.modalBotones}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.modalCancelar}
                onPress={() => setPidiendoFecha(null)}
                disabled={subiendo !== null}
              >
                <Text style={styles.botonTexto}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.modalConfirmar}
                onPress={confirmarFecha}
                disabled={subiendo !== null}
              >
                {subiendo ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmarTexto}>Subir</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  container: { flex: 1, backgroundColor: Colors.background },
  contenido: { paddingHorizontal: 20, gap: 12 },
  aviso: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: 'rgba(255, 149, 0, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 149, 0, 0.28)',
    borderRadius: radius.md,
    padding: 12,
  },
  avisoTexto: { ...typography.small, color: Colors.textPrimary, flex: 1 },
  explicacion: { ...typography.small, color: Colors.textSecondary },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, ...clayShadow },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tipoNombre: { ...typography.bodyBold, color: Colors.textPrimary, flex: 1 },
  estado: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  vence: { ...typography.small, color: Colors.textSecondary },
  venceMal: { color: Colors.errorText, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  rechazo: { ...typography.small, color: Colors.errorText },
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  botonSecundario: { opacity: 0.6 },
  botonTexto: { ...typography.small, color: Colors.textPrimary },
  modalFondo: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  modalCaja: {
    width: '100%',
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
  },
  modalTitulo: { ...typography.title, color: Colors.textPrimary },
  modalTexto: { ...typography.small, color: Colors.textSecondary },
  modalInput: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  modalError: { ...typography.small, color: Colors.errorText },
  modalBotones: { flexDirection: 'row', gap: 10 },
  modalCancelar: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.surface,
  },
  modalConfirmar: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
  },
  modalConfirmarTexto: { ...typography.bodyBold, color: '#FFFFFF' },
})
