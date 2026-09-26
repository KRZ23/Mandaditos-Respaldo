/**
 * Panel de comercio — drawer sidebar sobre el tablero.
 *
 * El rol MERCHANT montaba su pantalla suelta en el navegador raíz: sin menú,
 * sin identidad y, sobre todo, sin ninguna forma de cerrar sesión.
 */

import React, { useMemo } from 'react'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { MerchantDashboardScreen } from '../screens/merchant/MerchantDashboardScreen'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { useAuthStore } from '../store/authStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

const Drawer = createDrawerNavigator()

export const MerchantDrawer = () => {
  const logout = useAuthStore((s) => s.logout)

  // El tablero es la única pantalla del módulo, así que el ítem no navega a
  // ningún lado: solo cierra el menú. El valor del sidebar acá es la identidad
  // y el cierre de sesión.
  const items = useMemo<DrawerItem[]>(() => [], [])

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
        component={MerchantDashboardScreen}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
  )
}
