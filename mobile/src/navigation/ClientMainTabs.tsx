import React, { useEffect, useState, useCallback } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Modal, Pressable } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, CommonActions } from '@react-navigation/native'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { useOrderStore } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { typography, clayShadow } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<ClientTabParamList>()

/** Menú lateral deslizante con opciones de módulo. */
function DrawerMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()

  const handleCourier = useCallback(() => {
    onClose()
    setTimeout(() => {
      navigation.dispatch(CommonActions.navigate({ name: 'CourierModule' }))
    }, 150)
  }, [navigation, onClose])

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={drawerStyles.overlay} onPress={onClose}>
        <Pressable style={[drawerStyles.panel, { paddingTop: insets.top + 16 }]} onPress={(e) => e.stopPropagation()}>
          <Text style={drawerStyles.sectionTitle}>Módulos</Text>

          <TouchableOpacity style={drawerStyles.item} onPress={handleCourier}>
            <View style={[drawerStyles.iconCircle, { backgroundColor: Colors.success + '18' }]}>
              <Ionicons name="storefront-outline" size={22} color={Colors.success} />
            </View>
            <View style={drawerStyles.itemText}>
              <Text style={drawerStyles.itemLabel}>Courier</Text>
              <Text style={drawerStyles.itemSub}>Tiendas, restaurantes y pedidos</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>

          <View style={drawerStyles.divider} />

          <TouchableOpacity style={drawerStyles.item} onPress={onClose}>
            <View style={[drawerStyles.iconCircle, { backgroundColor: Colors.primary + '18' }]}>
              <Ionicons name="map-outline" size={22} color={Colors.primary} />
            </View>
            <View style={drawerStyles.itemText}>
              <Text style={drawerStyles.itemLabel}>Mandados</Text>
              <Text style={drawerStyles.itemSub}>Encargos y recados</Text>
            </View>
            <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** Botón hamburguesa que abre el menú lateral. */
function MenuButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.menuButton} onPress={onPress}>
      <Ionicons name="menu" size={24} color={Colors.textPrimary} />
    </TouchableOpacity>
  )
}

/**
 * Tabs horizontales con swipe para navegar entre las 3 pantallas principales.
 * El botón hamburguesa abre un menú lateral para cambiar a Courier.
 */
export const ClientMainTabs = () => {
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const insets = useSafeAreaInsets()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

  return (
    <View style={{ flex: 1 }}>
      <Tab.Navigator
        screenOptions={{
          swipeEnabled: true,
          tabBarActiveTintColor: Colors.primary,
          tabBarInactiveTintColor: Colors.textSecondary,
          tabBarStyle: {
            backgroundColor: Colors.surface,
            elevation: 0,
            shadowOpacity: 0,
            borderBottomWidth: 0,
            paddingTop: insets.top,
          },
          tabBarIndicatorStyle: {
            backgroundColor: Colors.primary,
            height: 3,
            borderRadius: 2,
          },
          tabBarLabelStyle: {
            ...typography.bodyBold,
            textTransform: 'none',
          },
          tabBarShowLabel: true,
          lazy: false,
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{
            tabBarLabel: 'Pedir',
            tabBarIcon: ({ color }) => (
              <Ionicons name="map-outline" size={20} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="MyErrands"
          component={MyErrandsScreen}
          options={{
            tabBarLabel: 'Mis Mandados',
            tabBarIcon: ({ color }) => (
              <Ionicons name="list-outline" size={20} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="Tracking"
          component={HomeScreen}
          options={{
            tabBarLabel: () => null,
            tabBarIcon: () => <View />,
            tabBarItemStyle: { display: 'none' },
          }}
        />
        <Tab.Screen
          name="Profile"
          component={ProfileScreen}
          options={{
            tabBarLabel: 'Perfil',
            tabBarIcon: ({ color }) => (
              <Ionicons name="person-outline" size={20} color={color} />
            ),
          }}
        />
      </Tab.Navigator>

      {/* FAB hamburguesa flotante — visible desde cualquier tab */}
      <MenuButton onPress={() => setMenuOpen(true)} />

      <DrawerMenu visible={menuOpen} onClose={() => setMenuOpen(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  menuButton: {
    position: 'absolute',
    top: 0,
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
})

const drawerStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'flex-start',
  },
  panel: {
    width: 280,
    backgroundColor: Colors.surface,
    borderBottomRightRadius: 20,
    paddingBottom: 24,
    ...clayShadow,
  },
  sectionTitle: {
    ...typography.small,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: Colors.textDisabled,
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    flex: 1,
  },
  itemLabel: {
    ...typography.bodyBold,
  },
  itemSub: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 8,
    marginHorizontal: 20,
  },
})
