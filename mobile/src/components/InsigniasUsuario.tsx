import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import type { UserBadge } from '../types'
import { Colors } from '../theme/colors'
import { radius, typography } from '../theme/claymorphism'

/** Insignias de una persona, con título y descripción definidos en el catálogo. */
export const InsigniasUsuario = ({ badges = [] }: { badges?: UserBadge[] }) => {
  if (badges.length === 0) return null

  return (
    <View style={styles.lista} accessibilityLabel="Insignias">
      {badges.map((badge) => (
        <View key={badge.code} style={styles.insignia} accessibilityLabel={`${badge.title}. ${badge.description}`}>
          <Ionicons name="ribbon-outline" size={16} color={Colors.primaryText} />
          <Text style={styles.titulo} numberOfLines={2}>{badge.title}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  lista: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  insignia: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    backgroundColor: Colors.chipBg,
  },
  titulo: { ...typography.small, color: Colors.primaryText, flexShrink: 1, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
})
