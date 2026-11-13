import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayPrimaryShadow } from '../theme/claymorphism'

interface EmptyStateProps {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  subtitle?: string
  buttonLabel?: string
  onButtonPress?: () => void
}

export const EmptyState = ({ icon, title, subtitle, buttonLabel, onButtonPress }: EmptyStateProps) => {
  return (
    <View style={styles.container}>
      <Ionicons name={icon} size={64} color={Colors.textDisabled} />
      <Text style={styles.title}>{title}</Text>
      {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      {buttonLabel && onButtonPress && (
        <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={onButtonPress}>
          <Text style={styles.buttonText}>{buttonLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  title: {
    ...typography.title,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  subtitle: {
    ...typography.caption,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  button: {
    backgroundColor: Colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 4,
    borderRadius: radius.md,
    marginTop: spacing.lg,
    ...clayPrimaryShadow,
  },
  buttonText: {
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    fontSize: 16,
  },
})
