import { ApiService } from './api'
import type { User } from '../types'

export interface AuthResponse {
  user: User
  token: string
}

export interface RegisterInput {
  email: string
  password: string
  firstName: string
  lastName: string
  phone: string
  role: 'CLIENT' | 'DRIVER'
}

export interface LoginInput {
  email: string
  password: string
}

class AuthService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async login(data: LoginInput): Promise<AuthResponse> {
    return this.api.post<AuthResponse>('/auth/login', data)
  }

  async register(data: RegisterInput): Promise<AuthResponse> {
    return this.api.post<AuthResponse>('/auth/register', data)
  }

  async me(): Promise<User> {
    return this.api.get<User>('/auth/me')
  }
}

export { AuthService }
