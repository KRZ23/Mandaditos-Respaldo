import { useEffect, useState } from 'react'

/**
 * Cuánto tarda en responder un botón que aparece de golpe (2026-12-01).
 *
 * Las ofertas entran sobre el mapa sin aviso. Si el cliente estaba tocando ahí
 * justo en ese momento, el toque caía en "Rechazar" o "Aceptar" sin que hubiera
 * leído nada: en producción hubo un rechazo un segundo después de llegar la
 * oferta, y el mandado se canceló enseguida. Durante este rato los botones se
 * ven atenuados y no hacen nada.
 */
export const TOQUE_ARMADO_MS = 1000

export function useToqueArmado(ms: number = TOQUE_ARMADO_MS): boolean {
  const [armado, setArmado] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setArmado(true), ms)
    return () => clearTimeout(id)
  }, [ms])
  return armado
}
