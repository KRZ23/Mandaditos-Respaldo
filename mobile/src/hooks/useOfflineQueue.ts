import { useState, useEffect, useRef } from 'react'
import NetInfo from '@react-native-community/netinfo'
import { getQueueManager, processQueueOnReconnect } from '../queue/syncProcessor'

const API_BASE_URL = __DEV__ ? 'http://localhost:3000' : 'https://api.mandaditos.pe'

export function useOfflineQueue(getToken: () => string | null) {
  const [isOnline, setIsOnline] = useState(true)
  const [queueSize, setQueueSize] = useState(0)
  const [isSyncing, setIsSyncing] = useState(false)
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken

  useEffect(() => {
    const qm = getQueueManager()

    qm.setStatusChangeCallback((_online, size) => {
      setQueueSize(size)
    })

    const unsubscribe = NetInfo.addEventListener(async (state) => {
      const connected = state.isConnected ?? false
      setIsOnline(connected)

      if (connected) {
        setIsSyncing(true)
        try {
          await processQueueOnReconnect(API_BASE_URL, getTokenRef.current)
        } finally {
          setIsSyncing(false)
          setQueueSize(getQueueManager().getRestQueueSize())
        }
      }
    })

    setQueueSize(qm.getRestQueueSize())

    return () => {
      unsubscribe()
    }
  }, [])

  return { isOnline, queueSize, isSyncing }
}
