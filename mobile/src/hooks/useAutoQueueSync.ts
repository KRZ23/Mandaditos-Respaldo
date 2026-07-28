import { useEffect, useRef } from 'react'
import { useNetworkStatus } from './useNetworkStatus'
import { processQueueOnReconnect } from '../queue/syncProcessor'
import { useAuthStore } from '../store/authStore'
import { API_BASE_URL } from '../services'

export function useAutoQueueSync() {
  const { isConnected } = useNetworkStatus()
  const wasOffline = useRef(false)

  useEffect(() => {
    if (!isConnected) {
      wasOffline.current = true
      return
    }
    if (wasOffline.current) {
      wasOffline.current = false
      processQueueOnReconnect(API_BASE_URL, () => useAuthStore.getState().token)
    }
  }, [isConnected])
}
