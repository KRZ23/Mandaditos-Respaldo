/**
 * Módulo Courier — drawer sidebar sobre el stack de pantallas.
 *
 * El stack no tenía menú: el botón de hamburguesa de la portada saltaba
 * directo a Mandados. Mismo icono que en el resto de la app, otro
 * comportamiento, y sin forma de ver quién sos ni de cerrar sesión desde acá.
 */

import React, { useMemo } from 'react'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { CourierAvisoSheet } from '../components/CourierAvisoSheet'
import { CourierStack } from './CourierStack'
import { AppDrawerContent, type DrawerItem } from './AppDrawerContent'
import { useAuthStore } from '../store/authStore'
import { puedePasarA, useCambiarModo } from '../components/CambiarModoButton'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'

const Drawer = createDrawerNavigator()

export const CourierDrawer = () => {
  const rootNavigation = useNavigation<any>()
  const logout = useAuthStore((s) => s.logout)
  const user = useAuthStore((s) => s.user)
  const { cambiar: pasarARepartidor, texto: textoRepartidor } = useCambiarModo('DRIVER')
  const { cambiar: pasarAComercio, texto: textoComercio } = useCambiarModo('MERCHANT')

  // Mismo cambio de modo que en el menú de Mandados: sin esto quien está en el
  // marketplace tenía que volver primero a "Mandados" para poder cambiar.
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

  const items = useMemo<DrawerItem[]>(
    () => [
      { route: 'CourierHome', label: 'Inicio', icon: 'home-outline' },
      { route: 'Comercios', label: 'Comercios', icon: 'storefront-outline' },
      { route: 'Promotions', label: 'Promociones', icon: 'pricetags-outline' },
      { route: 'CourierOrders', label: 'Mis pedidos', icon: 'receipt-outline' },
      { route: 'Cart', label: 'Carrito', icon: 'cart-outline' },
      // La cuenta es una sola para Mandados y Courier: el mismo Perfil, y es
      // el único lugar donde se cambian la foto y los datos.
      { route: 'Profile', label: 'Perfil', icon: 'person-outline' },
    ],
    [],
  )

  return (
    <>
    <Drawer.Navigator
      drawerContent={(props) => (
        <AppDrawerContent
          navigation={props.navigation}
          state={props.state}
          items={[...items, ...itemsOtrosModos]}
          onLogout={logout}
          // 2026-11-09: el mismo selector que en Mandados, con Courier marcado.
          modulo={{
            actual: 'courier',
            irAMandados: () => props.navigation.dispatch(CommonActions.navigate({ name: 'ClientTabs' })),
            irACourier: () => {},
          }}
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
        component={CourierStack}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
    {/* 2026-11-09: Courier solo tiene comercios aliados. Si el que busca no
        está, la salida es pedir por su cuenta y mandar a recoger. */}
    <CourierAvisoSheet
      onPedirMandado={() => rootNavigation.navigate('ClientTabs', { screen: 'Main', params: { screen: 'Home' } })}
    />
    </>
  )
}
