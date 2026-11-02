import React, { useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions } from '@react-navigation/native'
import { ClientMainTabs } from './ClientMainTabs'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ModuleSwitchFAB } from '../components/ModuleSwitchFAB'
import { MAPS_ENABLED } from '../components/MapViewSafe'
import { useRutaActual } from './navigationRef'
import { useOrderStore } from '../store/orderStore'
import { useAuthStore } from '../store/authStore'
import { puedePasarA, useCambiarModo } from '../components/CambiarModoButton'
import { useErrandDraftStore } from '../store/errandDraftStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<ClientTabParamList>()

export const ClientDrawer = () => {
  const pasoMandado = useErrandDraftStore((st) => st.step)
  const armandoMandado = pasoMandado !== 'pickup' && pasoMandado !== 'delivery'
  // En el mapa el FAB lo dibuja el propio Home, apilado sobre el botón de
  // centrar: así sube y baja con la hoja en vez de taparle el botón de confirmar.
  const enMapa = useRutaActual() === 'Home' && MAPS_ENABLED
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  const { cambiar: pasarARepartidor, texto: textoRepartidor } = useCambiarModo('DRIVER')
  const { cambiar: pasarAComercio, texto: textoComercio } = useCambiarModo('MERCHANT')

  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

  const items = useMemo<DrawerItem[]>(
    () => [
      { route: 'Home', label: 'Pedir', icon: 'map-outline' },
      { route: 'MyErrands', label: 'Mis Mandados', icon: 'list-outline' },
      { route: 'Profile', label: 'Perfil', icon: 'person-outline' },
    ],
    [],
  )

  // Cuentas que también son repartidor o de un comercio: el mismo cambio de
  // modo que los botones del Perfil, a mano desde el menú. Solo ejecutan
  // `onPress`: no navegan, `RootNavigator` muestra el otro modo al cambiar
  // `user.role`.
  const itemsOtrosModos = useMemo<DrawerItem[]>(
    () => [
      ...(puedePasarA(user, 'DRIVER')
        ? [{ label: textoRepartidor.titulo, icon: textoRepartidor.icono, onPress: () => void pasarARepartidor() }]
        : []),
      ...(puedePasarA(user, 'MERCHANT')
        ? [{ label: textoComercio.titulo, icon: textoComercio.icono, onPress: () => void pasarAComercio() }]
        : []),
    ].map((item, i) => ({ ...item, dividerBefore: i === 0 })),
    [user, textoRepartidor, pasarARepartidor, textoComercio, pasarAComercio],
  )

  return (
    <View style={{ flex: 1 }}>
      <Drawer.Navigator
        drawerContent={(props) => (
          <AppDrawerContent
            navigation={props.navigation}
            state={props.state}
            items={[
              ...items,
              {
                label: 'Courier',
                icon: 'storefront-outline',
                dividerBefore: true,
                tint: Colors.success,
                onPress: () => {
                  props.navigation.dispatch(CommonActions.navigate({ name: 'CourierModule' }))
                },
              },
              ...itemsOtrosModos,
            ]}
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
          component={ClientMainTabs}
          options={{ drawerItemStyle: { display: 'none' } }}
        />
        <Drawer.Screen
          name="Tracking"
          component={TrackingScreen}
          options={{ drawerLabel: 'Seguimiento', drawerItemStyle: { display: 'none' } }}
        />
      </Drawer.Navigator>
      {/*
        Ciclo 77: con el mandado a medio armar, la hoja inferior ocupa la esquina
        del botón, que tapaba el aviso de cancelación (cláusula 5) y el botón de
        crear. Solo se muestra mientras se eligen recojo y entrega.
      */}
      {!armandoMandado && !enMapa && <ModuleSwitchFAB target="courier" />}
    </View>
  )
}
