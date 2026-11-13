/**
 * Navegación del repartidor — drawer sidebar + 5 pantallas swipeables.
 *
 * La barra de tabs superior se eliminó: el sidebar navega y el `AppHeader` de
 * cada pantalla abre el menú y muestra dónde estás.
 */

import React, { useMemo } from 'react'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { DriverMainTabs } from './DriverMainTabs'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { useChatStore } from '../store/chatStore'
import { useAuthStore } from '../store/authStore'
import { puedePasarA, useCambiarModo } from '../components/CambiarModoButton'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { DriverDrawerParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<DriverDrawerParamList>()

export const DriverTabs = () => {
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  const { cambiar, texto } = useCambiarModo('CLIENT')
  const unreadTotal = useChatStore((s) =>
    Object.values(s.unreadByOrder).reduce((a, b) => a + b, 0),
  )

  const items = useMemo<DrawerItem[]>(
    () => [
      { route: 'Home', label: 'Inicio', icon: 'map-outline' },
      { route: 'ActiveDelivery', label: 'Entrega', icon: 'bicycle-outline', badge: unreadTotal },
      { route: 'Earnings', label: 'Ganancias', icon: 'wallet-outline' },
      { route: 'History', label: 'Historial', icon: 'time-outline' },
      { route: 'ShiftSubscription', label: 'Turnos', icon: 'calendar-outline', dividerBefore: true },
      { route: 'Profile', label: 'Perfil', icon: 'person-outline' },
      // Mismo cambio de modo que el botón del Perfil, a mano desde cualquier
      // pantalla. Solo ejecuta `onPress`: no navega, `RootNavigator` cambia solo.
      ...(puedePasarA(user, 'CLIENT')
        ? [{ label: texto.titulo, icon: texto.icono, dividerBefore: true, onPress: () => void cambiar() }]
        : []),
    ],
    [unreadTotal, user, texto, cambiar],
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
        component={DriverMainTabs}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
  )
}
