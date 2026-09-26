import React from 'react'
import { View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { HomeScreen } from '../screens/driver/HomeScreen'
import { ActiveDeliveryScreen } from '../screens/driver/ActiveDeliveryScreen'
import { EarningsScreen } from '../screens/driver/EarningsScreen'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { hiddenTabBar, pagerStyles } from './pagerConfig'
import type { DriverScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<DriverScreensParamList>()

/**
 * Las cinco pantallas del repartidor en un pager swipeable, sin barra de tabs.
 * Vive dentro del drawer, igual que cliente y admin.
 *
 * Acá no hay guarda de swipe: ninguna de estas pantallas pinta un mapa a
 * pantalla completa. Inicio es una lista de mandados y en Entrega el mapa es
 * una tarjeta de 240 px; el mapa expandido vive en un `Modal`, por encima del
 * pager, así que el gesto horizontal del pager nunca compite con él.
 *
 * Desactivarlo en Inicio y Entrega dejaba al repartidor encerrado: sin gesto
 * para salir y, cuando no hay pedido activo, sin cabecera con hamburguesa.
 */
export const DriverMainTabs = () => (
  <View style={pagerStyles.container}>
    <Tab.Navigator tabBar={hiddenTabBar} pagerStyle={pagerStyles.pager}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="ActiveDelivery" component={ActiveDeliveryScreen} />
      <Tab.Screen name="Earnings" component={EarningsScreen} />
      <Tab.Screen name="ShiftSubscription" component={ShiftSubscriptionScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  </View>
)
