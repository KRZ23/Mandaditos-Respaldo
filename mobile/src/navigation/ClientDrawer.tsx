import React, { useEffect } from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { ModuleSwitchFAB } from '../components/ModuleSwitchFAB'
import { useOrderStore } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<ClientTabParamList>()

function CustomDrawerContent(props: any) {
  const { navigation } = props

  return (
    <View style={styles.drawerContainer}>
      <View style={styles.drawerItems}>
        {props.descriptors &&
          Object.entries(props.descriptors).map(([key, descriptor]: [string, any]) => {
            const route = descriptor.route
            const options = descriptor.options
            if (options.drawerItemStyle?.display === 'none') return null
            const isFocused = props.state.routeNames[props.state.index] === route.name
            return (
              <TouchableOpacity
                key={key}
                style={[styles.drawerItem, isFocused && styles.drawerItemActive]}
                onPress={() => navigation.navigate(route.name)}
              >
                {options.drawerIcon && options.drawerIcon({ color: isFocused ? Colors.primary : Colors.textSecondary, size: 22 })}
                <Text style={[styles.drawerLabel, isFocused && styles.drawerLabelActive]}>
                  {options.drawerLabel || route.name}
                </Text>
              </TouchableOpacity>
            )
          })}

        <View style={styles.drawerDivider} />

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => {
            navigation.dispatch(CommonActions.navigate({ name: 'CourierModule' }))
          }}
        >
          <Ionicons name="storefront-outline" size={22} color={Colors.success} />
          <Text style={[styles.drawerLabel, { color: Colors.success }]}>Courier</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

export const ClientDrawer = () => {
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

  return (
    <View style={{ flex: 1 }}>
      <Drawer.Navigator
        drawerContent={(props) => <CustomDrawerContent {...props} />}
        screenOptions={{
          headerShown: false,
          swipeEnabled: true,
          swipeEdgeWidth: 60,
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
      <ModuleSwitchFAB target="courier" />
    </View>
  )
}

const styles = StyleSheet.create({
  drawerContainer: {
    flex: 1,
  },
  drawerItems: {
    flex: 1,
    paddingTop: 60,
    paddingHorizontal: 12,
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 4,
  },
  drawerItemActive: {
    backgroundColor: Colors.surface,
  },
  drawerLabel: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  drawerLabelActive: {
    color: Colors.primary,
  },
  drawerDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
    marginHorizontal: 16,
  },
})
