/**
 * Panel de administración — drawer sidebar + 6 pantallas swipeables.
 *
 * La barra de tabs superior se eliminó: el sidebar navega y el `AppHeader` de
 * cada pantalla abre el menú y muestra dónde estás.
 */

import React, { useMemo } from 'react'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { AdminMainTabs } from './AdminMainTabs'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { useAuthStore } from '../store/authStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { AdminDrawerParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<AdminDrawerParamList>()

export const AdminTabs = () => {
  const logout = useAuthStore((s) => s.logout)

  const items = useMemo<DrawerItem[]>(
    () => [
      { route: 'Resumen', label: 'Resumen', icon: 'stats-chart-outline' },
      { route: 'Finanzas', label: 'Finanzas', icon: 'wallet-outline' },
      { route: 'Mandados', label: 'Mandados', icon: 'cube-outline' },
      { route: 'Personas', label: 'Personas', icon: 'people-outline' },
      { route: 'Documentos', label: 'Documentos', icon: 'document-text-outline', dividerBefore: true },
      { route: 'Turnos', label: 'Turnos', icon: 'time-outline' },
      { route: 'Comercios', label: 'Comercios', icon: 'storefront-outline' },
      { route: 'Reportes', label: 'Reportes', icon: 'flag-outline' },
      { route: 'Reembolsos', label: 'Reembolsos', icon: 'return-down-back-outline' },
      { route: 'Ajustes', label: 'Ajustes', icon: 'settings-outline', dividerBefore: true },
    ],
    [],
  )

  return (
    <Drawer.Navigator
      drawerContent={(props) => (
        <AppDrawerContent
          navigation={props.navigation}
          state={props.state}
          items={items}
          onLogout={logout}
        />
      )}
      screenOptions={{
        headerShown: false,
        drawerActiveTintColor: Colors.primary,
        drawerInactiveTintColor: Colors.textSecondary,
        drawerActiveBackgroundColor: Colors.surface,
        drawerLabelStyle: { ...typography.bodyBold },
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
