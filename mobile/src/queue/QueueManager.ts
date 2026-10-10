import AsyncStorage from '@react-native-async-storage/async-storage'
import NetInfo from '@react-native-community/netinfo'
import type { QueuedRequest, QueuedSocketEvent } from '../ws/types'
import type { QueueConfig } from './types'
import { DEFAULT_QUEUE_CONFIG } from './types'

const STORAGE_KEY = '@mandaditos:request_queue'

export class QueueManager {
  private static instance: QueueManager
  private restQueue: QueuedRequest[] = []
  private socketQueue: QueuedSocketEvent[] = []
  private config: QueueConfig
  private isProcessing = false
  private onStatusChange?: (online: boolean, queueSize: number) => void

  private constructor(config?: Partial<QueueConfig>) {
    this.config = { ...DEFAULT_QUEUE_CONFIG, ...config }
    this.loadQueue()
    this.setupConnectivityListener()
  }

  static getInstance(config?: Partial<QueueConfig>): QueueManager {
    if (!QueueManager.instance) {
      QueueManager.instance = new QueueManager(config)
    }
    return QueueManager.instance
  }

  setStatusChangeCallback(cb: (online: boolean, queueSize: number) => void) {
    this.onStatusChange = cb
  }

  // ── REST Queue ──

  enqueueRest(request: Omit<QueuedRequest, 'id' | 'timestamp' | 'retryCount' | 'maxRetries' | 'ttl'>): string {
    const id = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const item: QueuedRequest = {
      ...request,
      id,
      timestamp: Date.now(),
      retryCount: 0,
      maxRetries: this.config.maxRetries,
      ttl: this.config.ttlMs,
    }
    this.restQueue.push(item)
    this.saveQueue()
    this.notifyStatus()
    return id
  }

  /**
   * Vacía las dos colas (ciclo 80). Lo llama el logout: lo encolado es del
   * usuario que se fue, y al sincronizar saldría con el token del que entra,
   * en su nombre.
   */
  async clear(): Promise<void> {
    this.restQueue = []
    this.socketQueue = []
    await this.saveQueue()
    this.notifyStatus()
  }

  // ── Socket Queue ──

  enqueueSocket(event: string, payload: Record<string, unknown>): void {
    if (event === 'driver:gps') {
      this.socketQueue = this.socketQueue.filter(e => e.event !== 'driver:gps')
    }
    this.socketQueue.push({
      event,
      payload,
      timestamp: Date.now(),
    })
  }

  // ── Processing ──

  async processRestQueue(sendFn: (req: QueuedRequest) => Promise<boolean>): Promise<void> {
    if (this.isProcessing || this.restQueue.length === 0) return
    this.isProcessing = true

    await this.cleanupExpired()

    while (this.restQueue.length > 0) {
      const item = this.restQueue[0]

      try {
        const success = await sendFn(item)
        if (success) {
          this.restQueue.shift()
          this.saveQueue()
        } else {
          item.retryCount++
          if (item.retryCount >= item.maxRetries) {
            this.restQueue.shift()
            this.saveQueue()
          } else {
            this.restQueue.shift()
            this.restQueue.push(item)
            this.saveQueue()
            await this.delay(this.getBackoffDelay(item.retryCount))
          }
        }
      } catch {
        item.retryCount++
        if (item.retryCount >= item.maxRetries) {
          this.restQueue.shift()
          this.saveQueue()
        } else {
          this.restQueue.shift()
          this.restQueue.push(item)
          this.saveQueue()
          await this.delay(this.getBackoffDelay(item.retryCount))
        }
      }
    }

    this.isProcessing = false
    this.notifyStatus()
  }

  async processSocketQueue(emitFn: (event: string, payload: Record<string, unknown>) => void): Promise<void> {
    while (this.socketQueue.length > 0) {
      const item = this.socketQueue.shift()!
      emitFn(item.event, item.payload)
    }
  }

  // ── Getters ──

  getRestQueueSize(): number { return this.restQueue.length }
  getSocketQueueSize(): number { return this.socketQueue.length }
  getTotalQueueSize(): number { return this.restQueue.length + this.socketQueue.length }
  getRestQueue(): ReadonlyArray<QueuedRequest> { return this.restQueue }

  // ── Private Helpers ──

  private getBackoffDelay(retryCount: number): number {
    const delay = this.config.backoffBaseMs * Math.pow(2, retryCount)
    return Math.min(delay, this.config.backoffMaxMs)
  }

  private async cleanupExpired(): Promise<void> {
    const now = Date.now()
    this.restQueue = this.restQueue.filter(item => (now - item.timestamp) < item.ttl)
    await this.saveQueue()
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  private async loadQueue(): Promise<void> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY)
      if (stored) {
        this.restQueue = JSON.parse(stored)
      }
    } catch {
      this.restQueue = []
    }
  }

  private async saveQueue(): Promise<void> {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(this.restQueue))
    } catch {
      // Storage full or unavailable
    }
  }

  private setupConnectivityListener(): void {
    NetInfo.addEventListener(state => {
      const isOnline = state.isConnected ?? false
      this.notifyStatus()
    })
  }

  private notifyStatus(): void {
    this.onStatusChange?.(true, this.getTotalQueueSize())
  }
}
