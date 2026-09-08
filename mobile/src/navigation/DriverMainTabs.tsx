import React from 'react'
import { StyleSheet, View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { HomeScreen } from '../screens/driver/HomeScreen'
import { ActiveDeliveryScreen } from '../screens/driver/ActiveDeliveryScreen'
import { EarningsScreen } from '../screens/driver/EarningsScreen'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { Colors } from '../theme/colors'
import type { DriverScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<DriverScreensParamList>()

/**
 * Cinco pantallas swipeables del repartidor.
 * Vive DENTRO del DrawerNavigator — el drawer abre con hamburger o swipe
 * desde el borde izquierdo, el pager maneja el swipe horizontal en el centro.
 * tabBarScrollEnabled porque 5 tabs no caben fijos.
 */
export const DriverMainTabs = () => {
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
          tabBarScrollEnabled: true,
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{ tabBarLabel: 'Inicio' }}
        />
        <Tab.Screen
          name="ActiveDelivery"
          component={ActiveDeliveryScreen}
          options={{ tabBarLabel: 'Entrega' }}
        />
        <Tab.Screen
          name="Earnings"
          component={EarningsScreen}
          options={{ tabBarLabel: 'Ganancias' }}
        />
        <Tab.Screen
          name="ShiftSubscription"
          component={ShiftSubscriptionScreen}
          options={{ tabBarLabel: 'Turnos' }}
        />
        <Tab.Screen
          name="Profile"
          component={ProfileScreen}
          options={{ tabBarLabel: 'Perfil' }}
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
