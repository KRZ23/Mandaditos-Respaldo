import { getQueueManager, shouldQueueRequest } from '../queue/syncProcessor'

const REQUEST_TIMEOUT = 15000

interface ApiConfig {
  baseURL: string
  token?: string
}

interface ApiError {
  status: number
  /** Texto del servidor cuando lo hay; si no, el `HTTP <status>` de siempre. */
  message: string
  /** Motivo en clave (`bid_gone`, `driver_busy`…), para decidir sin parsear texto. */
  code?: string
  queued?: boolean
  /** Minutos de espera que impone el servidor (ciclo 38). */
  retryAfterMinutes?: number
}

interface RequestOptions {
  /**
   * Códigos que son un desenlace normal y no un fallo, para que no salgan como
   * `console.error`.
   *
   * El caso que lo motivó: los polls de la espera (`nearby-drivers`,
   * `fee-suggestion`) pueden salir un instante antes de que el cliente cancele
   * el mandado. El servidor borra el pedido, las respuestas vuelven 404 y el log
   * mostraba dos errores rojos por algo que funcionó exactamente como debía.
   *
   * Sigue lanzando: quien llama decide qué hacer, solo cambia cómo se registra.
   */
  silentStatuses?: number[]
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

  getToken(): string | null {
    return this.token
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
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
        // El servidor manda `{ error, code }` en sus rechazos, y hasta acá se
        // tiraba a la basura: la app solo veía "HTTP 409" y tenía que inventar
        // un texto genérico. Con las ofertas (ciclo 27) eso deja de servir —"esa
        // oferta venció" y "ese repartidor ya tomó otro mandado" son dos cosas
        // distintas para quien está eligiendo— así que el motivo viaja entero.
        const payload = (await response.json().catch(() => null)) as
          | { error?: string; code?: string; retryAfterMinutes?: number }
          | null
        throw {
          status: response.status,
          message: payload?.error ?? `HTTP ${response.status}: ${response.statusText}`,
          code: payload?.code,
          // Ciclo 38: cuánto falta para poder volver a pedir, cuando el
          // servidor frena por haber cancelado demasiado.
          retryAfterMinutes: payload?.retryAfterMinutes,
        } as ApiError
      }

      return (await response.json()) as T
    } catch (err) {
      const status = (err as { status?: number } | null)?.status
      if (status !== undefined && options?.silentStatuses?.includes(status)) {
        console.log(`[API] ${method} ${path} → ${status} (esperado)`)
      } else {
        console.error(`[API] ${method} ${path} error:`, err)
      }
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

  async get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options)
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
