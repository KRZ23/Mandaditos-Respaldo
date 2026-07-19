import React from 'react'
import { View, Text, Switch, StyleSheet } from 'react-native'
import { Colors } from '../theme/colors'

interface OnlineToggleProps {
  isOnline: boolean
  onToggle: (value: boolean) => void
}

export const OnlineToggle = ({ isOnline, onToggle }: OnlineToggleProps) => {
  return (
    <View style={[styles.container, isOnline ? styles.onlineBg : styles.offlineBg]}>
      <View style={styles.left}>
        <View style={[styles.dot, { backgroundColor: isOnline ? Colors.success : Colors.error }]} />
        <Text style={styles.label}>{isOnline ? 'Disponible' : 'Desconectado'}</Text>
      </View>
      <Switch
        value={isOnline}
        onValueChange={onToggle}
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
    borderRadius: 12,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
  },
  onlineBg: {
    backgroundColor: Colors.success + '15',
    borderColor: Colors.success + '40',
  },
  offlineBg: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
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
    fontWeight: '600',
    color: Colors.textPrimary,
  },
})
