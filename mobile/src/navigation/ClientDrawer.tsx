import React, { useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions } from '@react-navigation/native'
import { ClientMainTabs } from './ClientMainTabs'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { useOrderStore } from '../store/orderStore'
import { useAuthStore } from '../store/authStore'
import { useFuncionesStore } from '../store/funcionesStore'
import { puedePasarA, useCambiarModo } from '../components/CambiarModoButton'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<ClientTabParamList>()

/** Una lista de pedidos más nueva que esto no se vuelve a pedir al montar. */
const ORDERS_FRESH_MS = 30_000

export const ClientDrawer = () => {
  // Sin botón flotante de Courier en Mandados: el acceso es la tarjeta
  // "¿Buscas restaurantes o tiendas?" del mapa. Un segundo botón encima de cada
  // pantalla mezclaba los dos módulos y tapaba contenido.
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  // Con Courier apagado desde Ajustes del admin, el menú no ofrece el selector.
  const courierEnabled = useFuncionesStore((s) => s.courierEnabled)
  const { cambiar: pasarARepartidor, texto: textoRepartidor } = useCambiarModo('DRIVER')
  const { cambiar: pasarAComercio, texto: textoComercio } = useCambiarModo('MERCHANT')

  useEffect(() => {
    // Recién salido de la pantalla de carga, la lista ya está: pedirla otra
    // vez sería cargar dos veces lo mismo al entrar.
    const cargadaHace = Date.now() - (useOrderStore.getState().ordersFetchedAt ?? 0)
    if (cargadaHace < ORDERS_FRESH_MS) return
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
            items={[...items, ...itemsOtrosModos]}
            onLogout={logout}
            // 2026-11-09: Mandados y Courier como selector arriba, no como ítem.
            modulo={
              courierEnabled
                ? {
                    actual: 'mandados',
                    irAMandados: () => {},
                    irACourier: () => props.navigation.dispatch(CommonActions.navigate({ name: 'CourierModule' })),
                  }
                : undefined
            }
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
    </View>
  )
}
