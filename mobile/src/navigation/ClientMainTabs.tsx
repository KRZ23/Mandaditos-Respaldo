import React from 'react'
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
 */
export const ClientMainTabs = () => {
  const insets = useSafeAreaInsets()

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
          // Solo 3 tabs visibles, sin scroll del tab bar
          tabBarScrollEnabled: false,
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{ tabBarLabel: 'Pedir' }}
        />
        <Tab.Screen
          name="MyErrands"
          component={MyErrandsScreen}
          options={{ tabBarLabel: 'Mis Mandados' }}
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
