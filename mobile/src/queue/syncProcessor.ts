import { QueueManager } from './QueueManager'
import type { QueuedRequest } from '../ws/types'

let queueManager: QueueManager | null = null

export function getQueueManager(): QueueManager {
  if (!queueManager) {
    queueManager = QueueManager.getInstance()
  }
  return queueManager
}

export async function processQueueOnReconnect(
  apiBaseUrl: string,
  getToken: () => string | null,
  /**
   * Ciclo 80: renovar la sesión si el servidor rechaza el token. Lo encolado
   * puede esperar más que los 15 minutos que dura un acceso.
   */
  refresh?: () => Promise<boolean>,
): Promise<void> {
  const qm = getQueueManager()

  const enviar = (item: QueuedRequest): Promise<Response> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...item.headers,
    }
    const token = getToken()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
    return fetch(`${apiBaseUrl}${item.url}`, {
      method: item.method,
      headers,
      body: JSON.stringify(item.body),
    })
  }

  await qm.processRestQueue(async (item: QueuedRequest) => {
    try {
      let response = await enviar(item)
      if (response.status === 401 && refresh && (await refresh())) {
        response = await enviar(item)
      }
      return response.ok
    } catch {
      return false
    }
  })
}

export function shouldQueueRequest(url: string, method: string): boolean {
  if (method === 'GET') return false
  if (url.includes('/payments/')) return false

  if (url === '/orders' && method === 'POST') return true
  if (url.match(/\/orders\/[^/]+\/accept$/)) return true
  if (url.match(/\/orders\/[^/]+\/delivery-status$/)) return true
  if (url.match(/\/orders\/[^/]+\/status$/)) return true

  if (url === '/gps/online' && method === 'POST') return true

  return false
}
