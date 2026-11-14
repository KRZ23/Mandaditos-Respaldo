import { ApiService } from './api'
import type { User } from '../types'

export interface AuthResponse {
  user: User
  token: string
  /** Ciclo 42: rotativo, 30 días — renueva el acceso sin volver a loguear. */
  refreshToken: string
}

/**
 * Ciclo 76: el registro ya no abre sesión. Manda un código al correo, y la
 * sesión llega al verificarlo (`verifyEmail`).
 */
export interface RegisterResponse {
  requiresVerification: true
  email: string
  /** Segundos para poder pedir otro código. */
  retryAfter: number
}

export interface RegisterInput {
  email: string
  password: string
  firstName: string
  lastName: string
  phone: string
  role: 'CLIENT' | 'DRIVER'
  /** Ciclo 71: la versión de términos que el usuario vio y marcó. Obligatoria. */
  termsVersion: string
  /** 2026-11-09: 8 dígitos. Una cuenta por DNI (409 `dni_en_uso`). */
  dni: string
  /** 2026-11-09: `AAAA-MM-DD`. Mayor de 18 (lo decide el servidor). */
  birthDate: string
}

export interface LoginInput {
  email: string
  password: string
}

/** Los modos entre los que una persona puede moverse sola. */
export type ModoDeUso = 'CLIENT' | 'DRIVER' | 'MERCHANT'

export interface GoogleProfileInput {
  dni: string
  birthDate: string
  phone: string
  /** 2026-11-14: precargados con los de Google y editables; el servidor los valida. */
  firstName: string
  lastName: string
}

class AuthService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async login(data: LoginInput): Promise<AuthResponse> {
    return this.api.post<AuthResponse>('/auth/login', data)
  }

  async register(data: RegisterInput): Promise<RegisterResponse> {
    return this.api.post<RegisterResponse>('/auth/register', data)
  }

  /** Ciclo 76: el código correcto abre la sesión, igual que el login. */
  async verifyEmail(email: string, code: string): Promise<AuthResponse> {
    return this.api.post<AuthResponse>('/auth/verify-email', { email, code })
  }

  async resendVerification(email: string): Promise<{ retryAfter: number }> {
    return this.api.post<{ retryAfter: number }>('/auth/resend-verification', { email })
  }

  async forgotPassword(email: string): Promise<{ ok: boolean }> {
    return this.api.post<{ ok: boolean }>('/auth/forgot-password', { email })
  }

  async resetPassword(token: string, newPassword: string): Promise<{ ok: boolean }> {
    return this.api.post<{ ok: boolean }>('/auth/reset-password', { token, newPassword })
  }

  /**
   * Plan 90: entrar (o crear la cuenta) con el idToken de Google. Responde lo
   * mismo que el login, más `isNewUser`.
   */
  async loginWithGoogle(
    idToken: string,
    termsVersion?: string,
    profile?: GoogleProfileInput,
  ): Promise<AuthResponse & { isNewUser: boolean }> {
    return this.api.post('/auth/google', { idToken, termsVersion, profile })
  }

  /** Plan 90: vincular Google a una cuenta que ya existe, con su contraseña. */
  async linkGoogle(idToken: string, password: string): Promise<AuthResponse> {
    return this.api.post('/auth/google/link', { idToken, password })
  }

  /** Ciclo 42: cambia un refresh por acceso nuevo + otro refresh (rotación). */
  async refresh(refreshToken: string): Promise<{ token: string; refreshToken: string }> {
    return this.api.post<{ token: string; refreshToken: string }>('/auth/refresh', { refreshToken })
  }

  /** Ciclo 80: revoca el refresh en el servidor al cerrar sesión. */
  async logout(refreshToken: string): Promise<void> {
    await this.api.post<void>('/auth/logout', { refreshToken })
  }

  async me(): Promise<User> {
    return this.api.get<User>('/auth/me')
  }

  /** Ciclo 34: editar perfil (matrícula del repartidor, nombre, teléfono). */
  async updateProfile(data: {
    firstName?: string
    lastName?: string
    phone?: string
    vehiclePlate?: string
  }): Promise<User> {
    return this.api.put<User>('/auth/me', data)
  }

  /**
   * Ciclo 66: ¿puedo borrar mi cuenta ahora?
   *
   * Se pregunta antes de mostrar la confirmación. Enterarse de que hay un
   * pedido en curso DESPUÉS de decidirse a borrar es hacerle vivir el susto
   * para nada.
   */
  async deletionEligibility(): Promise<{
    canDelete: boolean
    reason: string | null
    message: string | null
  }> {
    return this.api.get('/users/me/deletion')
  }

  /**
   * Ciclo 72: dejar constancia de que aceptó esta versión.
   *
   * Existe aparte del registro porque las cuentas de repartidor y de comercio
   * las crea el panel: nunca pasan por esa pantalla.
   */
  async acceptTerms(termsVersion: string): Promise<{ termsVersion: string }> {
    return this.api.post('/auth/accept-terms', { termsVersion })
  }

  /**
   * Ciclo 89: cambiar de modo (cliente, repartidor o comercio). Devuelve una
   * sesión nueva porque el rol va en el JWT.
   */
  async switchRole(to: ModoDeUso): Promise<AuthResponse> {
    return this.api.post<AuthResponse>('/auth/switch-role', { to })
  }

  /** Ciclo 66: borrar mi cuenta. No tiene vuelta atrás. */
  async deleteAccount(): Promise<{ success: boolean }> {
    return this.api.delete<{ success: boolean }>('/users/me')
  }
}

export { AuthService }
