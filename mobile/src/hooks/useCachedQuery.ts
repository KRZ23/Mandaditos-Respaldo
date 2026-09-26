import { useCallback, useEffect, useReducer, useRef, useState } from 'react'

interface Entrada {
  dato: unknown
  ts: number
}

/** Caché a nivel de módulo: sobrevive a que la pantalla se desmonte. */
const CACHE = new Map<string, Entrada>()

/** Peticiones en curso, para que dos montajes no pidan lo mismo a la vez. */
const EN_VUELO = new Map<string, Promise<unknown>>()

/** Cuánto vale un dato antes de refrescarlo. Igual que `courierStore`. */
const FRESH_MS = 5 * 60_000

/**
 * Borra lo cacheado cuyas claves empiecen con `prefijo`.
 *
 * Se llama después de escribir: si se asigna un turno, las listas guardadas
 * dejan de reflejar la realidad y hay que volver a pedirlas.
 */
export function invalidarCache(prefijo: string): void {
  for (const clave of [...CACHE.keys()]) {
    if (clave.startsWith(prefijo)) CACHE.delete(clave)
  }
}

interface Resultado<T> {
  dato: T | undefined
  /** Solo es cierto cuando no hay nada que mostrar todavía. */
  cargando: boolean
  fallo: boolean
  /** Fuerza una lectura nueva ignorando lo cacheado. */
  refrescar: () => void
  /** Vuelve a pedir solo si lo guardado ya venció. Para el foco de pantalla. */
  revalidar: () => void
}

/**
 * Lee datos por clave y los recuerda entre cambios de filtro.
 *
 * Cada filtro de las pantallas de admin volvía a pedir todo y dejaba la lista
 * en blanco con un spinner encima, incluso al regresar a un filtro recién
 * visto. Acá lo ya visto se pinta al instante y, si quedó viejo, se refresca
 * por detrás sin vaciar la pantalla.
 *
 * @param clave  identifica la consulta; incluí en ella filtro y página
 * @param pedir  la petición; se la vuelve a llamar al refrescar
 * @param activo `false` la deja quieta, para pedir solo cuando haga falta
 */
export function useCachedQuery<T>(
  clave: string,
  pedir: () => Promise<T>,
  activo = true,
): Resultado<T> {
  const [, redibujar] = useReducer((n: number) => n + 1, 0)
  const [fallo, setFallo] = useState(false)
  // `pedir` suele ser una lambda nueva en cada render; guardarla en una
  // referencia evita que el efecto se dispare por eso.
  const pedirRef = useRef(pedir)
  pedirRef.current = pedir

  const entrada = CACHE.get(clave)
  const dato = entrada?.dato as T | undefined

  const ejecutar = useCallback(
    async (forzar: boolean) => {
      const actual = CACHE.get(clave)
      if (!forzar && actual && Date.now() - actual.ts < FRESH_MS) return

      // Si otra instancia ya la pidió, se espera esa misma promesa.
      let promesa = EN_VUELO.get(clave)
      if (!promesa || forzar) {
        promesa = pedirRef.current()
        EN_VUELO.set(clave, promesa)
      }

      setFallo(false)
      try {
        const res = await promesa
        CACHE.set(clave, { dato: res, ts: Date.now() })
      } catch {
        setFallo(true)
      } finally {
        EN_VUELO.delete(clave)
        redibujar()
      }
    },
    [clave],
  )

  useEffect(() => {
    if (!activo) return
    let vivo = true
    // `redibujar` en un componente desmontado no rompe, pero se evita igual.
    ejecutar(false).finally(() => {
      if (!vivo) return
    })
    return () => {
      vivo = false
    }
  }, [clave, activo, ejecutar])

  const refrescar = useCallback(() => {
    void ejecutar(true)
  }, [ejecutar])

  const revalidar = useCallback(() => {
    void ejecutar(false)
  }, [ejecutar])

  return {
    dato,
    // Con datos viejos a la vista no se declara "cargando": taparlos con un
    // spinner es justamente lo que se quería evitar.
    cargando: dato === undefined && !fallo && activo,
    fallo,
    refrescar,
    revalidar,
  }
}
