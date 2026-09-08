import React from 'react'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { Ionicons } from '@expo/vector-icons'
import { ResumenScreen } from '../screens/admin/ResumenScreen'
import { MandadosScreen } from '../screens/admin/MandadosScreen'
import { PersonasScreen } from '../screens/admin/PersonasScreen'
import { DocumentosScreen } from '../screens/admin/DocumentosScreen'
import { DriverShiftsScreen } from '../screens/admin/DriverShiftsScreen'
import { Colors } from '../theme/colors'
import { clay } from '../theme/claymorphism'
import type { AdminTabParamList } from '../types/navigation'

const Tab = createBottomTabNavigator<AdminTabParamList>()

/**
 * El panel de administración (ciclo 39).
 *
 * Hasta acá, un `PLATFORM_ADMIN` que iniciaba sesión caía en el `else` de
 * `RootNavigator` y veía la app de CLIENTE: un mapa vacío pidiéndole que creara
 * un mandado, porque `/orders` filtra por `client_id` y él no tiene ninguno.
 *
 * Cuatro pestañas en el orden en que se usan: mirar cómo va, atender lo que
 * está atascado, decidir sobre personas, y revisar papeles.
 */
export const AdminTabs = () => (
  <Tab.Navigator
    screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: Colors.primary,
      tabBarInactiveTintColor: Colors.textSecondary,
      tabBarStyle: clay.tabBar,
    }}
  >
    <Tab.Screen
      name="Resumen"
      component={ResumenScreen}
      options={{
        tabBarLabel: 'Resumen',
        tabBarIcon: ({ color, size }) => <Ionicons name="stats-chart-outline" size={size} color={color} />,
      }}
    />
    <Tab.Screen
      name="Mandados"
      component={MandadosScreen}
      options={{
        tabBarLabel: 'Mandados',
        tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" size={size} color={color} />,
      }}
    />
    <Tab.Screen
      name="Personas"
      component={PersonasScreen}
      options={{
        tabBarLabel: 'Personas',
        tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
      }}
    />
    <Tab.Screen
      name="Documentos"
      component={DocumentosScreen}
      options={{
        tabBarLabel: 'Documentos',
        tabBarIcon: ({ color, size }) => (
          <Ionicons name="document-text-outline" size={size} color={color} />
        ),
      }}
    />
    <Tab.Screen
      name="Turnos"
      component={DriverShiftsScreen}
      options={{
        tabBarLabel: 'Turnos',
        tabBarIcon: ({ color, size }) => (
          <Ionicons name="time-outline" size={size} color={color} />
        ),
      }}
    />
  </Tab.Navigator>
)
