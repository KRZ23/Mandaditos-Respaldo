import React from 'react'
import { View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { HomeScreen } from '../screens/driver/HomeScreen'
import { ActiveDeliveryScreen } from '../screens/driver/ActiveDeliveryScreen'
import { EarningsScreen } from '../screens/driver/EarningsScreen'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { hiddenTabBar, pagerStyles, usePagerSwipeGuard } from './pagerConfig'
import type { DriverScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<DriverScreensParamList>()

/** Inicio y Entrega muestran mapa; el mapa se queda con el gesto horizontal. */
const RUTAS_CON_MAPA = ['Home', 'ActiveDelivery']

/**
 * Las cinco pantallas del repartidor en un pager swipeable, sin barra de tabs.
 * Vive dentro del drawer, igual que cliente y admin.
 */
export const DriverMainTabs = () => {
  const { swipeEnabled, listenersFor } = usePagerSwipeGuard(RUTAS_CON_MAPA, 'Home')

  return (
    <View style={pagerStyles.container}>
      <Tab.Navigator
        tabBar={hiddenTabBar}
        pagerStyle={pagerStyles.pager}
        screenOptions={{ swipeEnabled }}
      >
        <Tab.Screen name="Home" component={HomeScreen} listeners={listenersFor('Home')} />
        <Tab.Screen
          name="ActiveDelivery"
          component={ActiveDeliveryScreen}
          listeners={listenersFor('ActiveDelivery')}
        />
        <Tab.Screen
          name="Earnings"
          component={EarningsScreen}
          listeners={listenersFor('Earnings')}
        />
        <Tab.Screen
          name="ShiftSubscription"
          component={ShiftSubscriptionScreen}
          listeners={listenersFor('ShiftSubscription')}
        />
        <Tab.Screen name="Profile" component={ProfileScreen} listeners={listenersFor('Profile')} />
      </Tab.Navigator>
    </View>
  )
}
