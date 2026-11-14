import React, { useState } from 'react'
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BadgeCatalogItem } from '../../types/admin'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing, typography } from '../../theme/claymorphism'

interface Props {
  visible: boolean
  badges: BadgeCatalogItem[]
  busy?: boolean
  error?: string | null
  onClose: () => void
  onCreate: (input: { title: string; description: string; reason: string }) => Promise<void>
}

/** Catálogo configurable con el mismo lenguaje de tarjetas y campos del panel. */
export const BadgeCatalogSheet = ({ visible, badges, busy = false, error, onClose, onCreate }: Props) => {
  const insets = useSafeAreaInsets()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [reason, setReason] = useState('')

  const crear = async () => {
    if (title.trim().length < 2 || description.trim().length < 2 || reason.trim().length < 10 || busy) return
    try {
      await onCreate({ title: title.trim(), description: description.trim(), reason: reason.trim() })
      setTitle('')
      setDescription('')
      setReason('')
    } catch {
      // El formulario conserva lo escrito y muestra el error que llega por props.
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.pantalla, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.cabecera}>
          <View style={styles.flex}>
            <Text style={styles.titulo}>Insignias</Text>
            <Text style={styles.subtitulo}>Crea reconocimientos para asignarlos desde Personas.</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} style={styles.cerrar}>
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={[styles.contenido, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
          <View style={[styles.tarjeta, clayShadow]}>
            <View style={styles.seccionCabecera}>
              <View style={styles.icono}><Ionicons name="ribbon-outline" size={20} color={Colors.primaryText} /></View>
              <View style={styles.flex}>
                <Text style={styles.seccionTitulo}>Nueva insignia</Text>
                <Text style={styles.seccionTexto}>El código se genera automáticamente a partir del nombre.</Text>
              </View>
            </View>

            <Campo label="Nombre" value={title} onChangeText={setTitle} placeholder="Ej. Tester fundador" maxLength={80} />
            <Campo label="Descripción" value={description} onChangeText={setDescription} placeholder="¿Qué reconoce esta insignia?" maxLength={280} multiline />
            <Campo label="Motivo administrativo" value={reason} onChangeText={setReason} placeholder="Queda en el registro de auditoría" maxLength={500} multiline />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || title.trim().length < 2 || description.trim().length < 2 || reason.trim().length < 10, busy }}
              disabled={busy || title.trim().length < 2 || description.trim().length < 2 || reason.trim().length < 10}
              onPress={crear}
              style={[styles.botonCrear, (busy || title.trim().length < 2 || description.trim().length < 2 || reason.trim().length < 10) && styles.deshabilitado]}
            >
              {busy ? <ActivityIndicator size="small" color={Colors.white} /> : <Ionicons name="add" size={19} color={Colors.white} />}
              <Text style={styles.botonTexto}>{busy ? 'Guardando…' : 'Crear insignia'}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.listaTitulo}>Disponibles · {badges.length}</Text>
          {badges.map((badge) => (
            <View key={badge.id} style={[styles.badgeFila, clayShadow]}>
              <View style={styles.icono}><Ionicons name="ribbon-outline" size={20} color={Colors.primaryText} /></View>
              <View style={styles.flex}>
                <Text style={styles.seccionTitulo}>{badge.title}</Text>
                <Text style={styles.seccionTexto}>{badge.description}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  )
}

const Campo = ({ label, value, onChangeText, placeholder, maxLength, multiline = false }: {
  label: string
  value: string
  onChangeText: (text: string) => void
  placeholder: string
  maxLength: number
  multiline?: boolean
}) => (
  <View style={styles.campo}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={[styles.input, multiline && styles.multiline]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.textDisabled}
      maxLength={maxLength}
      multiline={multiline}
      textAlignVertical={multiline ? 'top' : 'center'}
      autoCorrect={false}
    />
  </View>
)

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  flex: { flex: 1 },
  titulo: { ...typography.headline, color: Colors.textPrimary },
  subtitulo: { ...typography.caption, color: Colors.textSecondary, marginTop: 2 },
  cerrar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface, ...clayShadow },
  contenido: { gap: spacing.md },
  tarjeta: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
  seccionCabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  icono: { width: 40, height: 40, borderRadius: 14, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  seccionTitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  seccionTexto: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  campo: { gap: 6 },
  label: { ...typography.small, color: Colors.textPrimary, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  input: { minHeight: 46, paddingHorizontal: 13, borderRadius: radius.md, borderWidth: 1, borderColor: Colors.borderWarm, backgroundColor: Colors.background, ...typography.body, color: Colors.textPrimary },
  multiline: { minHeight: 76, paddingTop: 11 },
  error: { ...typography.small, color: Colors.errorText },
  botonCrear: { minHeight: 48, borderRadius: radius.md, backgroundColor: Colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  deshabilitado: { opacity: 0.5 },
  botonTexto: { ...typography.bodyBold, color: Colors.white },
  listaTitulo: { ...typography.bodyBold, color: Colors.textSecondary, marginTop: spacing.sm },
  badgeFila: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: Colors.surface },
})
