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
import { FeedbackOverlay } from './src/components/FeedbackOverlay'
import { ElegirImagenHost } from './src/components/ElegirImagenHost'
import { DialogoHost } from './src/components/DialogoHost'
import { useAutoQueueSync } from './src/hooks/useAutoQueueSync'
import { installGlobalErrorHandler } from './src/lib/globalErrorHandler'
import {
  NunitoSans_400Regular,
  NunitoSans_500Medium,
  NunitoSans_700Bold,
  NunitoSans_800ExtraBold,
} from '@expo-google-fonts/nunito-sans'

SplashScreen.preventAutoHideAsync()

// Antes de que React monte nada: los errores de arranque también cuentan.
installGlobalErrorHandler()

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
          <>
            <StatusBar style="dark" />
            <RootNavigator />
            {/* Después del navegador y fuera de él: así se pinta por encima de
                cualquier pantalla, del mapa a pantalla completa y de las hojas
                inferiores. Dentro del ErrorBoundary porque si la app se cae del
                todo, la pantalla de error manda. */}
            <FeedbackOverlay />
            {/* La hoja propia para elegir una imagen (ciclo 81): una sola para
                toda la app, la abre `elegirImagen()` desde cualquier pantalla. */}
            <ElegirImagenHost />
            {/* Y los diálogos de confirmación (`confirmar()`), también propios. */}
            <DialogoHost />
          </>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
