import './src/lib/cryptoPolyfill'
import 'react-native-url-polyfill/auto'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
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
    // react-native-gesture-handler exige envolver la raíz: sin esto la hoja
    // inferior arrastrable del mapa no recibe gestos en Android.
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Requisito de `useSafeAreaInsets`: sin este proveedor los insets salen
          en cero y el contenido se mete debajo del notch o de la barra de
          gestos. */}
      <SafeAreaProvider>
        <ErrorBoundary>
          <PaymentProvider>
            <StatusBar style="dark" />
            <RootNavigator />
          </PaymentProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
