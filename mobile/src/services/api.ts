import { getQueueManager, shouldQueueRequest } from '../queue/syncProcessor'

const REQUEST_TIMEOUT = 15000

interface ApiConfig {
  baseURL: string
  token?: string
}

interface ApiError {
  status: number
  message: string
  queued?: boolean
}

class ApiService {
  private baseURL: string
  private token: string | null

  constructor(config: ApiConfig) {
    this.baseURL = config.baseURL.replace(/\/+$/, '')
    this.token = config.token ?? null
  }

  setToken(token: string | null) {
    this.token = token
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
    }

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`
    }

    const url = `${this.baseURL}${path}`
    console.log(`[API] ${method} ${url}`)

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })

      if (!response.ok) {
        throw { status: response.status, message: `HTTP ${response.status}: ${response.statusText}` } as ApiError
      }

      return (await response.json()) as T
    } catch (err) {
      console.error(`[API] ${method} ${path} error:`, err)
      if (err && typeof err === 'object' && 'status' in err && 'message' in err) {
        throw err
      }
      // Timeout or network error — queue if applicable
      if (shouldQueueRequest(path, method)) {
        getQueueManager().enqueueRest({
          url: path,
          method: method as 'POST' | 'PUT' | 'DELETE',
          body: (body ?? {}) as Record<string, unknown>,
          headers,
        })
        throw { status: 0, message: 'Request queued for sync', queued: true } as ApiError
      }

      throw { status: 0, message: 'Network error' } as ApiError
    } finally {
      clearTimeout(timeout)
    }
  }

  async get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path)
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body)
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PUT', path, body)
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>('DELETE', path)
  }
}

export { ApiService }
export type { ApiConfig, ApiError }
