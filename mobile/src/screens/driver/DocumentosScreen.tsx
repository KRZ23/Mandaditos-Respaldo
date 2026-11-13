import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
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
import { Colors, legible, tint } from '../../theme/colors'
import { Skeleton, Bone, BoneCircle } from '../../components/skeleton'
import { typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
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
  // En Android (de borde a borde) el teclado no achica el modal: se compensa acá.
  const teclado = useTecladoAndroid()
  const bottomSpace = useBottomSpace()
  const token = useAuthStore((s) => s.token)
  const [docs, setDocs] = React.useState<Doc[]>([])
  const [estado, setEstado] = React.useState<string>('ACTIVE')
  const [cargando, setCargando] = React.useState(false)
  // El skeleton sale solo hasta la primera respuesta: al volver se pinta lo que había.
  const [cargado, setCargado] = React.useState(false)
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
      setCargado(true)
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
  const aprobados = TIPOS.filter((t) => {
    const d = porTipo(t.kind)
    return d?.status === 'APPROVED' && !d.vencido
  }).length
  const completo = aprobados === TIPOS.length
  const fechaLegible = (iso: string) =>
    new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <View style={styles.pantalla}>
      {/* Se llega con un push desde Perfil y se monta en el stack raíz, fuera
          del drawer: corresponde volver, no abrir menú. */}
      <AppHeader title="Mis documentos" leading="back" />
      {!cargado ? (
        <DocumentosSkeleton />
      ) : (
      <ScrollView contentContainerStyle={[styles.contenido, { paddingBottom: bottomSpace.scroll }]}>
        {/* Avance: cuántos faltan para poder repartir. */}
        <View style={[styles.card, clayShadow]}>
          <View style={styles.avanceFila}>
            <View style={[styles.avanceIcono, { backgroundColor: completo ? Colors.success : Colors.warning }]}>
              <Ionicons name={completo ? 'checkmark' : 'document-text'} size={22} color={Colors.white} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.avanceTitulo}>
                {completo ? 'Todo en regla' : `${aprobados} de ${TIPOS.length} aprobados`}
              </Text>
              <Text style={styles.sub}>
                {completo
                  ? 'Tus papeles están aprobados y vigentes.'
                  : estado === 'PENDING_REVIEW'
                    ? 'No puedes tomar mandados hasta tenerlos todos aprobados y vigentes.'
                    : 'Te avisamos en cuanto revisemos cada uno.'}
              </Text>
            </View>
          </View>
          <View
            style={styles.riel}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: TIPOS.length, now: aprobados }}
          >
            <View
              style={[
                styles.relleno,
                { width: `${(aprobados / TIPOS.length) * 100}%`, backgroundColor: completo ? Colors.success : Colors.warning },
              ]}
            />
          </View>
        </View>

        <View style={[styles.card, styles.lista, clayShadow]}>
          {TIPOS.map((t, i) => {
            const doc = porTipo(t.kind)
            const estaSubiendo = subiendo === t.kind
            // Rechazado manda sobre vencido: lo que tiene que hacer es volver a subirlo.
            const color = !doc ? Colors.textDisabled : doc.vencido || doc.status === 'REJECTED' ? Colors.error : ESTADO_COLOR[doc.status]
            const linea = !doc
              ? 'Falta subirlo'
              : doc.status === 'REJECTED'
                ? 'Rechazado · súbelo de nuevo'
                : doc.vencido
                ? `Vencido${doc.expires_at ? ` el ${fechaLegible(doc.expires_at)}` : ''}`
                : `${ESTADO_TEXTO[doc.status]}${doc.expires_at ? ` · vence el ${fechaLegible(doc.expires_at)}` : ''}`
            const listo = doc?.status === 'APPROVED' && !doc.vencido
            return (
              <View key={t.kind}>
                {i > 0 ? <View style={styles.divisor} /> : null}
                <View style={styles.fila}>
                  <View style={[styles.tile, { backgroundColor: tint(doc ? color : Colors.textSecondary, 0.14) }]}>
                    <Ionicons name={t.icono} size={19} color={doc ? legible(color) : Colors.textSecondary} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.tipoNombre}>{t.label}</Text>
                    <Text style={[styles.estado, { color: doc ? legible(color) : Colors.textSecondary }]}>{linea}</Text>
                    {doc?.status === 'REJECTED' && doc.reject_reason ? (
                      <Text style={styles.rechazo}>{doc.reject_reason}</Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`${doc ? 'Cambiar' : 'Subir'} ${t.label}`}
                    style={[styles.boton, listo && styles.botonSuave]}
                    onPress={() => elegirArchivo(t.kind, t.vence)}
                    disabled={estaSubiendo}
                  >
                    {estaSubiendo ? (
                      <ActivityIndicator size="small" color={listo ? Colors.primaryText : Colors.white} />
                    ) : (
                      <Text style={[styles.botonTexto, listo && styles.botonTextoSuave]}>{doc ? 'Cambiar' : 'Subir'}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )
          })}
        </View>

        <View style={styles.nota}>
          <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
          <Text style={styles.notaTexto}>
            La ley (D.S. 006-2025-MTC) exige licencia y SOAT vigentes, y la inscripción en el registro de
            repartidores del MTC. Los revisamos a mano.
          </Text>
        </View>

      <Modal visible={pidiendoFecha !== null} transparent animationType="fade">
        <KeyboardAvoidingView style={[styles.modalFondo, { paddingBottom: teclado }]}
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
                <Text style={styles.modalCancelarTexto}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={styles.modalConfirmar}
                onPress={confirmarFecha}
                disabled={subiendo !== null}
              >
                {subiendo ? (
                  <ActivityIndicator size="small" color={Colors.white} />
                ) : (
                  <Text style={styles.modalConfirmarTexto}>Subir</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      </ScrollView>
      )}
    </View>
  )
}

