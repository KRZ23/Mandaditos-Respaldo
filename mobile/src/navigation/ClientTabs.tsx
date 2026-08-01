import React, { useEffect, useState } from 'react'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { Ionicons } from '@expo/vector-icons'
import { HomeScreen } from '../screens/client/HomeScreen'
import { MyErrandsScreen } from '../screens/client/MyErrandsScreen'
import { TrackingScreen } from '../screens/client/TrackingScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { useChatStore } from '../store/chatStore'
import { useOrderStore, selectHasTrackableOrder } from '../store/orderStore'
import { Colors } from '../theme/colors'
import { clay } from '../theme/claymorphism'
import type { ClientTabParamList } from '../types/navigation'

const Tab = createBottomTabNavigator<ClientTabParamList>()

export const ClientTabs = () => {
  // Primitivo (número), no objeto nuevo por render: sin useShallow (ver R2
  // en HomeScreen del driver, que causó bucle de renders).
  const unreadTotal = useChatStore((s) =>
    Object.values(s.unreadByOrder).reduce((a, b) => a + b, 0),
  )

  // Estilo inDrive: el seguimiento no es un destino permanente. Mientras el
  // pedido busca repartidor no hay nada en vivo que mostrar, así que la
  // pestaña solo aparece cuando alguien aceptó. La ruta sigue registrada: se
  // entra desde "Mis Mandados" para ver el estado o cancelar.
  const hasTrackable = useOrderStore(selectHasTrackableOrder)

  // Carga inicial de pedidos. Sin esto el store arranca vacío y solo lo llenaba
  // "Mis Mandados" al enfocarse: al abrir la app con un mandado en curso, la
  // pestaña de Seguimiento no aparecía —y si se entraba por otra vía, quedaba
  // sin contenido— hasta pasar por la otra pestaña.
  // El tab se oculta en cuanto no hay nada que seguir, pero si el usuario está
  // parado dentro —por ejemplo al confirmar la entrega, que deja el pedido en
  // COMPLETED_CONFIRMED— desaparecería bajo sus pies. Se mantiene mientras la
  // pantalla esté abierta y se va al salir de ella.
  const [trackingFocused, setTrackingFocused] = useState(false)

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
      <Tab.Screen
        name="Tracking"
        component={TrackingScreen}
        options={{
          tabBarLabel: 'Seguimiento',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="locate-outline" size={size} color={color} />
          ),
          tabBarBadge: unreadTotal > 0 ? unreadTotal : undefined,
          // `tabBarButton: () => null` esconde el botón sin desregistrar la
          // ruta, que se sigue necesitando para navegar desde la lista.
          ...(hasTrackable || trackingFocused ? {} : { tabBarButton: () => null }),
        }}
        listeners={{
          focus: () => setTrackingFocused(true),
          blur: () => setTrackingFocused(false),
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
