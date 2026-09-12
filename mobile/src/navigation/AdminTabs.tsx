/**
 * Panel de administración — Drawer sidebar + 6 tabs swipeables.
 *
 * Sidebar: acceso rápido a cada tab + cerrar sesión.
 * Tabs swipeables: Resumen, Mandados, Personas, Documentos, Turnos, Comercios.
 */

import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { Ionicons } from '@expo/vector-icons'
import { AdminMainTabs } from './AdminMainTabs'
import { useAuthStore } from '../store/authStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { AdminDrawerParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<AdminDrawerParamList>()

function CustomDrawerContent(props: any) {
  const { navigation } = props
  const insets = useSafeAreaInsets()
  const logout = useAuthStore((s) => s.logout)

  const goToTab = (tabName: string) => {
    navigation.navigate('Main', { screen: tabName })
    navigation.closeDrawer()
  }

  const handleLogout = () => {
    navigation.closeDrawer()
    logout()
  }

  return (
    <View style={styles.drawerContainer}>
      <View style={[styles.drawerItems, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={[styles.drawerItem, styles.drawerItemActive]}
          onPress={() => goToTab('Resumen')}
        >
          <Ionicons name="stats-chart-outline" size={22} color={Colors.primary} />
          <Text style={[styles.drawerLabel, styles.drawerLabelActive]}>Resumen</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Mandados')}
        >
          <Ionicons name="cube-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Mandados</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Personas')}
        >
          <Ionicons name="people-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Personas</Text>
        </TouchableOpacity>

        <View style={styles.drawerDivider} />

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Documentos')}
        >
          <Ionicons name="document-text-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Documentos</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Turnos')}
        >
          <Ionicons name="time-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Turnos</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Comercios')}
        >
          <Ionicons name="storefront-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Comercios</Text>
        </TouchableOpacity>

        <View style={styles.drawerDivider} />

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={handleLogout}
        >
          <Ionicons name="log-out-outline" size={22} color={Colors.error} />
          <Text style={[styles.drawerLabel, { color: Colors.error }]}>Cerrar sesión</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

export const AdminTabs = () => {
  return (
    <Drawer.Navigator
      drawerContent={(props) => <CustomDrawerContent {...props} />}
      screenOptions={{
        headerShown: false,
        drawerActiveTintColor: Colors.primary,
        drawerInactiveTintColor: Colors.textSecondary,
        drawerActiveBackgroundColor: Colors.surface,
        drawerLabelStyle: {
          ...typography.bodyBold,
        },
      }}
    >
      <Drawer.Screen
        name="Main"
        component={AdminMainTabs}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
  )
}

const styles = StyleSheet.create({
  drawerContainer: {
    flex: 1,
  },
  drawerItems: {
    flex: 1,
    paddingHorizontal: 12,
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 4,
  },
  drawerItemActive: {
    backgroundColor: Colors.surface,
  },
  drawerLabel: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  drawerLabelActive: {
    color: Colors.primary,
  },
  drawerDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
    marginHorizontal: 16,
  },
})
