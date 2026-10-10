import { useEffect, useRef } from 'react'
import { useNetworkStatus } from './useNetworkStatus'
import { useOfflineSync } from './useOfflineSync'
import { processQueueOnReconnect } from '../queue/syncProcessor'
import { useAuthStore } from '../store/authStore'
import { API_BASE_URL, apiService } from '../services'

export function useAutoQueueSync() {
  const { isConnected } = useNetworkStatus()
  const wasOffline = useRef(false)

  // Sincroniza la cola de offlineStorage (incluye CHAT_MESSAGE del chat E2EE)
  // en toda la app, no solo en pantallas de driver: el chat no tiene TTL y la
  // cola quedaría huérfana si el cliente cierra la conversación sin red.
  useOfflineSync()

  useEffect(() => {
    if (!isConnected) {
      wasOffline.current = true
      return
    }
    if (wasOffline.current) {
      wasOffline.current = false
      processQueueOnReconnect(
        API_BASE_URL,
        () => useAuthStore.getState().token,
        () => apiService.refreshSession(),
      )
    }
  }, [isConnected])
}
