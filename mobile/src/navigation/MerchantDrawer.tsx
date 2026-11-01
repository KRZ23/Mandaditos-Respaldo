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
import { puedePasarA, useCambiarModo } from '../components/CambiarModoButton'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

const Drawer = createDrawerNavigator()

export const MerchantDrawer = () => {
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  const { cambiar, texto } = useCambiarModo('CLIENT')

  // El tablero es la única pantalla del módulo. El valor del sidebar acá es la
  // identidad, pasar a modo cliente (para pedir con la misma cuenta) y el
  // cierre de sesión.
  const items = useMemo<DrawerItem[]>(
    () =>
      puedePasarA(user, 'CLIENT')
        ? [{ label: texto.titulo, icon: texto.icono, onPress: () => void cambiar() }]
        : [],
    [user, texto, cambiar],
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
        component={MerchantDashboardScreen}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
  )
}
