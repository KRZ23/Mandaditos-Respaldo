import React from 'react'
import { View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { HomeScreen } from '../screens/driver/HomeScreen'
import { ActiveDeliveryScreen } from '../screens/driver/ActiveDeliveryScreen'
import { EarningsScreen } from '../screens/driver/EarningsScreen'
import { HistoryScreen } from '../screens/driver/HistoryScreen'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { hiddenTabBar, pagerStyles } from './pagerConfig'
import type { DriverScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<DriverScreensParamList>()

/**
 * Las cinco pantallas del repartidor en un pager swipeable, sin barra de tabs.
 * Vive dentro del drawer, igual que cliente y admin.
 *
 * 2026-11-09: sin deslizar entre pantallas. Arrastrar hacia un lado saltaba
 * a otra sección sin querer (al mover el mapa, al tocar una tarjeta); se navega
 * solo con el menú lateral. Las cinco pantallas tienen la cabecera con la
 * hamburguesa —también "Entrega" sin pedido activo, que antes no la tenía y
 * dejaba al repartidor encerrado—, así que nadie queda sin salida.
 *
 * 2026-11-12: el deslizar vuelve, pero solo donde no estorba: Ganancias,
 * Historial, Turnos y Perfil. Inicio (tarjetas que se tocan y arrastran) y
 * Entrega (mapa y el riel de deslizar para avanzar) siguen sin él: ahí un gesto
 * lateral es casi siempre otra cosa. Se puede llegar deslizando a Entrega
 * desde Ganancias, y se sale con la hamburguesa, como antes.
 */
const SIN_SWIPE = { swipeEnabled: false }

export const DriverMainTabs = () => (
  <View style={pagerStyles.container}>
    <Tab.Navigator tabBar={hiddenTabBar} pagerStyle={pagerStyles.pager} screenOptions={{ swipeEnabled: true }}>
      <Tab.Screen name="Home" component={HomeScreen} options={SIN_SWIPE} />
      <Tab.Screen name="ActiveDelivery" component={ActiveDeliveryScreen} options={SIN_SWIPE} />
      <Tab.Screen name="Earnings" component={EarningsScreen} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="ShiftSubscription" component={ShiftSubscriptionScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  </View>
)
