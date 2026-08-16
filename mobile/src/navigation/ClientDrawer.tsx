import React, { useEffect } from 'react'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { Ionicons } from '@expo/vector-icons'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { useOrderStore } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<ClientTabParamList>()

export const ClientDrawer = () => {
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

  return (
    <Drawer.Navigator
      screenOptions={{
        headerShown: false,
        drawerActiveTintColor: Colors.primary,
        drawerInactiveTintColor: Colors.textSecondary,
        drawerActiveBackgroundColor: Colors.surface,
        drawerLabelStyle: {
          ...typography.bodyBold,
        },
      }}
    >
      <Drawer.Screen
        name="Home"
        component={HomeScreen}
        options={{
          drawerLabel: 'Pedir',
          drawerIcon: ({ color, size }) => (
            <Ionicons name="map-outline" size={size} color={color} />
          ),
        }}
      />
      <Drawer.Screen
        name="MyErrands"
        component={MyErrandsScreen}
        options={{
          drawerLabel: 'Mis Mandados',
          drawerIcon: ({ color, size }) => (
            <Ionicons name="list-outline" size={size} color={color} />
          ),
        }}
      />
      <Drawer.Screen
        name="Tracking"
        component={TrackingScreen}
        options={{
          drawerLabel: 'Seguimiento',
          drawerItemStyle: { display: 'none' },
        }}
      />
      <Drawer.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          drawerLabel: 'Perfil',
          drawerIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
    </Drawer.Navigator>
  )
}
