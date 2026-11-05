// La pantalla de carga entre "sesión abierta" y el mapa del cliente.
//
// La monta el `RootNavigator` mientras `usePostAuthStore.pending` está
// encendido (lo enciende `abrirSesion`). Corre las tareas que el mapa necesita
// para pintarse de forma útil, en paralelo, y al terminar apaga `pending`: el
// navegador cambia solo al mapa, con un fundido.
//
// Qué bloquea y qué no, y por qué: docs/loading_states_policy.md §2.

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler } from 'react-native'
import { LoadingScreen } from './LoadingScreen'
import {
  LOADING_MIN_VISIBLE_MS,
  SLOW_LOAD_THRESHOLD_MS,
  TASK_RETRY_DELAYS_MS,
  TASK_TIMEOUT_MS,
  type LoadingMode,
} from './loadingConfig'
import { PostAuthBootstrap, type BootstrapTask } from '../../services/postAuthBootstrap'
import { usePostAuthStore } from '../../store/postAuthStore'
import { useAuthStore } from '../../store/authStore'
import { useOrderStore } from '../../store/orderStore'
import { precalentarUbicacion } from '../../hooks/useDeviceLocation'
import { notify } from '../../store/feedbackStore'

/**
 * Lo más que se espera a la ubicación. Es una mejora —el mapa abre centrado en
 * la persona en vez de en Paita y moverse—, no un requisito: pasado esto se
 * sigue, y la coordenada entra igual cuando llegue.
 */
const LOCATION_SOFT_CAP_MS = 2_000

const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Lo que el mapa del cliente necesita antes de mostrarse. */
export function tareasDelCliente(): BootstrapTask[] {
  return [
    {
      // Si tiene un mandado en curso, el mapa abre con su seguimiento y su
      // aviso; sin la lista, abriría en "pedir" y saltaría un instante después.
      id: 'pedidos',
      run: () => useOrderStore.getState().preloadOrders(),
    },
    {
      // Solo si el permiso ya estaba dado: el diálogo es del mapa.
      id: 'ubicacion',
      run: async () => {
        await Promise.race([precalentarUbicacion().catch(() => null), esperar(LOCATION_SOFT_CAP_MS)])
      },
    },
  ]
}

export function PostAuthLoadingScreen() {
  const [mode, setMode] = useState<LoadingMode>('normal')
  const bootRef = useRef<PostAuthBootstrap | null>(null)

  useEffect(() => {
    const boot = new PostAuthBootstrap({
      tasks: tareasDelCliente(),
      minVisibleMs: LOADING_MIN_VISIBLE_MS,
      slowMs: SLOW_LOAD_THRESHOLD_MS,
      taskTimeoutMs: TASK_TIMEOUT_MS,
      retryDelaysMs: TASK_RETRY_DELAYS_MS,
      onPhase: (phase) => {
        if (phase === 'slow') setMode('slow')
        else if (phase === 'running') setMode('normal')
        else if (phase === 'done') usePostAuthStore.getState().finish()
        else if (phase === 'session-error') {
          // No es la red: reintentar no arregla nada. Se cierra limpio y se
          // vuelve al login con el mismo aviso que usa el resto de la app.
          notify.warning('Tu sesión venció. Vuelve a iniciar sesión')
          void useAuthStore.getState().logout()
        }
      },
    })
    bootRef.current = boot
    boot.start()
    return () => boot.cancel()
  }, [])

  // Atrás deshabilitado mientras carga (Android). En iOS no hay gesto: la
  // pantalla es la raíz del navegador.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => sub.remove()
  }, [])

  const reintentar = useCallback(() => bootRef.current?.retry(), [])

  return <LoadingScreen mode={mode} onRetry={reintentar} />
}
