import { getQueueManager, shouldQueueRequest } from '../queue/syncProcessor'

const REQUEST_TIMEOUT = 20_000
/** Reintentos automáticos solo en errores de red (timeout, fetch canceled). */
const MAX_RETRIES = 2
const RETRY_BASE_MS = 1_000

/** Con menos de esto por delante, `getValidToken` renueva antes de entregar el token. */
const MARGEN_VENCIMIENTO_S = 60

/**
 * Segundos que le quedan a un JWT según su `exp`, sin verificar la firma: solo
 * decide si conviene renovar, la validez la sigue juzgando el servidor. Si no
 * se puede leer, se trata como vigente y el servidor dirá.
 */
function segundosHastaVencer(jwt: string): number {
  try {
    const payload = jwt.split('.')[1]
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const { exp } = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as {
      exp?: number
    }
    return typeof exp === 'number' ? exp - Date.now() / 1000 : Infinity
  } catch {
    return Infinity
  }
}

interface ApiConfig {
  baseURL: string
  token?: string
  refreshToken?: string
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
  /** Ciclo 76: segundos para poder pedir otro código de verificación. */
  retryAfter?: number
  /**
   * Ciclo 89: el cuerpo entero de la respuesta, para los errores que traen
   * algo más que el mensaje (el `cuenta_cliente` del alta trae a quién es).
   */
  datos?: Record<string, unknown>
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
  private refreshToken: string | null
  /** Quién persiste los tokens nuevos tras un refresh silencioso (authStore). */
  private onTokenRefresh?: (token: string, refreshToken: string) => void | Promise<void>
  /** Un solo refresh en vuelo: la rotación revoca el anterior, y dos a la vez
   *  harían perder el que llegara segundo. */
  private refreshEnVuelo: Promise<boolean> | null = null

  constructor(config: ApiConfig) {
    this.baseURL = config.baseURL.replace(/\/+$/, '')
    this.token = config.token ?? null
    this.refreshToken = config.refreshToken ?? null
  }

  setToken(token: string | null) {
    this.token = token
  }

  getToken(): string | null {
    return this.token
  }

  getRefreshToken(): string | null {
    return this.refreshToken
  }

  setRefreshToken(token: string | null) {
    this.refreshToken = token
  }

  setTokens(token: string | null, refreshToken: string | null) {
    this.token = token
    this.refreshToken = refreshToken
  }

  setTokenRefreshHandler(handler: (token: string, refreshToken: string) => void | Promise<void>) {
    this.onTokenRefresh = handler
  }

  /**
   * Cambia el refresh (rotativo, 30 días) por un acceso nuevo + otro refresh.
   *
   * Devuelve false si el refresh murió (venció, ya se usó o la sesión se
   * invalidó): en ese caso la app vuelve al login, no hay nada que renovar.
   */
  /**
   * El token de acceso, renovado antes si vence en menos de un minuto (ciclo 80).
   *
   * Es para quien hace `fetch` por su cuenta —subidas multipart, descargas de
   * archivos, `<Image>` con cabecera— y por eso no pasa por el reintento de
   * `request` ante un 401. Con un acceso de 15 minutos, el token que una
   * pantalla tenía guardado puede estar vencido cuando el usuario sube la foto.
   */
  async getValidToken(): Promise<string | null> {
    if (!this.token || segundosHastaVencer(this.token) < MARGEN_VENCIMIENTO_S) {
      if (this.refreshToken) await this.intentarRefresh()
    }
    return this.token
  }

  /**
   * Renovar la sesión desde fuera de una petición (ciclo 80): el socket cuando
   * el servidor rechaza su token y la tarea de ubicación en segundo plano. Es
   * el mismo refresh compartido, así que no compite con las peticiones.
   */
  refreshSession(): Promise<boolean> {
    return this.intentarRefresh()
  }

  private async intentarRefresh(): Promise<boolean> {
    if (!this.refreshToken) return false
    if (!this.refreshEnVuelo) {
      this.refreshEnVuelo = this.hacerRefresh().finally(() => {
        this.refreshEnVuelo = null
      })
    }
    return this.refreshEnVuelo
  }

  private async hacerRefresh(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseURL}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken: this.refreshToken }),
      })
      if (!res.ok) return false
      const data = (await res.json()) as { token: string; refreshToken: string }
      this.token = data.token
      this.refreshToken = data.refreshToken
      await this.onTokenRefresh?.(data.token, data.refreshToken)
      return true
    } catch {
      return false
    }
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
    intento = 0,
  ): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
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
        const payload = (await response.json().catch(() => null)) as
          | { error?: string; code?: string; retryAfterMinutes?: number; retryAfter?: number }
          | null

        if (response.status === 401 && intento === 0 && (path === '/auth/me' || !path.startsWith('/auth/'))) {
          if (await this.intentarRefresh()) {
            return this.request<T>(method, path, body, options, intento + 1)
          }
        }

        throw {
          status: response.status,
          message: payload?.error ?? `HTTP ${response.status}: ${response.statusText}`,
          code: payload?.code,
          retryAfterMinutes: payload?.retryAfterMinutes,
          retryAfter: payload?.retryAfter,
          datos: payload ?? undefined,
        } as ApiError
      }

      // 204 no trae cuerpo: `json()` lanzaría y el catch lo tomaría por un
      // error de red, con reintentos incluidos (ciclo 80, `/auth/logout`).
      if (response.status === 204) return undefined as T
      return (await response.json()) as T
    } catch (err) {
      // Retry solo en errores de red (timeout/abort), no en HTTP errors.
      const isNetworkError = !(err && typeof err === 'object' && 'status' in err)
      if (isNetworkError && intento < MAX_RETRIES) {
        const delay = RETRY_BASE_MS * Math.pow(2, intento)
        console.log(`[API] ${method} ${path} retry ${intento + 1}/${MAX_RETRIES} en ${delay}ms`)
        clearTimeout(timeout)
        await new Promise(r => setTimeout(r, delay))
        return this.request<T>(method, path, body, options, intento + 1)
      }

      const status = (err as { status?: number } | null)?.status
      if (status !== undefined && options?.silentStatuses?.includes(status)) {
        console.log(`[API] ${method} ${path} → ${status} (esperado)`)
      } else if (status !== undefined && status >= 400 && status < 500) {
        // 2026-11-09: un 4xx es el servidor contestando una regla o una
        // validación (penalidad, "no estás en línea", datos inválidos), y la
        // pantalla ya lo muestra. Con `console.error` el modo desarrollo pintaba
        // la pantalla roja de LogBox por algo que no es un fallo.
        console.log(`[API] ${method} ${path} → ${status}:`, (err as { message?: string })?.message)
      } else {
        console.error(`[API] ${method} ${path} error:`, err)
      }
      if (err && typeof err === 'object' && 'status' in err && 'message' in err) {
        throw err
      }
      // Timeout or network error — queue if applicable
      if (shouldQueueRequest(path, method)) {
        // Sin `Authorization`: la cola se guarda en disco sin cifrar, y al
        // sincronizar se usa el token del momento, no este (ciclo 80).
        const { Authorization: _sinToken, ...headersSinToken } = headers
        getQueueManager().enqueueRest({
          url: path,
          method: method as 'POST' | 'PUT' | 'DELETE',
          body: (body ?? {}) as Record<string, unknown>,
          headers: headersSinToken,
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

  async delete<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('DELETE', path, body)
  }
}

export { ApiService }
export type { ApiConfig, ApiError }
