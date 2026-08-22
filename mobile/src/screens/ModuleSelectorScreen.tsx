import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity, StatusBar } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'ModuleSelector'>
}

const modules = [
  {
    id: 'mandados',
    title: 'Mandados',
    subtitle: 'Recojo y entrega',
    description: 'Pide un mandado genérico. Recojo cualquier cosa y la entrego donde necesites.',
    icon: 'bicycle-outline' as const,
    color: Colors.primary,
    backgroundColor: '#FFF1ED',
  },
  {
    id: 'courier',
    title: 'Courier',
    subtitle: 'Comida y tiendas',
    description: 'Pide de restaurantes, tiendas, farmacias y más. Con carrito y pago integrado.',
    icon: 'storefront-outline' as const,
    color: Colors.success,
    backgroundColor: '#E8F8F5',
  },
]

export const ModuleSelectorScreen = ({ navigation }: Props) => {
  const handleSelect = (moduleId: string) => {
    if (moduleId === 'mandados') {
      navigation.replace('ClientTabs')
    } else {
      navigation.replace('CourierModule')
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.background} />
      
      <View style={styles.header}>
        <Text style={styles.greeting}>Hola! 👋</Text>
        <Text style={styles.title}>¿Qué necesitas hoy?</Text>
        <Text style={styles.subtitle}>Elige cómo quieres usar Mandaditos</Text>
      </View>

      <View style={styles.modulesContainer}>
        {modules.map((module) => (
          <TouchableOpacity
            key={module.id}
            style={[styles.moduleCard, clayShadow]}
            onPress={() => handleSelect(module.id)}
            activeOpacity={0.7}
          >
            <View style={[styles.iconContainer, { backgroundColor: module.backgroundColor }]}>
              <Ionicons name={module.icon} size={40} color={module.color} />
            </View>
            
            <View style={styles.moduleInfo}>
              <Text style={styles.moduleTitle}>{module.title}</Text>
              <Text style={styles.moduleSubtitle}>{module.subtitle}</Text>
              <Text style={styles.moduleDescription}>{module.description}</Text>
            </View>

            <Ionicons name="chevron-forward" size={24} color={Colors.textDisabled} />
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Puedes cambiar de módulo en cualquier momento desde el menú
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: spacing.margin,
  },
  header: {
    marginTop: 80,
    marginBottom: spacing.xl,
  },
  greeting: {
    ...typography.headline,
    fontSize: 28,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.display,
    fontSize: 28,
    marginBottom: spacing.sm,
  },
  subtitle: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  modulesContainer: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.md,
  },
  moduleCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleInfo: {
    flex: 1,
  },
  moduleTitle: {
    ...typography.title,
    marginBottom: 2,
  },
  moduleSubtitle: {
    ...typography.caption,
    color: Colors.primary,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  moduleDescription: {
    ...typography.small,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  footer: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  footerText: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'center',
  },
})
