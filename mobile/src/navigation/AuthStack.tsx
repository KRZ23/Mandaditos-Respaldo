import React, { useEffect } from 'react'
import { Linking } from 'react-native'
import { useNavigation, NavigationProp } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { LoginScreen } from '../screens/auth/LoginScreen'
import { RegisterScreen } from '../screens/auth/RegisterScreen'
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen'
import { ResetPasswordScreen } from '../screens/auth/ResetPasswordScreen'
import { VerifyEmailScreen } from '../screens/auth/VerifyEmailScreen'
import { extractResetToken, isWelcomeLink } from '../utils/deepLink'
import { Asset } from 'expo-asset'
import { LOADING_IMAGES } from '../screens/loading/LoadingScreen'
import type { AuthStackParamList, RootStackParamList } from '../types/navigation'

const Stack = createNativeStackNavigator<AuthStackParamList>()

/**
 * Atiende el enlace `mandaditos://reset?token=…` mientras el usuario está en
 * el flujo de autenticación.
 *
 * Vive acá y no en la pantalla de reset: en un arranque en frío la app abre en
 * Login y la pantalla de reset todavía no existe —un listener que viviera en
 * la pantalla se montaría después de que el token del enlace se hubiera
 * perdido—. `Linking.getInitialURL()` sigue devolviendo el enlace que abrió la
 * app hasta que algo lo lea, así que este listener, que se monta al salir el
 * splash, alcanza a tomarlo y navega a la pantalla con el código ya puesto.
 *
 * Se navega a través del stack raíz (`AuthStack`, `{ screen: … }`): el
 * componente AuthStack es la pantalla de ese stack, y su `useNavigation` es el
 * de ese navegador padre.
 */
export const AuthStack = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()

  useEffect(() => {
    const abrir = (url: string | null) => {
      const token = extractResetToken(url)
      if (!token) return
      navigation.navigate('AuthStack', {
        screen: 'ResetPassword',
        params: { token, bienvenida: isWelcomeLink(url) },
      })
    }
    Linking.getInitialURL().then(abrir)
    const sub = Linking.addEventListener('url', (e) => abrir(e.url))
    return () => sub.remove()
  }, [navigation])

  // La pantalla de carga sale justo después del login o del registro: sus
  // imágenes se dejan listas mientras tanto, para que aparezca ya pintada.
  useEffect(() => {
    Asset.loadAsync(LOADING_IMAGES).catch(() => {})
  }, [])

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
      <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} />
    </Stack.Navigator>
  )
}
