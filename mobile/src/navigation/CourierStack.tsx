import React, { useEffect } from 'react'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { Colors } from '../theme/colors'
import { CourierDeliveryScreen } from '../screens/courier/CourierDeliveryScreen'
import { CourierHomeScreen } from '../screens/courier/CourierHomeScreen'
import { ComerciosScreen } from '../screens/courier/ComerciosScreen'
import { CourierOrdersScreen } from '../screens/courier/CourierOrdersScreen'
import { PromotionsScreen } from '../screens/courier/PromotionsScreen'
import { CategoryScreen } from '../screens/courier/CategoryScreen'
import { MerchantScreen } from '../screens/courier/MerchantScreen'
import { ProductScreen } from '../screens/courier/ProductScreen'
import { CartScreen } from '../screens/courier/CartScreen'
import { CheckoutScreen } from '../screens/courier/CheckoutScreen'
import { OrderSuccessScreen } from '../screens/courier/OrderSuccessScreen'
import { CourierTrackingScreen } from '../screens/courier/CourierTrackingScreen'
import { CourierPaymentScreen } from '../screens/courier/CourierPaymentScreen'
import { ProfileScreen } from '../screens/client/ProfileScreen'
import { useCourierStore } from '../store/courierStore'
import { useDeviceLocation } from '../hooks/useDeviceLocation'
import type { CourierStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<CourierStackParamList>()

export const CourierStack = () => {
  const { location } = useDeviceLocation()
  const preload = useCourierStore((s) => s.preload)

  // Precarga comercios + pedidos al entrar a Courier.
  useEffect(() => {
    if (location) preload(location.latitude, location.longitude)
  }, [location, preload])

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.background },
        // Solo la flecha: el título de la pantalla anterior salía como su
        // nombre interno ("CourierHome") junto al botón de volver.
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="CourierHome" component={CourierHomeScreen} />
      <Stack.Screen
        name="Comercios"
        component={ComerciosScreen}
        options={{ headerShown: true, title: 'Comercios', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="CourierOrders"
        component={CourierOrdersScreen}
        options={{ headerShown: true, title: 'Mis pedidos', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Promotions"
        component={PromotionsScreen}
        options={{ headerShown: true, title: 'Promociones', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Category"
        component={CategoryScreen}
        options={{ headerShown: true, title: '', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Merchant"
        component={MerchantScreen}
        options={{ headerShown: true, title: '', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Product"
        component={ProductScreen}
        options={{ headerShown: true, title: '', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Cart"
        component={CartScreen}
        options={{ headerShown: true, title: 'Carrito', headerTintColor: Colors.primary }}
      />
      <Stack.Screen name="CourierDelivery" component={CourierDeliveryScreen} />
      <Stack.Screen
        name="Checkout"
        component={CheckoutScreen}
        options={{ headerShown: true, title: 'Pago', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="OrderSuccess"
        component={OrderSuccessScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="CourierPayment"
        component={CourierPaymentScreen}
        options={{ headerShown: true, title: 'Pagar pedido', headerTintColor: Colors.primary }}
      />
      <Stack.Screen
        name="Profile"
        component={ProfileScreen}
        // Trae su propia cabecera (con el menú), igual que en Mandados.
      />
      <Stack.Screen
        name="CourierTracking"
        component={CourierTrackingScreen}
        options={{ headerShown: true, title: 'Seguimiento', headerTintColor: Colors.primary }}
      />
    </Stack.Navigator>
  )
}
