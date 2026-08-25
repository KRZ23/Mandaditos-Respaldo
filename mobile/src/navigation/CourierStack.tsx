import React from 'react'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { Colors } from '../theme/colors'
import { CourierHomeScreen } from '../screens/courier/CourierHomeScreen'
import { ComerciosScreen } from '../screens/courier/ComerciosScreen'
import { CourierOrdersScreen } from '../screens/courier/CourierOrdersScreen'
import { CategoryScreen } from '../screens/courier/CategoryScreen'
import { MerchantScreen } from '../screens/courier/MerchantScreen'
import { ProductScreen } from '../screens/courier/ProductScreen'
import { CartScreen } from '../screens/courier/CartScreen'
import { CheckoutScreen } from '../screens/courier/CheckoutScreen'
import { OrderSuccessScreen } from '../screens/courier/OrderSuccessScreen'
import type { CourierStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<CourierStackParamList>()

export const CourierStack = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.background },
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
        options={{ headerShown: true, title: 'Mis Pedidos', headerTintColor: Colors.primary }}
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
    </Stack.Navigator>
  )
}
