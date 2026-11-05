import { create } from 'zustand'
import { usePostAuthStore } from './postAuthStore'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { User } from '../types'
import { authService } from '../services'
import type { AuthResponse, RegisterResponse, ModoDeUso } from '../services/authService'
import { apiService } from '../services'
import { notificationService } from '../services/notifications'
import { publishPublicKey } from '../services/keyService'
import { getTokens, setTokens, clearTokens } from '../lib/tokenStorage'

/** Lo que espera el logout a que el servidor revoque el refresh antes de seguir sin él. */
const LOGOUT_REVOKE_TIMEOUT_MS = 3_000

/** Id del último usuario que usó este teléfono. No es secreto: solo dice de quién son los datos locales. */
const ULTIMO_USUARIO_KEY = 'mandaditos_ultimo_usuario'

/**
 * Borra lo que un usuario deja guardado en el teléfono (ciclo 80): el borrador
 * del mandado, el carrito, los pedidos ocultos y las dos colas offline.
 *
 * El borrador del usuario anterior aparecía tal cual al entrar con otra
 * cuenta, y lo encolado sin red se habría sincronizado con el token del nuevo,
 * en su nombre. Imports diferidos, como en `logout`, para no armar ciclos.
 */
async function limpiarDatosDeUsuario(): Promise<void> {
  const [
    { useErrandDraftStore },
    { useCartStore },
    { useHiddenOrdersStore },
    { getQueueManager },
    { clearAll },
  ] = await Promise.all([
    import('./errandDraftStore'),
    import('./cartStore'),
    import('./hiddenOrdersStore'),
    import('../queue/syncProcessor'),
    import('../lib/offlineStorage'),
  ])
  useErrandDraftStore.getState().reset()
  useCartStore.getState().clearCart()
  useHiddenOrdersStore.getState().showAll()
  await Promise.all([getQueueManager().clear(), clearAll()])
}

/**
 * Si los datos locales son de otro usuario, se borran antes de mostrar nada.
 *
 * El logout ya limpia, pero no siempre hay logout: cuando el refresh vence a
 * los 30 días la app vuelve al login sola, y quien entre después puede ser
 * otra persona.
 */
async function asegurarDuenoDeDatos(userId: string): Promise<void> {
  const anterior = await AsyncStorage.getItem(ULTIMO_USUARIO_KEY)
  if (anterior && anterior !== userId) await limpiarDatosDeUsuario()
  await AsyncStorage.setItem(ULTIMO_USUARIO_KEY, userId)
}

// El socket global (tracking + chat) se crea en el primer render de la app,
// cuando aún no hay token; al iniciar sesión hay que recargar su auth.
// Import dinámico: trackingSocket importa authStore → ciclo estático.
function refreshSocketToken(): void {
  void import('../ws/trackingSocket').then((m) => m.updateSocketToken())
}

