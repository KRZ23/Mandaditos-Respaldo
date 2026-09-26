import React from 'react'
import { View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { hiddenTabBar, pagerStyles, usePagerSwipeGuard } from './pagerConfig'
import type { ClientScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<ClientScreensParamList>()

/** Home pinta el mapa a pantalla completa y se queda con el gesto horizontal. */
const RUTAS_CON_MAPA = ['Home']

/**
 * Las tres pantallas del cliente en un pager swipeable, sin barra de tabs.
 * Vive dentro del drawer: el sidebar navega, el `AppHeader` de cada pantalla
 * abre el menú y dice dónde estás.
 */
export const ClientMainTabs = () => {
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
          name="MyErrands"
          component={MyErrandsScreen}
          listeners={listenersFor('MyErrands')}
        />
        <Tab.Screen name="Profile" component={ProfileScreen} listeners={listenersFor('Profile')} />
      </Tab.Navigator>
    </View>
  )
}
