/**
 * Ciclo 61: Navegación del repartidor — Drawer + tabs swipeables.
 *
 * Patrón idéntico al client: un DrawerNavigator con sidebar custom,
 * dentro un material-top-tabs con swipe horizontal.
 *
 * Sidebar: Inicio, Entrega, Ganancias, Turnos, Perfil, Cerrar sesión.
 * Tabs swipeables: Home, ActiveDelivery, Earnings.
 * Screens ocultos en drawer: ShiftSubscription, Profile.
 */

import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { createDrawerNavigator } from '@react-navigation/drawer'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { DriverMainTabs } from './DriverMainTabs'
import { ShiftSubscriptionScreen } from '../screens/driver/ShiftSubscriptionScreen'
import { ProfileScreen } from '../screens/driver/ProfileScreen'
import { useChatStore } from '../store/chatStore'
import { useAuthStore } from '../store/authStore'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { DriverDrawerParamList } from '../types/navigation'

const Drawer = createDrawerNavigator<DriverDrawerParamList>()

function CustomDrawerContent(props: any) {
  const { navigation } = props
  const insets = useSafeAreaInsets()
  const logout = useAuthStore((s) => s.logout)
  const unreadTotal = useChatStore((s) =>
    Object.values(s.unreadByOrder).reduce((a, b) => a + b, 0),
  )

  const goToTab = (tabName: string) => {
    navigation.navigate('Main', { screen: tabName })
    navigation.closeDrawer()
  }

  const goToScreen = (screenName: string) => {
    navigation.navigate(screenName)
    navigation.closeDrawer()
  }

  const handleLogout = () => {
    navigation.closeDrawer()
    logout()
  }

  return (
    <View style={styles.drawerContainer}>
      <View style={[styles.drawerItems, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={[styles.drawerItem, styles.drawerItemActive]}
          onPress={() => goToTab('Home')}
        >
          <Ionicons name="map-outline" size={22} color={Colors.primary} />
          <Text style={[styles.drawerLabel, styles.drawerLabelActive]}>Inicio</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('ActiveDelivery')}
        >
          <Ionicons name="bicycle-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Entrega</Text>
          {unreadTotal > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadTotal}</Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToTab('Earnings')}
        >
          <Ionicons name="wallet-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Ganancias</Text>
        </TouchableOpacity>

        <View style={styles.drawerDivider} />

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToScreen('ShiftSubscription')}
        >
          <Ionicons name="time-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Turnos</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={() => goToScreen('Profile')}
        >
          <Ionicons name="person-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.drawerLabel}>Perfil</Text>
        </TouchableOpacity>

        <View style={styles.drawerDivider} />

        <TouchableOpacity
          style={styles.drawerItem}
          onPress={handleLogout}
        >
          <Ionicons name="log-out-outline" size={22} color={Colors.error} />
          <Text style={[styles.drawerLabel, { color: Colors.error }]}>Cerrar sesión</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

export const DriverTabs = () => {
  return (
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
        component={DriverMainTabs}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
      <Drawer.Screen
        name="ShiftSubscription"
        component={ShiftSubscriptionScreen}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
      <Drawer.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ drawerItemStyle: { display: 'none' } }}
      />
    </Drawer.Navigator>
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
  badge: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginLeft: 'auto',
  },
  badgeText: {
    color: Colors.surface,
    fontSize: 11,
    fontWeight: '700',
  },
})
