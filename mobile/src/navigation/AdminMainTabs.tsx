import React from 'react'
import { View } from 'react-native'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { ResumenScreen } from '../screens/admin/ResumenScreen'
import { FinanzasScreen } from '../screens/admin/FinanzasScreen'
import { MandadosScreen } from '../screens/admin/MandadosScreen'
import { PersonasScreen } from '../screens/admin/PersonasScreen'
import { DocumentosScreen } from '../screens/admin/DocumentosScreen'
import { DriverShiftsScreen } from '../screens/admin/DriverShiftsScreen'
import { MerchantsScreen } from '../screens/admin/MerchantsScreen'
import { ReportesScreen } from '../screens/admin/ReportesScreen'
import { ReembolsosScreen } from '../screens/admin/ReembolsosScreen'
import { AjustesScreen } from '../screens/admin/AjustesScreen'
import { hiddenTabBar, pagerStyles } from './pagerConfig'
import type { AdminScreensParamList } from '../types/navigation'

const Tab = createMaterialTopTabNavigator<AdminScreensParamList>()

/**
 * Las pantallas del panel admin en un pager swipeable, sin barra de tabs.
 * Ninguna pinta mapa, así que el swipe queda activo en todas.
 */
export const AdminMainTabs = () => (
  <View style={pagerStyles.container}>
    <Tab.Navigator tabBar={hiddenTabBar} pagerStyle={pagerStyles.pager}>
      <Tab.Screen name="Resumen" component={ResumenScreen} />
      <Tab.Screen name="Finanzas" component={FinanzasScreen} />
      <Tab.Screen name="Mandados" component={MandadosScreen} />
      <Tab.Screen name="Personas" component={PersonasScreen} />
      <Tab.Screen name="Documentos" component={DocumentosScreen} />
      <Tab.Screen name="Turnos" component={DriverShiftsScreen} />
      <Tab.Screen name="Comercios" component={MerchantsScreen} />
      <Tab.Screen name="Reportes" component={ReportesScreen} />
      <Tab.Screen name="Reembolsos" component={ReembolsosScreen} />
      <Tab.Screen name="Ajustes" component={AjustesScreen} />
    </Tab.Navigator>
  </View>
)
