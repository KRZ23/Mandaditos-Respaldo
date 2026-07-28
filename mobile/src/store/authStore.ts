import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { User } from '../types'
import { authService } from '../services'
import { apiService } from '../services'
import { notificationService } from '../services/notifications'

const TOKEN_KEY = 'mandaditos_token'

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (data: { email: string; password: string; firstName: string; lastName: string; phone: string; role: 'CLIENT' | 'DRIVER' }) => Promise<{ user: User; token: string }>
  completeRegistration: (user: User, token: string) => void
  logout: () => void
  restoreSession: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  isLoading: true,

  login: async (email, password) => {
    set({ isLoading: true })
    try {
      const res = await authService.login({ email, password })
      apiService.setToken(res.token)
      await AsyncStorage.setItem(TOKEN_KEY, res.token)
      set({ user: res.user, token: res.token, isLoading: false })
    } catch {
      set({ isLoading: false })
      throw new Error('Invalid credentials')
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
  },

  logout: async () => {
    await notificationService.unregisterCurrentToken()
    apiService.setToken(null)
    await AsyncStorage.removeItem(TOKEN_KEY)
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
    } catch {
      await AsyncStorage.removeItem(TOKEN_KEY)
      apiService.setToken(null)
      set({ user: null, token: null, isLoading: false })
    }
  },
}))
