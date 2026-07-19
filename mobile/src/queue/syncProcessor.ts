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
  getToken: () => string | null
): Promise<void> {
  const qm = getQueueManager()

  await qm.processRestQueue(async (item: QueuedRequest) => {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...item.headers,
      }

      const token = getToken()
      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }

      const response = await fetch(`${apiBaseUrl}${item.url}`, {
        method: item.method,
        headers,
        body: JSON.stringify(item.body),
      })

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
