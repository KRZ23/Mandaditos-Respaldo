import React, { useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { NavigationTheme } from '../theme/colors'
import { SplashScreen } from '../screens/SplashScreen'
import { AuthStack } from './AuthStack'
import { ClientTabs } from './ClientTabs'
import { DriverTabs } from './DriverTabs'
import { PaymentScreen } from '../screens/PaymentScreen'
import { useAuthStore } from '../store/authStore'
import { useNotifications, useNotificationNavigator } from '../hooks/useNotifications'
import type { RootStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<RootStackParamList>()

function NotificationGate({ children }: { children: React.ReactNode }) {
  useNotifications()
  useNotificationNavigator()
  return <>{children}</>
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
        ) : user.role === 'DRIVER' ? (
          <Stack.Screen name="DriverTabs" component={DriverTabs} />
        ) : (
          <>
            <Stack.Screen name="ClientTabs" component={ClientTabs} />
            <Stack.Screen
              name="Payment"
              component={PaymentScreen}
              options={{ presentation: 'fullScreenModal', headerShown: false }}
            />
          </>
        )}
      </Stack.Navigator>
      </NotificationGate>
    </NavigationContainer>
  )
}
