import 'react-native-url-polyfill/auto'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { RootNavigator } from './src/navigation/RootNavigator'
import { ErrorBoundary } from './src/components/ErrorBoundary'
import { PaymentProvider } from './src/context/PaymentContext'
import { useAutoQueueSync } from './src/hooks/useAutoQueueSync'
import {
  NunitoSans_400Regular,
  NunitoSans_500Medium,
  NunitoSans_700Bold,
  NunitoSans_800ExtraBold,
} from '@expo-google-fonts/nunito-sans'

SplashScreen.preventAutoHideAsync()

export default function App() {
  const [fontsLoaded] = useFonts({
    NunitoSans_400Regular,
    NunitoSans_500Medium,
    NunitoSans_700Bold,
    NunitoSans_800ExtraBold,
  })

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync()
    }
  }, [fontsLoaded])

  useAutoQueueSync()

  if (!fontsLoaded) {
    return null
  }

  return (
    <ErrorBoundary>
      <PaymentProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </PaymentProvider>
    </ErrorBoundary>
  )
}
