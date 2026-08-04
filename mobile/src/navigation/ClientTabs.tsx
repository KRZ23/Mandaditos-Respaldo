import React, { useEffect } from 'react'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { Ionicons } from '@expo/vector-icons'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { useOrderStore } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { clay } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Tab = createBottomTabNavigator<ClientTabParamList>()

export const ClientTabs = () => {
  // Carga inicial de pedidos: el store arranca vacío y, sin esto, solo lo
  // llenaba "Mis Mandados" al enfocarse. Abrir la app con un mandado en curso
  // dejaba el seguimiento sin contenido hasta pasar por esa pestaña.
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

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
          tabBarLabel: 'Pedir',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="map-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="MyErrands"
        component={MyErrandsScreen}
        options={{
          tabBarLabel: 'Mis Mandados',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list-outline" size={size} color={color} />
          ),
        }}
      />
      {/*
        El seguimiento no es una pestaña, es a dónde te lleva tu mandado.
        Aparecer y desaparecer del menú según el estado del pedido movía el
        resto de los botones bajo el dedo; y como pestaña fija tampoco servía,
        porque la mayor parte del tiempo no hay nada que seguir.

        La ruta sigue registrada, sin botón: se entra sola cuando un repartidor
        acepta, y se vuelve desde la tarjeta en "Mis Mandados" o desde el aviso
        de mandado en curso que aparece en "Pedir".
      */}
      <Tab.Screen
        name="Tracking"
        component={TrackingScreen}
        options={{
          tabBarLabel: 'Seguimiento',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="locate-outline" size={size} color={color} />
          ),
          // Sin `tabBarBadge`: en un botón oculto no se ve. El contador de
          // mensajes va en el aviso de "Pedir" y en la tarjeta de "Mis
          // Mandados", que son las dos entradas al seguimiento.
          //
          // Hacen falta los dos. `tabBarButton` evita construir el botón, pero
          // `BottomTabItem` igual envuelve su resultado en un View con el
          // `flex: 1` del item: devolver null dejaba el contenedor vacío
          // quedándose con su cuarta parte del ancho, y los otros tres botones
          // apretados a la izquierda. `display: 'none'` lo saca del layout.
          tabBarButton: () => null,
          tabBarItemStyle: { display: 'none' },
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
    </Tab.Navigator>
  )
}
