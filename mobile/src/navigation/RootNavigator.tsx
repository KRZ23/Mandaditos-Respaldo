import React, { useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { NavigationTheme } from '../theme/colors'
import { Colors } from '../theme/colors'
import { SplashScreen } from '../screens/SplashScreen'
import { AuthStack } from './AuthStack'
import { ModuleSelectorScreen } from '../screens/ModuleSelectorScreen'
import { CourierStack } from './CourierStack'
import { ClientDrawer } from './ClientDrawer'
import { DriverTabs } from './DriverTabs'
import { DriverDocumentosScreen } from '../screens/driver/DocumentosScreen'
import { AdminTabs } from './AdminTabs'
import { PaymentScreen } from '../screens/PaymentScreen'
import { ChatScreen } from '../screens/chat/ChatScreen'
import { DriverProfileScreen } from '../screens/client/DriverProfileScreen'
import { useAuthStore } from '../store/authStore'
import { useNotifications, useNotificationNavigator } from '../hooks/useNotifications'
import { useChatSocket } from '../hooks/useChatSocket'
import { useAppNotifications } from '../hooks/useAppNotifications'
import type { RootStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<RootStackParamList>()

// El chat monta su escucha global de socket acá: una sola vez por app, junto
// al hook de push, y no vuelve a montar por cada pantalla.
function NotificationGate({ children }: { children: React.ReactNode }) {
  useNotifications()
  useNotificationNavigator()
  useChatSocket()
  useAppNotifications()
  return <>{children}</>
}

// `headerShown` es obligatorio acá: el navigator lo apaga para todas, y sin
// header el chat se queda sin título y sin botón de volver (en iOS solo
// quedaría el gesto de swipe). Además `ChatScreen` pone el nombre de la
// contraparte con `setOptions({ title })`, que sin header no se ve.
const chatScreenOptions = {
  headerShown: true,
  title: '',
  headerBackTitle: 'Atrás',
  headerStyle: { backgroundColor: Colors.surface },
  headerTintColor: Colors.primary,
}

export const RootNavigator = () => {
  const { user, isLoading, restoreSession } = useAuthStore()

  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  return (
    <NavigationContainer theme={NavigationTheme}>
      <NotificationGate>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {isLoading ? (
          <Stack.Screen name="Splash" component={SplashScreen} />
        ) : !user ? (
          <Stack.Screen name="AuthStack" component={AuthStack} />
        ) : user.role === 'CLIENT' ? (
          <>
            <Stack.Screen
              name="ModuleSelector"
              component={ModuleSelectorScreen}
              options={{ headerShown: false }}
            />
            <Stack.Screen name="ClientTabs" component={ClientDrawer} />
            <Stack.Screen name="CourierModule" component={CourierStack} />
            <Stack.Screen
              name="Payment"
              component={PaymentScreen}
              options={{ presentation: 'fullScreenModal', headerShown: false }}
            />
            <Stack.Screen name="Chat" component={ChatScreen} options={chatScreenOptions} />
            <Stack.Screen
              name="DriverProfile"
              component={DriverProfileScreen}
              options={{ headerShown: false }}
            />
          </>
        ) : user.role === 'PLATFORM_ADMIN' ? (
          // Ciclo 39. Antes caía en el `else` y veía la app de CLIENTE: un mapa
          // vacío pidiéndole crear un mandado, porque `/orders` filtra por
          // `client_id` y un admin no tiene ninguno.
          <>
            <Stack.Screen name="AdminTabs" component={AdminTabs} />
            <Stack.Screen
              name="DriverProfile"
              component={DriverProfileScreen}
              options={{ headerShown: false }}
            />
          </>
        ) : (
          <>
            <Stack.Screen name="DriverTabs" component={DriverTabs} />
            <Stack.Screen name="MisDocumentos" component={DriverDocumentosScreen} />
            <Stack.Screen name="Chat" component={ChatScreen} options={chatScreenOptions} />
            <Stack.Screen
              name="DriverProfile"
              component={DriverProfileScreen}
              options={{ headerShown: false }}
            />
          </>
        )}
      </Stack.Navigator>
      </NotificationGate>
    </NavigationContainer>
  )
}
