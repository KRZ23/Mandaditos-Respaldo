import './src/lib/cryptoPolyfill'
import 'react-native-url-polyfill/auto'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import { useCallback, useState } from 'react'
import { RootNavigator } from './src/navigation/RootNavigator'
import { ErrorBoundary } from './src/components/ErrorBoundary'
import { FeedbackOverlay } from './src/components/FeedbackOverlay'
import { ElegirImagenHost } from './src/components/ElegirImagenHost'
import { DialogoHost } from './src/components/DialogoHost'
import { AnimatedSplash } from './src/components/splash/AnimatedSplash'
import { useAuthStore } from './src/store/authStore'
import { useSplashStore } from './src/store/splashStore'
import { useAutoQueueSync } from './src/hooks/useAutoQueueSync'
import { installGlobalErrorHandler } from './src/lib/globalErrorHandler'
import { Baloo2_800ExtraBold } from '@expo-google-fonts/baloo-2'
import { Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito'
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
    // Login (docs/login_handoff): Baloo 2 para el título y Nunito para la UI.
    Baloo2_800ExtraBold,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  })

  // El splash animado se monta encima de la app, que arranca debajo en
  // paralelo: se va cuando terminaron la animación Y la restauración de sesión.
  const [splashVisible, setSplashVisible] = useState(true)
  const appReady = useAuthStore((s) => !s.isLoading)
  // El splash nativo (blanco, con el ícono) se suelta recién cuando el animado
  // ya pintó su primer frame, que también es blanco: no hay parpadeo.
  const hideNativeSplash = useCallback(() => {
    SplashScreen.hideAsync().catch(() => {})
  }, [])
  const closeSplash = useCallback(() => {
    setSplashVisible(false)
    // El banner animado del login espera a esto para arrancar.
    useSplashStore.getState().hide()
  }, [])

  useAutoQueueSync()

  // Ya no se devuelve `null` hasta tener las fuentes: el splash animado no
  // las necesita para arrancar (la frase entra a los 3.4 s) y esperar por ellas
  // alargaba la pantalla blanca del arranque. Lo que sí las necesita —el resto
  // de la app— se monta cuando están.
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
            {fontsLoaded && (
              <>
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
            )}
            {/* Último: encima de todo lo demás mientras dura. */}
            {splashVisible && (
              <AnimatedSplash ready={appReady} onShown={hideNativeSplash} onFinish={closeSplash} />
            )}
          </>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
