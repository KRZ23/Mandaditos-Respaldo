import React, { useEffect } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { NavigationDarkTheme } from '../theme/colors'
import { SplashScreen } from '../screens/SplashScreen'
import { AuthStack } from './AuthStack'
import { ClientTabs } from './ClientTabs'
import { DriverTabs } from './DriverTabs'
import { useAuthStore } from '../store/authStore'
import { useNotificationNavigator } from '../hooks/useNotifications'
import type { RootStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<RootStackParamList>()

function NotificationGate({ children }: { children: React.ReactNode }) {
  useNotificationNavigator()
  return <>{children}</>
}

export const RootNavigator = () => {
  const { user, isLoading, restoreSession } = useAuthStore()

  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  return (
    <NavigationContainer theme={NavigationDarkTheme}>
      <NotificationGate>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {isLoading ? (
          <Stack.Screen name="Splash" component={SplashScreen} />
        ) : !user ? (
          <Stack.Screen name="AuthStack" component={AuthStack} />
        ) : user.role === 'DRIVER' ? (
          <Stack.Screen name="DriverTabs" component={DriverTabs} />
        ) : (
          <Stack.Screen name="ClientTabs" component={ClientTabs} />
        )}
      </Stack.Navigator>
      </NotificationGate>
    </NavigationContainer>
  )
}
