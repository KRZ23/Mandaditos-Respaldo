import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { Colors } from '../theme/colors'
import type { ClientScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<ClientScreensParamList>()

/**
 * Tres pantallas en un pager swipeable.
 * Vive DENTRO del DrawerNavigator — el drawer abre con hamburger o swipe
 * desde el borde izquierdo, el pager maneja el swipe horizontal en el centro.
 *
 * El swipe del tab se deshabilita en Home porque el mapa captura el gesture
 * horizontal (pan) y conflicta con el pager. En las otras pantallas sí se
 * puede swipear.
 */
export const ClientMainTabs = () => {
  const insets = useSafeAreaInsets()
  const [activeTab, setActiveTab] = useState<string>('Home')

  return (
    <View style={styles.container}>
      <Tab.Navigator
        pagerStyle={styles.pager}
        screenOptions={{
          tabBarStyle: styles.tabBar,
          tabBarActiveTintColor: Colors.primary,
          tabBarInactiveTintColor: Colors.textSecondary,
          tabBarLabelStyle: styles.tabLabel,
          tabBarIndicatorStyle: styles.indicator,
          tabBarScrollEnabled: false,
          swipeEnabled: activeTab !== 'Home',
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{ tabBarLabel: 'Pedir' }}
          listeners={{
            focus: () => setActiveTab('Home'),
          }}
        />
        <Tab.Screen
          name="MyErrands"
          component={MyErrandsScreen}
          options={{ tabBarLabel: 'Mis Mandados' }}
          listeners={{
            focus: () => setActiveTab('MyErrands'),
          }}
        />
        <Tab.Screen
          name="Profile"
          component={ProfileScreen}
          options={{ tabBarLabel: 'Perfil' }}
          listeners={{
            focus: () => setActiveTab('Profile'),
          }}
        />
      </Tab.Navigator>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
  tabBar: {
    backgroundColor: Colors.surface,
    elevation: 0,
    shadowOpacity: 0,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tabLabel: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 14,
    fontWeight: '700',
    textTransform: 'none',
  },
  indicator: {
    backgroundColor: Colors.primary,
    height: 3,
    borderRadius: 2,
  },
})
