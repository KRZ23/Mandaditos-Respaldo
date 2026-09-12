import React from 'react'
import { StyleSheet, View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { ResumenScreen } from '../screens/admin/ResumenScreen'
import { MandadosScreen } from '../screens/admin/MandadosScreen'
import { PersonasScreen } from '../screens/admin/PersonasScreen'
import { DocumentosScreen } from '../screens/admin/DocumentosScreen'
import { DriverShiftsScreen } from '../screens/admin/DriverShiftsScreen'
import { MerchantsScreen } from '../screens/admin/MerchantsScreen'
import { Colors } from '../theme/colors'
import type { AdminScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<AdminScreensParamList>()

/**
 * Seis pantallas swipeables del panel admin.
 * Vive DENTRO del DrawerNavigator — el drawer abre con hamburger o swipe
 * desde el borde izquierdo, el pager maneja el swipe horizontal en el centro.
 * tabBarScrollEnabled porque 6 tabs no caben fijos.
 */
export const AdminMainTabs = () => {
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
          name="Resumen"
          component={ResumenScreen}
          options={{ tabBarLabel: 'Resumen' }}
        />
        <Tab.Screen
          name="Mandados"
          component={MandadosScreen}
          options={{ tabBarLabel: 'Mandados' }}
        />
        <Tab.Screen
          name="Personas"
          component={PersonasScreen}
          options={{ tabBarLabel: 'Personas' }}
        />
        <Tab.Screen
          name="Documentos"
          component={DocumentosScreen}
          options={{ tabBarLabel: 'Documentos' }}
        />
        <Tab.Screen
          name="Turnos"
          component={DriverShiftsScreen}
          options={{ tabBarLabel: 'Turnos' }}
        />
        <Tab.Screen
          name="Comercios"
          component={MerchantsScreen}
          options={{ tabBarLabel: 'Comercios' }}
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
