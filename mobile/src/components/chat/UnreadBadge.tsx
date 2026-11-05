// Píldora de "X no leídos" que aparece al abrir un chat con mensajes sin leer
// (Ciclo 15). Se desvanece sola al marcarse leído (markRead al abrir la
// pantalla), por eso va en el header de la lista.

import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../../theme/colors'
import { typography, radius, clayPrimaryShadow } from '../../theme/claymorphism'

interface UnreadBadgeProps {
  count: number
}

export const UnreadBadge = ({ count }: UnreadBadgeProps) => {
  if (count <= 0) return null
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{count} sin leer</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'center',
    backgroundColor: Colors.primary,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginVertical: 6,
    ...clayPrimaryShadow,
  },
  label: {
    ...typography.small,
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
})
