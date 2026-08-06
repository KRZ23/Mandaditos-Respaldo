import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { User } from '../types'
import { authService } from '../services'
import { apiService } from '../services'
import { notificationService } from '../services/notifications'
import { publishPublicKey } from '../services/keyService'

const TOKEN_KEY = 'mandaditos_token'

// El socket global (tracking + chat) se crea en el primer render de la app,
// cuando aún no hay token; al iniciar sesión hay que recargar su auth.
// Import dinámico: trackingSocket importa authStore → ciclo estático.
function refreshSocketToken(): void {
  void import('../ws/trackingSocket').then((m) => m.updateSocketToken())
}

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (data: { email: string; password: string; firstName: string; lastName: string; phone: string; role: 'CLIENT' | 'DRIVER' }) => Promise<{ user: User; token: string }>
  completeRegistration: (user: User, token: string) => void
  updateUser: (patch: Partial<User>) => void
  logout: () => void
  restoreSession: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  isLoading: true,

  login: async (email, password) => {
    try {
      const res = await authService.login({ email, password })
      apiService.setToken(res.token)
      await AsyncStorage.setItem(TOKEN_KEY, res.token)
      set({ user: res.user, token: res.token })
      // E2EE: generar/recuperar el par X25519 y publicar la pública (Ciclo 15).
      publishPublicKey()
      refreshSocketToken()
      // T1 (ciclo 35): el token push pudo quedar sin registrar si la app
      // arrancó sin sesión. Ahora que hay token de auth, se registra.
      notificationService.registerCurrentToken()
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

  register: async (data) => {
    const res = await authService.register(data)
    apiService.setToken(res.token)
    await AsyncStorage.setItem(TOKEN_KEY, res.token)
    return res
  },

  completeRegistration: (user, token) => {
    set({ user, token, isLoading: false })
    publishPublicKey()
    refreshSocketToken()
    notificationService.registerCurrentToken()
  },

  updateUser: (patch) => {
    set((state) => ({ user: state.user ? { ...state.user, ...patch } : state.user }))
  },

  logout: async () => {
    await notificationService.unregisterCurrentToken()
    apiService.setToken(null)
    await AsyncStorage.removeItem(TOKEN_KEY)
    // Chat: limpiar conversaciones del usuario anterior (R2 del plan) y
    // desconectar el socket — conservaría el token viejo si no.
    const [{ useChatStore }, { disconnectTrackingSocket }] = await Promise.all([
      import('./chatStore'),
      import('../ws/trackingSocket'),
    ])
    useChatStore.getState().reset()
    disconnectTrackingSocket()
    set({ user: null, token: null })
  },

  restoreSession: async () => {
    set({ isLoading: true })
    try {
      const storedToken = await AsyncStorage.getItem(TOKEN_KEY)
      if (!storedToken) {
        set({ user: null, token: null, isLoading: false })
        return
      }
      apiService.setToken(storedToken)
      const user = await authService.me()
      set({ user, token: storedToken, isLoading: false })
      publishPublicKey()
      refreshSocketToken()
      notificationService.registerCurrentToken()
    } catch {
      await AsyncStorage.removeItem(TOKEN_KEY)
      apiService.setToken(null)
      set({ user: null, token: null, isLoading: false })
    }
  },
}))
