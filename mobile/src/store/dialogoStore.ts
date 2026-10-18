import { create } from 'zustand'

/**
 * Diálogos de confirmación propios de la app (ciclo 81).
 *
 * Reemplaza los últimos `Alert.alert` —cajas del sistema en medio de una
 * interfaz claymorphism, prohibidas desde el ciclo 29—. Vive fuera de React,
 * como `notify`, para poder llamarse desde hooks, stores y tareas:
 *
 *   if (await confirmar({ titulo: 'Cerrar sesión', mensaje: '…', aceptar: 'Salir', destructivo: true })) …
 *
 * El diálogo lo pinta `DialogoHost`, montado una vez en `App.tsx`.
 */

export interface OpcionesDialogo {
  titulo: string
  mensaje: string
  /** Texto del botón principal. */
  aceptar: string
  /** Texto del secundario. `null` = sin botón de cancelar (solo informar). */
  cancelar?: string | null
  /** Tiñe el botón principal de rojo. */
  destructivo?: boolean
  /**
   * Si tocar fuera o el botón atrás cierra (= cancelar). `false` para lo que
   * exige una respuesta explícita, como la divulgación de ubicación de Play.
   */
  cerrable?: boolean
}

interface Estado {
  actual: { opciones: OpcionesDialogo; resolver: (ok: boolean) => void } | null
}

export const useDialogoStore = create<Estado>(() => ({ actual: null }))

export function confirmar(opciones: OpcionesDialogo): Promise<boolean> {
  useDialogoStore.getState().actual?.resolver(false)
  return new Promise((resolver) => {
    useDialogoStore.setState({ actual: { opciones: { cancelar: 'Cancelar', cerrable: true, ...opciones }, resolver } })
  })
}

/** Un aviso con un solo botón. */
export function avisar(titulo: string, mensaje: string, aceptar = 'Entendido'): Promise<void> {
  return confirmar({ titulo, mensaje, aceptar, cancelar: null }).then(() => undefined)
}

export function cerrarDialogo(ok: boolean) {
  const actual = useDialogoStore.getState().actual
  useDialogoStore.setState({ actual: null })
  actual?.resolver(ok)
}
