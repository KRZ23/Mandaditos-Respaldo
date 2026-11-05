/**
 * Ciclo 60: Pantalla de suscripción de turnos (driver).
 *
 * Muestra el estado actual de la suscripción y los turnos disponibles.
 * La compra está DESACTIVADA — se maneja externamente.
 */

import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useShiftStore } from '../../store/shiftStore'
import { AppHeader } from '../../components/AppHeader'
import { ScreenState } from '../../components/ScreenState'
import { Colors, tint, legible } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow } from '../../theme/claymorphism'
import type { ShiftType } from '../../store/shiftStore'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import type { DriverScreensParamList } from '../../types/navigation'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type Nav = MaterialTopTabNavigationProp<DriverScreensParamList, 'ShiftSubscription'>

const SHIFT_CONFIG: Record<ShiftType, { label: string; hours: string; price: number; icon: string; color: string }> = {
  MORNING: { label: 'Diurno', hours: '06:00 – 18:00', price: 20, icon: 'sunny-outline', color: Colors.warning },
  NIGHT: { label: 'Nocturno', hours: '18:00 – 06:00', price: 20, icon: 'moon-outline', color: Colors.info },
  BOTH: { label: 'Ambos', hours: '06:00 – 06:00', price: 30, icon: 'time-outline', color: Colors.success },
}

