import React, { useEffect } from 'react'
import { AvisoVersion } from '../components/AvisoVersion'
import { NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { NavigationTheme } from '../theme/colors'
import { Colors } from '../theme/colors'
import { SplashScreen } from '../screens/SplashScreen'
import { AuthStack } from './AuthStack'
import { CourierDrawer } from './CourierDrawer'
import { ClientDrawer } from './ClientDrawer'
import { DriverTabs } from './DriverTabs'
import { DriverDocumentosScreen } from '../screens/driver/DocumentosScreen'
import { AdminTabs } from './AdminTabs'
import { MerchantDrawer } from './MerchantDrawer'
import { ChatScreen } from '../screens/chat/ChatScreen'
import { ChatLocalScreen } from '../screens/courier/ChatLocalScreen'
import { DriverProfileScreen } from '../screens/client/DriverProfileScreen'
import { HistoryDetailScreen } from '../screens/driver/HistoryDetailScreen'
import { useAuthStore } from '../store/authStore'
import { usePostAuthStore } from '../store/postAuthStore'
import { PostAuthLoadingScreen } from '../screens/loading/PostAuthLoadingScreen'
import { useNotifications, useNotificationNavigator } from '../hooks/useNotifications'
import { useChatSocket } from '../hooks/useChatSocket'
import { useAppNotifications } from '../hooks/useAppNotifications'
import { useSeguirMisPedidos } from '../hooks/useSeguirMisPedidos'
import { useCargarFunciones } from '../store/funcionesStore'
import { useOfertasEntrantes } from '../hooks/useOfertasEntrantes'
import { OfertaEntranteSheet } from '../components/OfertaEntranteSheet'
import { SugerenciaSheet } from '../components/SugerenciaSheet'
import { CompuertaTerminos } from '../components/CompuertaTerminos'
import { CompuertaDatos } from '../components/CompuertaDatos'
import { navigationRef } from './navigationRef'
import type { RootStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<RootStackParamList>()

// El chat monta su escucha global de socket acá: una sola vez por app, junto
// al hook de push, y no vuelve a montar por cada pantalla.
function NotificationGate({ children }: { children: React.ReactNode }) {
  useNotifications()
  useNotificationNavigator()
  useChatSocket()
  useAppNotifications()
  // Ciclo 68: las ofertas llegan a la room del pedido, y hasta acá solo se
  // unía a ella la pantalla de seguimiento.
  useSeguirMisPedidos()
  // Ciclo 69: y con los eventos llegando, la hoja que los muestra.
  useOfertasEntrantes()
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
  const postAuthPending = usePostAuthStore((s) => s.pending)
  // 2026-11-30: si Courier está abierto (lo decide el admin en Ajustes).
  useCargarFunciones()

  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  return (
    <NavigationContainer theme={NavigationTheme} ref={navigationRef}>
      <NotificationGate>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {isLoading ? (
          <Stack.Screen name="Splash" component={SplashScreen} />
        ) : !user ? (
          <Stack.Screen name="AuthStack" component={AuthStack} />
        ) : postAuthPending && user.role === 'CLIENT' ? (
          // Recién autenticado: la carga REEMPLAZA al login (atrás no vuelve) y
          // al terminar la reemplaza el mapa. Fundido en los dos cambios, para
          // que login → carga → mapa se sienta una sola secuencia.
          <Stack.Screen
            name="PostAuthLoading"
            component={PostAuthLoadingScreen}
            options={{ animation: 'fade', animationDuration: 250, gestureEnabled: false }}
          />
        ) : user.role === 'CLIENT' ? (
          <>
            <Stack.Screen
              name="ClientTabs"
              component={ClientDrawer}
              options={{ animation: 'fade', animationDuration: 250 }}
            />
            <Stack.Screen name="CourierModule" component={CourierDrawer} />
            <Stack.Screen name="Chat" component={ChatScreen} options={chatScreenOptions} />
            <Stack.Screen name="ChatLocal" component={ChatLocalScreen} options={{ ...chatScreenOptions, title: 'Chat con el local' }} />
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
        ) : user.role === 'MERCHANT' ? (
          <>
            <Stack.Screen
              name="MerchantDashboard"
              component={MerchantDrawer}
              options={{ headerShown: false }}
            />
          </>
        ) : (
          <>
            <Stack.Screen name="DriverTabs" component={DriverTabs} />
            <Stack.Screen name="MisDocumentos" component={DriverDocumentosScreen} />
            <Stack.Screen name="DriverHistoryDetail" component={HistoryDetailScreen} />
            <Stack.Screen name="Chat" component={ChatScreen} options={chatScreenOptions} />
            <Stack.Screen
              name="DriverProfile"
              component={DriverProfileScreen}
              options={{ headerShown: false }}
            />
          </>
        )}
      </Stack.Navigator>
      {/* Fuera del navegador y después de él: se dibuja encima de cualquier
          pantalla, que es el punto — una oferta dura dos minutos y no se puede
          esperar a que el usuario vuelva al seguimiento. */}
      <OfertaEntranteSheet />
      {/* 2026-11-13: avisa si hay una build más nueva en la tienda, o bloquea si la instalada ya no sirve. */}
      <AvisoVersion />
      {/* Plan 93: el traspaso que el sistema le ofrece al repartidor más cercano.
          Dura un minuto: tiene que saltar sobre cualquier pantalla. */}
      <SugerenciaSheet />
      {/* Ciclo 72. Encima de todo: quien no aceptó esta versión de los términos
          no puede usar la app. Las cuentas de repartidor y de comercio las crea
          el panel y nunca pasaron por el registro. */}
      <CompuertaTerminos />
      {/* 2026-11-14. Después de los términos: nombre o celular que no pasan las
          reglas de hoy ("C C", "999999999"). Pide solo lo que está mal. */}
      <CompuertaDatos />
      </NotificationGate>
    </NavigationContainer>
  )
}
