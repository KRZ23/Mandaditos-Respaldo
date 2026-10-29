import React from 'react'
import { View, Text, Switch, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, tint } from '../theme/colors'
import { clay, clayShadow, radius } from '../theme/claymorphism'

interface OnlineToggleProps {
  isOnline: boolean
  onToggle: (value: boolean) => void
  /** Ponerse en línea pide la ubicación real: mientras tanto, no se toca. */
  busy?: boolean
  /** Ciclo 60: si no tiene turno activo, se deshabilita con mensaje. */
  shiftRequired?: boolean
  onPressShiftRequired?: () => void
}

export const OnlineToggle = ({
  isOnline,
  onToggle,
  busy = false,
  shiftRequired = false,
  onPressShiftRequired,
}: OnlineToggleProps) => {
  if (shiftRequired) {
    return (
      <TouchableOpacity accessibilityRole="button"
        style={[styles.container, styles.shiftRequiredBg]}
        onPress={onPressShiftRequired}
        activeOpacity={0.7}
      >
        <View style={styles.left}>
          <Ionicons name="time-outline" size={20} color={Colors.warning} />
          <Text style={styles.shiftRequiredText}>Activa tu turno para conectarte</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.warning} />
      </TouchableOpacity>
    )
  }

  return (
    <View style={[styles.container, isOnline ? styles.onlineBg : styles.offlineBg]}>
      <View style={styles.left}>
        <View style={[styles.dot, { backgroundColor: isOnline ? Colors.success : Colors.error }]} />
        <Text style={styles.label}>{isOnline ? 'Disponible' : 'Desconectado'}</Text>
      </View>
      <Switch
        value={isOnline}
        onValueChange={onToggle}
        disabled={busy}
        trackColor={{ false: Colors.border, true: Colors.success }}
        thumbColor={Colors.textPrimary}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.lg,
    marginHorizontal: 16,
    marginTop: 12,
    ...clayShadow,
  },
  onlineBg: {
    // Opaco, no `success + '15'`: con alfa, la sombra del `elevation` de
    // Android se ve a través del relleno como un rectángulo gris.
    backgroundColor: tint(Colors.success, 0x15 / 255, Colors.background),
  },
  offlineBg: {
    backgroundColor: Colors.surface,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  label: {
    fontSize: 16,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  shiftRequiredBg: {
    backgroundColor: tint(Colors.warning, 0x15 / 255, Colors.background),
  },
  shiftRequiredText: {
    fontSize: 14,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.warningText,
    flex: 1,
  },
})