export const ShiftSubscriptionScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<Nav>()
  const { activeSubscription, pendingSubscription, currentShift, isLoading, fetchActive } = useShiftStore()

  // Al entrar se relee: el estado lo mueven otros desde afuera y llegar con
  // datos de la visita anterior es engañoso.
  useFocusEffect(
    React.useCallback(() => {
      fetchActive()
    }, [fetchActive]),
  )

  // La cabecera va también mientras carga: si no, la pantalla arranca sin
  // título y sin hamburguesa.
  if (isLoading) {
    return (
      <View style={styles.pantalla}>
        <AppHeader title="Mi Turno" />
        <ScreenState loading />
      </View>
    )
  }

  const isActive = activeSubscription?.coversCurrentShift ?? false

  return (
    <View style={styles.pantalla}>
      <AppHeader title="Mi Turno" />
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: bottomSpace.scroll }]}>

      {/* Estado actual */}
      <View style={[styles.statusCard, isActive ? styles.statusActive : styles.statusInactive]}>
        <Ionicons
          name={isActive ? 'checkmark-circle-outline' : 'alert-circle-outline'}
          size={48}
          color={isActive ? Colors.success : Colors.warning}
        />
        <Text style={[styles.statusTitle, { color: isActive ? Colors.success : Colors.warning }]}>
          {isActive ? 'Turno Activo' : 'Sin Turno Activo'}
        </Text>
        {activeSubscription ? (
          <Text style={styles.statusDetail}>
            Turno {SHIFT_CONFIG[activeSubscription.shiftType].label} – vence{' '}
            {new Date(activeSubscription.endsAt).toLocaleString('es-PE')}
          </Text>
        ) : (
          <Text style={styles.statusDetail}>No tienes una suscripción de turno activa</Text>
        )}
      </View>

      {/* Turno pendiente (próximo a activarse) */}
      {pendingSubscription && (
        <View style={styles.pendingCard}>
          <View style={styles.pendingHeader}>
            <Ionicons name="hourglass-outline" size={24} color={Colors.warning} />
            <Text style={styles.pendingTitle}>Turno Programado</Text>
          </View>
          <Text style={styles.pendingDetail}>
            Turno {SHIFT_CONFIG[pendingSubscription.shiftType].label} — se activa{' '}
            {new Date(pendingSubscription.startsAt).toLocaleString('es-PE')}
          </Text>
          <Text style={styles.pendingDetail}>
            Vence {new Date(pendingSubscription.endsAt).toLocaleString('es-PE')}
          </Text>
        </View>
      )}

      {/* Turnos disponibles */}
      <Text style={styles.sectionTitle}>Turnos Disponibles</Text>

      {(Object.entries(SHIFT_CONFIG) as [ShiftType, typeof SHIFT_CONFIG[ShiftType]][]).map(([type, cfg]) => {
        const isCurrent = type === currentShift || type === 'BOTH'
        const isSubscribed = activeSubscription?.shiftType === type || activeSubscription?.shiftType === 'BOTH'
        return (
          <View key={type} style={styles.shiftCard}>
            <View style={styles.shiftHeader}>
              <Ionicons name={cfg.icon as any} size={24} color={cfg.color} />
              <View style={styles.shiftInfo}>
                <Text style={[styles.shiftLabel, { color: legible(cfg.color) }]}>{cfg.label}</Text>
                <Text style={styles.shiftHours}>{cfg.hours}</Text>
              </View>
              <Text style={styles.shiftPrice}>S/{cfg.price}</Text>
            </View>
            {isCurrent && (
              <View style={[styles.currentBadge, { backgroundColor: tint(cfg.color, 0x15 / 255, Colors.background) }]}>
                <Text style={[styles.currentBadgeText, { color: legible(cfg.color) }]}> turno actual</Text>
              </View>
            )}
            {isSubscribed && (
              <View style={styles.subscribedBadge}>
                <Ionicons name="checkmark-circle" size={14} color={Colors.success} />
                <Text style={styles.subscribedText}>Suscrito</Text>
              </View>
            )}
          </View>
        )
      })}

      {/* Nota de compra externa */}
      <View style={styles.noteCard}>
        <Ionicons name="information-circle-outline" size={20} color={Colors.textSecondary} />
        <Text style={styles.noteText}>
          Para activar o renovar tu turno, contacta al administrador. La compra directa desde la app
          estará disponible próximamente.
        </Text>
      </View>

      {/* Botón deshabilitado */}
      <TouchableOpacity accessibilityRole="button" style={styles.buyButtonDisabled} disabled>
        <Ionicons name="lock-closed-outline" size={20} color={Colors.textSecondary} />
        <Text style={styles.buyButtonTextDisabled}>Compra externa</Text>
      </TouchableOpacity>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 16 },
  pantalla: { flex: 1, backgroundColor: Colors.background },
  statusCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: radius.xl,
    marginBottom: 24,
    ...clayShadow,
  },
  statusActive: { backgroundColor: tint(Colors.success, 0x10 / 255, Colors.background) },
  statusInactive: { backgroundColor: tint(Colors.warning, 0x10 / 255, Colors.background) },
  statusTitle: { ...typography.title, marginTop: 12 },
  statusDetail: { ...typography.caption, marginTop: 4, textAlign: 'center' },
  // Turno pendiente
  pendingCard: {
    backgroundColor: tint(Colors.warning, 0x10 / 255, Colors.background),
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 16,
    ...clayShadow,
  },
  pendingHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  pendingTitle: { ...typography.bodyBold, color: Colors.warningText },
  pendingDetail: { ...typography.caption, marginBottom: 2 },
  sectionTitle: { ...typography.title, marginBottom: 12 },
  shiftCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    ...clayShadow,
  },
  shiftHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shiftInfo: { flex: 1 },
  shiftLabel: { ...typography.bodyBold },
  shiftHours: { ...typography.caption },
  shiftPrice: { ...typography.title, color: Colors.primaryText },
  currentBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.sm,
    marginTop: 8,
  },
  currentBadgeText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', fontWeight: '600' },
  subscribedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
  subscribedText: { ...typography.small, color: Colors.successText },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.surface,
    padding: 14,
    borderRadius: radius.lg,
    marginTop: 8,
    marginBottom: 16,
    ...clayShadow,
  },
  noteText: { ...typography.caption, flex: 1 },
  buyButtonDisabled: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    borderRadius: radius.lg,
  },
  buyButtonTextDisabled: { ...typography.bodyBold, color: Colors.textSecondary },
})
