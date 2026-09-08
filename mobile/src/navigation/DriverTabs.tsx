import React from 'react'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { Ionicons } from '@expo/vector-icons'
import { HomeScreen } from '../screens/driver/HomeScreen'
import { ActiveDeliveryScreen } from '../screens/driver/ActiveDeliveryScreen'
import { EarningsScreen } from '../screens/driver/EarningsScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { useChatStore } from '../store/chatStore'
import { Colors } from '../theme/colors'
import { clay } from '../theme/claymorphism'
import type { DriverTabParamList } from '../types/navigation'

const Tab = createBottomTabNavigator<DriverTabParamList>()

export const DriverTabs = () => {
  const unreadTotal = useChatStore((s) =>
    Object.values(s.unreadByOrder).reduce((a, b) => a + b, 0),
  )

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textSecondary,
        tabBarStyle: clay.tabBar,
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Inicio',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="ActiveDelivery"
        component={ActiveDeliveryScreen}
        options={{
          tabBarLabel: 'Entrega',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bicycle-outline" size={size} color={color} />
          ),
          tabBarBadge: unreadTotal > 0 ? unreadTotal : undefined,
        }}
      />
      <Tab.Screen
        name="Earnings"
        component={EarningsScreen}
        options={{
          tabBarLabel: 'Ganancias',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          tabBarLabel: 'Perfil',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
      {/* Ciclo 60: pantalla oculta — se navega desde Home */}
      <Tab.Screen
        name="ShiftSubscription"
        component={ShiftSubscriptionScreen}
        options={{ tabBarButton: () => null }}
      />
    </Tab.Navigator>
  )
}