// Cada refresh silencioso (ciclo 42) llega acá desde apiService: persistir y
// actualizar el estado. Registrado una vez.
//
// Ciclo 80: ya no reconecta el socket. Con un acceso de 15 minutos eso cortaba
// el tiempo real cada cuarto de hora, y no hace falta: el servidor valida el
// token solo al conectar, y el socket lee el token vigente del store en cada
// (re)conexión.
apiService.setTokenRefreshHandler(async (token, refreshToken) => {
  await setTokens(token, refreshToken)
  useAuthStore.setState({ token })
})

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  /** Plan 90: idToken de Google. `termsVersion` solo si viene del registro con la casilla. */
  loginWithGoogle: (idToken: string, termsVersion?: string) => Promise<void>
  /** Plan 90: la cuenta ya existía; su contraseña la vincula con Google. */
  linkGoogle: (idToken: string, password: string) => Promise<void>
  /** Ciclo 76: no abre sesión; manda un código al correo. */
  register: (data: { email: string; password: string; firstName: string; lastName: string; phone: string; role: 'CLIENT' | 'DRIVER'; termsVersion: string }) => Promise<RegisterResponse>
  /** Ciclo 76: el código correcto abre la sesión, exactamente como el login. */
  verifyEmail: (email: string, code: string) => Promise<void>
  /** @returns segundos para poder pedir otro. */
  resendVerification: (email: string) => Promise<number>
  updateUser: (patch: Partial<User>) => void
  /**
   * Ciclo 89: cambia de modo — repartidor con `user.isDriver`, comercio con
   * `user.isMerchant`, cliente desde cualquiera de los dos. Lanza el error del
   * servidor si algo en curso lo impide.
   */
  switchRole: (to: ModoDeUso) => Promise<void>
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
  await setTokens(res.token, res.refreshToken)
  // Ciclo 80: si en este teléfono había otra cuenta, sus datos se borran antes
  // de mostrar nada.
  await asegurarDuenoDeDatos(res.user.id).catch(() => {})
  // Antes de poner el usuario: si no, el navegador alcanzaría a montar el mapa
  // un frame antes de la pantalla de carga.
  if (res.user.role === 'CLIENT') usePostAuthStore.getState().begin()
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

  loginWithGoogle: async (idToken, termsVersion) => {
    await abrirSesion(await authService.loginWithGoogle(idToken, termsVersion))
  },

  linkGoogle: async (idToken, password) => {
    await abrirSesion(await authService.linkGoogle(idToken, password))
  },

  register: (data) => authService.register(data),

  verifyEmail: async (email, code) => {
    await abrirSesion(await authService.verifyEmail(email, code))
  },

  resendVerification: async (email) => (await authService.resendVerification(email)).retryAfter,

  updateUser: (patch) => {
    set((state) => ({ user: state.user ? { ...state.user, ...patch } : state.user }))
  },

  switchRole: async (to) => {
    const refreshAnterior = apiService.getRefreshToken()
    const res = await authService.switchRole(to)
    // La sesión nueva reemplaza a la anterior antes que nada.
    apiService.setTokens(res.token, res.refreshToken)
    await setTokens(res.token, res.refreshToken)
    // Entre cliente y comercio el servidor no mata las sesiones (así el panel
    // web del mismo dueño sigue abierto), así que el refresh viejo de ESTE
    // teléfono seguiría valiendo sin que nadie lo use. Se revoca solo ese.
    if (refreshAnterior) authService.logout(refreshAnterior).catch(() => {})

    const [
      { detenerUbicacionSegundoPlano },
      { useOrderStore },
      { useBidStore },
      { useOfertasStore },
      { useChatStore },
      { useErrandDraftStore },
    ] = await Promise.all([
      import('../tasks/backgroundLocation'),
      import('./orderStore'),
      import('./bidStore'),
      import('./ofertasStore'),
      import('./chatStore'),
      import('./errandDraftStore'),
    ])
    // En modo cliente no se reparte: seguir mandando la ubicación sería
    // rastrear a alguien que ya no está trabajando.
    if (res.user.role !== 'DRIVER') await detenerUbicacionSegundoPlano().catch(() => {})
    // Lo cargado pertenece al modo anterior: los pedidos de un repartidor no
    // son los de un cliente, y un borrador a medias no sobrevive al cambio.
    useOrderStore.setState({ orders: [], activeOrder: null, ordersFetchedAt: null })
    useBidStore.getState().reset()
    useOfertasStore.getState().reset()
    useChatStore.getState().reset()
    useErrandDraftStore.getState().reset()

    // El `RootNavigator` elige las pantallas por `user.role`: con esto ya
    // muestra las del otro modo, sin navegar a mano.
    set({ user: res.user, token: res.token })
    // El socket se autenticó con el modo anterior (el de repartidor está en la
    // room `drivers`); se vuelve a conectar con el token nuevo.
    refreshSocketToken()
  },

  logout: async () => {
    await notificationService.unregisterCurrentToken()
    // Ciclo 80: revocar el refresh en el servidor. Va después de desregistrar
    // la push, que puede necesitar renovar el acceso con ese mismo refresh. Si
    // no hay red, el logout local sigue igual: se espera un rato y se continúa.
    const refreshToken = apiService.getRefreshToken()
    if (refreshToken) {
      await Promise.race([
        authService.logout(refreshToken).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, LOGOUT_REVOKE_TIMEOUT_MS)),
      ])
    }
    apiService.setTokens(null, null)
    await clearTokens()
    // Plan 90: que la próxima vez Google vuelva a preguntar qué cuenta usar.
    // En un teléfono compartido, entrar solo con la última sería entrar como otro.
    void import('../services/googleSignIn').then((m) => m.olvidarCuentaGoogle()).catch(() => {})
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
    await limpiarDatosDeUsuario().catch(() => {})
    await AsyncStorage.removeItem(ULTIMO_USUARIO_KEY).catch(() => {})
    usePostAuthStore.getState().finish()
    set({ user: null, token: null })
  },

  restoreSession: async () => {
    set({ isLoading: true })
    try {
      const { token: storedToken, refreshToken: storedRefresh } = await getTokens()
      if (!storedToken && !storedRefresh) {
        set({ user: null, token: null, isLoading: false })
        return
      }
      apiService.setTokens(storedToken, storedRefresh)
      // Si el acceso venció, el interceptor de apiService lo renueva solo con
      // el refresh (ciclo 42) y reintenta; acá llega el usuario fresco y el
      // token ya es el nuevo.
      const user = await authService.me()
      await asegurarDuenoDeDatos(user.id).catch(() => {})
      set({ user, token: apiService.getToken(), isLoading: false })
      publishPublicKey()
      refreshSocketToken()
      notificationService.registerCurrentToken()
    } catch {
      await clearTokens().catch(() => {})
      apiService.setTokens(null, null)
      set({ user: null, token: null, isLoading: false })
    }
  },
}))
