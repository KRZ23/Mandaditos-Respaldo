import React, { useEffect } from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { ClientMainTabs } from './ClientMainTabs'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ModuleSwitchFAB } from '../components/ModuleSwitchFAB'
import { useOrderStore } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<ClientTabParamList>()

function CustomDrawerContent(props: any) {
  const { navigation } = props
  const insets = useSafeAreaInsets()

  // Navega a las tabs usando los nombres de ruta que el drawer conoce.
  const goToTab = (tabName: string) => {
    // Primero navega al screen principal del drawer (las tabs), luego
    // el screen de tabs recibe la ruta como parámetro.
    navigation.navigate('Main', { screen: tabName })
    navigation.closeDrawer()
  }

  return (
    <View style={styles.drawerContainer}>
      <View style={[styles.drawerItems, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={[styles.drawerItem, styles.drawerItemActive]}
          onPress={() => goToTab('Home')}
        >
          <Ionicons name="map-outline" size={22} color={Colors.primary} />
          <Text style={[styles.drawerLabel, styles.drawerLabelActive]}>Pedir</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('MyErrands')}
        >
          <Ionicons name="list-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Mis Mandados</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Profile')}
        >
          <Ionicons name="person-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Perfil</Text>
        </TouchableOpacity>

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
          drawerActiveTintColor: Colors.primary,
          drawerInactiveTintColor: Colors.textSecondary,
          drawerActiveBackgroundColor: Colors.surface,
          drawerLabelStyle: {
            ...typography.bodyBold,
          },
        }}
      >
        <Drawer.Screen
          name="Main"
          component={ClientMainTabs}
          options={{ drawerItemStyle: { display: 'none' } }}
        />
        <Drawer.Screen
          name="Tracking"
          component={TrackingScreen}
          options={{
            drawerLabel: 'Seguimiento',
            drawerItemStyle: { display: 'none' },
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