/** Copia la tarjeta de avance y la lista. */
const DocumentosSkeleton = () => (
  <Skeleton label="Cargando documentos" style={styles.contenido}>
    <View style={styles.card}>
      <View style={styles.avanceFila}>
        <BoneCircle size={44} />
        <View style={[styles.flex, { gap: 6 }]}>
          <Bone width="50%" height={16} />
          <Bone width="80%" height={12} />
        </View>
      </View>
      <Bone height={8} style={{ marginTop: 14 }} />
    </View>
    <View style={styles.card}>
      {TIPOS.map((t, i) => (
        <View key={t.kind} style={[styles.fila, { marginTop: i ? 16 : 0 }]}>
          <Bone width={38} height={38} radius={12} />
          <View style={[styles.flex, { gap: 6 }]}>
            <Bone width="55%" height={12} />
            <Bone width="35%" height={10} />
          </View>
          <Bone width={74} height={34} radius={radius.full} />
        </View>
      ))}
    </View>
  </Skeleton>
)

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  contenido: { padding: spacing.md, gap: 12 },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  lista: { paddingVertical: spacing.sm },
  avanceFila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avanceIcono: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avanceTitulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  sub: { ...typography.caption, color: Colors.textSecondary, marginTop: 2 },
  riel: { height: 8, borderRadius: 4, backgroundColor: Colors.background, overflow: 'hidden', marginTop: 14 },
  relleno: { height: '100%', borderRadius: 4 },
  divisor: { height: 1, backgroundColor: Colors.border, marginLeft: 38 + 12 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  tile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tipoNombre: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  estado: { ...typography.small, fontFamily: 'NunitoSans_700Bold', marginTop: 1 },
  rechazo: { ...typography.small, color: Colors.errorText, marginTop: 2 },
  boton: {
    minHeight: 36,
    minWidth: 74,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonSuave: { backgroundColor: Colors.chipBg },
  botonTexto: { ...typography.caption, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white },
  botonTextoSuave: { color: Colors.primaryText },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 4 },
  notaTexto: { ...typography.small, color: Colors.textSecondary, flex: 1 },
  modalFondo: {
    flex: 1,
    backgroundColor: Colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  modalCaja: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    gap: 12,
  },
  modalTitulo: { ...typography.title, color: Colors.textPrimary },
  modalTexto: { ...typography.small, color: Colors.textSecondary },
  modalInput: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.borderWarm,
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
    backgroundColor: Colors.background,
  },
  modalConfirmar: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
  },
  modalConfirmarTexto: { ...typography.bodyBold, color: Colors.white },
  modalCancelarTexto: { ...typography.bodyBold, color: Colors.textPrimary },
})
