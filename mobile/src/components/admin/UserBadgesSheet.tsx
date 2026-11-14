import React from 'react'
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AdminUser, BadgeCatalogItem } from '../../types/admin'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing, typography } from '../../theme/claymorphism'

interface Props {
  visible: boolean
  user: AdminUser | null
  badges: BadgeCatalogItem[]
  onClose: () => void
  onChoose: (badge: BadgeCatalogItem, granted: boolean) => void
}

/** Permite revisar y otorgar/revocar insignias de una persona concreta. */
export const UserBadgesSheet = ({ visible, user, badges, onClose, onChoose }: Props) => {
  const insets = useSafeAreaInsets()
  if (!user) return null

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.pantalla, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.cabecera}>
          <View style={styles.flex}>
            <Text style={styles.titulo}>Insignias</Text>
            <Text style={styles.subtitulo}>{user.first_name} {user.last_name}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} style={styles.cerrar}>
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={[styles.lista, { paddingBottom: insets.bottom + spacing.xl }]}>
          {badges.map((badge) => {
            const granted = user.badges?.some((current) => current.code === badge.code) ?? false
            return (
              <View key={badge.id} style={[styles.tarjeta, clayShadow]}>
                <View style={styles.icono}><Ionicons name="ribbon-outline" size={21} color={Colors.primaryText} /></View>
                <View style={styles.detalle}>
                  <Text style={styles.nombre}>{badge.title}</Text>
                  <Text style={styles.descripcion}>{badge.description}</Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${granted ? 'Quitar' : 'Dar'} ${badge.title} a ${user.first_name}`}
                  onPress={() => onChoose(badge, granted)}
                  style={[styles.boton, granted && styles.botonQuitar]}
                >
                  <Text style={[styles.botonTexto, granted && styles.botonQuitarTexto]}>{granted ? 'Quitar' : 'Dar'}</Text>
                </TouchableOpacity>
              </View>
            )
          })}
          {badges.length === 0 ? (
            <View style={styles.vacio}>
              <Ionicons name="ribbon-outline" size={28} color={Colors.textDisabled} />
              <Text style={styles.descripcion}>Todavía no hay insignias en el catálogo. Puedes crear una en “Configurar insignias”.</Text>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  flex: { flex: 1 },
  titulo: { ...typography.headline, color: Colors.textPrimary },
  subtitulo: { ...typography.caption, color: Colors.textSecondary, marginTop: 2 },
  cerrar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface, ...clayShadow },
  lista: { gap: spacing.sm },
  tarjeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: Colors.surface },
  icono: { width: 42, height: 42, borderRadius: 15, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  detalle: { flex: 1, gap: 2 },
  nombre: { ...typography.bodyBold, color: Colors.textPrimary },
  descripcion: { ...typography.small, color: Colors.textSecondary, flexShrink: 1 },
  boton: { minWidth: 68, minHeight: 38, paddingHorizontal: 12, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  botonTexto: { ...typography.small, color: Colors.white, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  botonQuitar: { backgroundColor: Colors.errorBg },
  botonQuitarTexto: { color: Colors.errorText },
  vacio: { alignItems: 'center', padding: spacing.xl, gap: spacing.sm },
})
