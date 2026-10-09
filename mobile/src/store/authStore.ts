import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { User } from '../types'
import { authService } from '../services'
import type { AuthResponse, RegisterResponse } from '../services/authService'
import { apiService } from '../services'
import { notificationService } from '../services/notifications'
import { publishPublicKey } from '../services/keyService'

const TOKEN_KEY = 'mandaditos_token'
const REFRESH_TOKEN_KEY = 'mandaditos_refresh_token'

// El socket global (tracking + chat) se crea en el primer render de la app,
// cuando aún no hay token; al iniciar sesión hay que recargar su auth.
// Import dinámico: trackingSocket importa authStore → ciclo estático.
function refreshSocketToken(): void {
  void import('../ws/trackingSocket').then((m) => m.updateSocketToken())
}

// Cada refresh silencioso (ciclo 42) llega acá desde apiService: persistir,
// actualizar el estado y recargar el token del socket. Registrado una vez.
apiService.setTokenRefreshHandler(async (token, refreshToken) => {
  await AsyncStorage.multiSet([
    [TOKEN_KEY, token],
    [REFRESH_TOKEN_KEY, refreshToken],
  ])
  useAuthStore.setState({ token })
  refreshSocketToken()
})

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  /** Ciclo 76: no abre sesión; manda un código al correo. */
  register: (data: { email: string; password: string; firstName: string; lastName: string; phone: string; role: 'CLIENT' | 'DRIVER'; termsVersion: string }) => Promise<RegisterResponse>
  /** Ciclo 76: el código correcto abre la sesión, exactamente como el login. */
  verifyEmail: (email: string, code: string) => Promise<void>
  /** @returns segundos para poder pedir otro. */
  resendVerification: (email: string) => Promise<number>
  updateUser: (patch: Partial<User>) => void
  logout: () => void
  restoreSession: () => Promise<void>
}

/**
 * Abre la sesión con la respuesta del servidor. Login y verificación de correo
 * (ciclo 76) pasan por acá, así no se duplica nada de lo que hay que encender
 * al entrar.
 */
async function abrirSesion(res: AuthResponse): Promise<void> {
  apiService.setTokens(res.token, res.refreshToken)
  await AsyncStorage.multiSet([
    [TOKEN_KEY, res.token],
    [REFRESH_TOKEN_KEY, res.refreshToken],
  ])
  useAuthStore.setState({ user: res.user, token: res.token, isLoading: false })
  // E2EE: generar/recuperar el par X25519 y publicar la pública (Ciclo 15).
  publishPublicKey()
  refreshSocketToken()
  // T1 (ciclo 35): el token push pudo quedar sin registrar si la app
  // arrancó sin sesión. Ahora que hay token de auth, se registra.
  notificationService.registerCurrentToken()
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  isLoading: true,

  login: async (email, password) => {
    try {
      await abrirSesion(await authService.login({ email, password }))
    } catch (err) {
      // El error se relanza tal cual. Antes se sustituía por un
      // `new Error('Invalid credentials')` fijo, así que la pantalla no podía
      // distinguir nada: desde el ciclo 28 el servidor responde 429 con
      // "Demasiados intentos. Espera unos minutos" cuando se pasa del límite, y
      // al usuario le salía "Credenciales inválidas. Verifica tu email y
      // contraseña" — o sea, se le decía que siguiera probando justo cuando
      // probar de nuevo alarga el bloqueo.
      throw err
    }
  },

  register: (data) => authService.register(data),

  verifyEmail: async (email, code) => {
    await abrirSesion(await authService.verifyEmail(email, code))
  },

  resendVerification: async (email) => (await authService.resendVerification(email)).retryAfter,

  updateUser: (patch) => {
    set((state) => ({ user: state.user ? { ...state.user, ...patch } : state.user }))
  },

  logout: async () => {
    await notificationService.unregisterCurrentToken()
    apiService.setTokens(null, null)
    await AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_TOKEN_KEY])
    // Chat: limpiar conversaciones del usuario anterior (R2 del plan) y
    // desconectar el socket — conservaría el token viejo si no.
    const [{ useChatStore }, { disconnectTrackingSocket }, { detenerUbicacionSegundoPlano }] =
      await Promise.all([
        import('./chatStore'),
        import('../ws/trackingSocket'),
        import('../tasks/backgroundLocation'),
      ])
    useChatStore.getState().reset()
    disconnectTrackingSocket()
    // Seguir rastreando a quien cerró sesión sería recoger ubicación sin
    // sesión que la justifique, y la notificación del servicio quedaría fija.
    await detenerUbicacionSegundoPlano().catch(() => {})
    set({ user: null, token: null })
  },

  restoreSession: async () => {
    set({ isLoading: true })
    try {
      const [[, storedToken], [, storedRefresh]] = await AsyncStorage.multiGet([
        TOKEN_KEY,
        REFRESH_TOKEN_KEY,
      ])
      if (!storedToken && !storedRefresh) {
        set({ user: null, token: null, isLoading: false })
        return
      }
      apiService.setTokens(storedToken, storedRefresh)
      // Si el acceso venció, el interceptor de apiService lo renueva solo con
      // el refresh (ciclo 42) y reintenta; acá llega el usuario fresco y el
      // token ya es el nuevo.
      const user = await authService.me()
      set({ user, token: apiService.getToken(), isLoading: false })
      publishPublicKey()
      refreshSocketToken()
      notificationService.registerCurrentToken()
    } catch {
      await AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_TOKEN_KEY])
      apiService.setTokens(null, null)
      set({ user: null, token: null, isLoading: false })
    }
  },
}))
