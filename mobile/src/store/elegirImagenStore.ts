import { create } from 'zustand'

/**
 * Elegir una imagen con la hoja propia de la app (ciclo 81).
 *
 * Antes cada pantalla resolvía esto a su manera: la foto de perfil con un
 * `Alert.alert` de opciones —una caja del sistema en medio de la interfaz, lo
 * que el ciclo 29 prohibió—, y el resto pidiendo el permiso de galería y
 * avisando con un toast si lo negaban. Ahora hay una sola hoja, montada una vez
 * en la raíz (`ElegirImagenHost`), y se llama desde cualquier hook o pantalla:
 *
 *   const uri = await elegirImagen({ titulo: 'Foto de perfil', camara: true, galeria: true })
 *
 * Devuelve la URI elegida, o `null` si el usuario cerró la hoja o el selector.
 */

export interface OpcionExtra {
  label: string
  destructivo?: boolean
  onPress: () => void
}

export interface OpcionesElegirImagen {
  titulo: string
  descripcion?: string
  /** Ofrecer "Tomar foto". */
  camara?: boolean
  /** Ofrecer "Elegir de la galería". */
  galeria?: boolean
  /**
   * Saltar las opciones e ir directo a una: la foto del encargo es solo con
   * cámara. Igual pasa por la hoja si el permiso está negado.
   */
  directo?: 'camara' | 'galeria'
  /** Recorte cuadrado en el selector (avatar). */
  recorteCuadrado?: boolean
  /** 0-1. Por defecto 0.8. */
  calidad?: number
  /** Una acción más, como "Quitar foto". */
  extra?: OpcionExtra
}

interface Estado {
  pedido: { opciones: OpcionesElegirImagen; resolver: (uri: string | null) => void } | null
}

export const useElegirImagenStore = create<Estado>(() => ({ pedido: null }))

export function elegirImagen(opciones: OpcionesElegirImagen): Promise<string | null> {
  // Una sola a la vez: si había otra abierta, se cierra como cancelada.
  useElegirImagenStore.getState().pedido?.resolver(null)
  return new Promise((resolver) => {
    useElegirImagenStore.setState({ pedido: { opciones, resolver } })
  })
}

/** Lo usa la hoja para cerrar con un resultado. */
export function terminarElegirImagen(uri: string | null) {
  const pedido = useElegirImagenStore.getState().pedido
  useElegirImagenStore.setState({ pedido: null })
  pedido?.resolver(uri)
}
