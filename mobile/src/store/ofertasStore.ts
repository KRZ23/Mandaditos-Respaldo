import { create } from 'zustand'
import type { Bid } from '../services'

/**
 * Las ofertas que le están llegando al cliente, esté donde esté (ciclo 69).
 *
 * El ciclo 68 hizo que el evento llegara; esto es lo que decide si se le
 * planta delante. La hoja aparece sobre cualquier pantalla, así que hace falta
 * saber tres cosas además de la lista:
 *
 *   - **Silenciados**: pedidos cuya pantalla ya muestra las ofertas. Tapar con
 *     una hoja la lista que el usuario está mirando sería estorbarle.
 *   - **Descartados**: el usuario cerró la hoja de ese pedido. No vuelve a
 *     saltar hasta que llegue una oferta *nueva* — insistir con la misma es lo
 *     que hace que la gente aprenda a cerrar sin leer.
 *   - **Rubro** del pedido, para saber a qué seguimiento llevarlo: el de
 *     Courier y el de mandados son pantallas distintas.
 */

interface OfertasState {
  /** Ofertas vivas por pedido, precio ascendente. */
  porPedido: Record<string, Bid[]>
  /** `true` mientras la pantalla de ese pedido ya las esté mostrando. */
  silenciados: Record<string, true>
  /** `true` desde que el usuario cierra la hoja hasta que llega otra oferta. */
  descartados: Record<string, true>
  /** `MERCHANT` o `ERRAND`, para saber a qué pantalla mandarlo. */
  rubroPorPedido: Record<string, string>

  agregar: (bid: Bid) => void
  quitar: (orderId: string, bidId: string) => void
  /** Se queda solo con las que no vencieron. Devuelve si cambió algo. */
  podar: () => void
  descartar: (orderId: string) => void
  silenciar: (orderId: string) => void
  reanudar: (orderId: string) => void
  registrarRubro: (orderId: string, kind: string | undefined) => void
  olvidarPedido: (orderId: string) => void
  reset: () => void
}

/** Precio ascendente, empate por quien ofertó antes — igual que el servidor. */
function ordenar(lista: Bid[]): Bid[] {
  return [...lista].sort(
    (a, b) =>
      a.amount - b.amount || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )
}

export const useOfertasStore = create<OfertasState>((set) => ({
  porPedido: {},
  silenciados: {},
  descartados: {},
  rubroPorPedido: {},

  agregar: (bid) =>
    set((state) => {
      const actuales = state.porPedido[bid.orderId] ?? []
      // Una oferta nueva reabre la hoja que se cerró: es información que no
      // había cuando la cerró.
      const { [bid.orderId]: _yaNo, ...descartados } = state.descartados
      return {
        porPedido: {
          ...state.porPedido,
          [bid.orderId]: ordenar([...actuales.filter((b) => b.id !== bid.id), bid]),
        },
        descartados,
      }
    }),

  quitar: (orderId, bidId) =>
    set((state) => ({
      porPedido: {
        ...state.porPedido,
        [orderId]: (state.porPedido[orderId] ?? []).filter((b) => b.id !== bidId),
      },
    })),

  podar: () =>
    set((state) => {
      const ahora = Date.now()
      const siguiente: Record<string, Bid[]> = {}
      let cambio = false
      for (const [orderId, lista] of Object.entries(state.porPedido)) {
        const vivas = lista.filter((b) => new Date(b.expiresAt).getTime() > ahora)
        if (vivas.length !== lista.length) cambio = true
        siguiente[orderId] = vivas
      }
      return cambio ? { porPedido: siguiente } : {}
    }),

  descartar: (orderId) =>
    set((state) => ({ descartados: { ...state.descartados, [orderId]: true } })),

  silenciar: (orderId) =>
    set((state) => ({ silenciados: { ...state.silenciados, [orderId]: true } })),

  reanudar: (orderId) =>
    set((state) => {
      const { [orderId]: _fuera, ...resto } = state.silenciados
      return { silenciados: resto }
    }),

  registrarRubro: (orderId, kind) =>
    set((state) =>
      kind ? { rubroPorPedido: { ...state.rubroPorPedido, [orderId]: kind } } : {},
    ),

  olvidarPedido: (orderId) =>
    set((state) => {
      const { [orderId]: _a, ...porPedido } = state.porPedido
      const { [orderId]: _b, ...descartados } = state.descartados
      const { [orderId]: _c, ...silenciados } = state.silenciados
      return { porPedido, descartados, silenciados }
    }),

  reset: () => set({ porPedido: {}, silenciados: {}, descartados: {}, rubroPorPedido: {} }),
}))

/**
 * El pedido cuya hoja toca mostrar ahora, o `null`.
 *
 * Solo uno a la vez: dos hojas apiladas no se pueden leer, y quien tiene dos
 * pedidos buscando repartidor a la vez es un caso de laboratorio. Gana el que
 * tenga la oferta más barata, que es la que más urge mirar.
 *
 * NO se pasa como selector a `useOfertasStore`: devuelve un objeto nuevo en
 * cada llamada y zustand compara por identidad. Se llama dentro de un `useMemo`
 * con los trozos de estado que sí son estables.
 */
export function pedidoConOfertasVisible(
  state: Pick<OfertasState, 'porPedido' | 'silenciados' | 'descartados'>,
): { orderId: string; bids: Bid[] } | null {
  let mejor: { orderId: string; bids: Bid[] } | null = null
  for (const [orderId, bids] of Object.entries(state.porPedido)) {
    if (bids.length === 0) continue
    if (state.silenciados[orderId] || state.descartados[orderId]) continue
    if (!mejor || bids[0].amount < mejor.bids[0].amount) mejor = { orderId, bids }
  }
  return mejor
}
