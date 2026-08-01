// Separador de fecha entre mensajes de días distintos (Ciclo 15).

import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, radius } from '../../theme/claymorphism'

interface ChatDateSeparatorProps {
  date: Date
}

export function formatChatDay(date: Date): string {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

  if (sameDay(date, today)) return 'Hoy'
  if (sameDay(date, yesterday)) return 'Ayer'
  return date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })
}

export const ChatDateSeparator = ({ date }: ChatDateSeparatorProps) => (
  <View style={styles.container}>
    <Text style={styles.label}>{formatChatDay(date)}</Text>
  </View>
)

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginVertical: 10,
  },
  label: {
    ...typography.small,
    color: Colors.textSecondary,
    backgroundColor: Colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
})
