import { useEffect, useRef, useCallback, useState } from 'react'
import { useNetworkStatus } from './useNetworkStatus'
import { notificationService } from '../services/notifications'
import { getPendingEvents, markAsSynced, getQueueSize, addEvent as addToQueue } from '../lib/offlineStorage'
import { apiService } from '../services'
import type { OfflineEventType } from '../lib/offlineStorage'

interface SyncState {
  isSyncing: boolean
  pendingCount: number
  totalCount: number
}

const BASE_DELAY = 1000
const MAX_DELAY = 30000

// El hook se usa en varias pantallas a la vez; el guard tiene que ser de módulo
// y no de instancia, o cada copia sincroniza (y notifica) por su cuenta.
let syncInFlight = false

async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function useOfflineSync() {
  const { isConnected } = useNetworkStatus()
  const [syncState, setSyncState] = useState<SyncState>({ isSyncing: false, pendingCount: 0, totalCount: 0 })
  const syncingRef = useRef(false)
  const retryRef = useRef(0)

  const updateCounts = useCallback(async () => {
    const { total, pending } = await getQueueSize()
    setSyncState((prev) => ({ ...prev, pendingCount: pending, totalCount: total }))
  }, [])

  const sync = useCallback(async () => {
    if (syncInFlight || syncingRef.current || !isConnected) return
    syncInFlight = true
    syncingRef.current = true
    setSyncState((prev) => ({ ...prev, isSyncing: true }))

    try {
      const pendingEvents = await getPendingEvents()

      // Nada en la cola: no hay nada que sincronizar ni que anunciar.
      if (pendingEvents.length === 0) {
        await updateCounts()
        return
      }

      for (const event of pendingEvents) {
        let success = false

        for (let attempt = 0; !success && attempt < 5; attempt++) {
          try {
            await apiService.post('/offline/sync', [event])
            await markAsSynced([event.id])
            success = true
            retryRef.current = 0
          } catch {
            const wait = Math.min(BASE_DELAY * Math.pow(2, attempt), MAX_DELAY)
            await delay(wait)
          }
        }
      }

      await updateCounts()

      const { pending } = await getQueueSize()
      if (pending === 0) {
        notificationService.sendLocalNotification(
          'Sincronización completada',
          'Tus datos se han sincronizado correctamente',
          { type: 'sync_complete', message: 'Sincronización completada' },
        )
      }
    } finally {
      syncInFlight = false
      syncingRef.current = false
      setSyncState((prev) => ({ ...prev, isSyncing: false }))
    }
  }, [isConnected, updateCounts])

  const enqueue = useCallback(async (type: OfflineEventType, payload: Record<string, unknown>) => {
    await addToQueue({
      id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      payload,
      createdAt: new Date().toISOString(),
    })
    await updateCounts()
  }, [updateCounts])

  useEffect(() => {
    updateCounts()
  }, [isConnected, updateCounts])

  useEffect(() => {
    if (isConnected) {
      sync()
    }
  }, [isConnected, sync])

  return {
    ...syncState,
    isConnected,
    enqueue,
    forceSync: sync,
  }
}
