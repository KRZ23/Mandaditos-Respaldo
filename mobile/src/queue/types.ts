export interface QueueConfig {
  maxRetries: number
  ttlMs: number
  backoffBaseMs: number
  backoffMaxMs: number
}

export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  maxRetries: 3,
  ttlMs: 300000,
  backoffBaseMs: 1000,
  backoffMaxMs: 8000,
}

export const QUEUEABLE_OPERATIONS = [
  '/orders',
  '/orders/',
  '/gps/online',
] as const

export const NON_QUEUEABLE_PATTERNS = [
  '/orders/',
  '/payments/',
  '/gps/drivers',
  '/auth/',
  // Merchant checkout (/merchants/:id/checkout) is already excluded: it's not
  // in QUEUEABLE_OPERATIONS and the queue only enqueues what it's told about.
] as const

export const QUEUEABLE_ACTIONS = ['/accept', '/delivery-status', '/status'] as const
