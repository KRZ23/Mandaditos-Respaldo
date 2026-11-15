import type { BandaDeTarifa } from '../services'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Coordinates, Order, PaymentMethod } from '../types'
import {
  DEFAULT_DELIVERY_MODE,
  DEFAULT_RECIPIENT_TYPE,
  type DeliveryMode,
  type ErrandCategory,
  type RecipientType,
} from '../config/errandDetails'

/**
 * Paso del flujo de pedido: dónde recoger, dónde entregar, el detalle, y
 * —una vez creado— la espera en el mapa hasta que un repartidor lo tome.
 *
 * `extras` es hijo de `details`: la hoja de "Detalles de la entrega" (ciclo 23).
 * Va como paso y no como modal porque la hoja ya cambia de contenido según el
 * paso; un `Modal` encima del bottom sheet pelea con sus gestos en Android.
 */
/**
 * Mandados vivos a la vez por cliente (2026-11-12). Espejo de
 * `MAX_ACTIVE_ORDERS_PER_CLIENT` del backend, que es quien manda: si cambia allá
 * sin cambiar acá, el servidor responde `too_many_active` y la app lo avisa.
 * Los pedidos de Courier no cuentan.
 */
export const MAX_MANDADOS_VIVOS = 5

export type ErrandStep = 'pickup' | 'delivery' | 'details' | 'extras' | 'price' | 'searching'

interface ErrandDraftState {
  step: ErrandStep
  pickupAddress: string
  pickupCoords: Coordinates | null
  deliveryAddress: string
  deliveryCoords: Coordinates | null
  description: string
  fee: number
  // ── Detalles de la solicitud (ciclo 23) ──
  deliveryMode: DeliveryMode
  itemCategory: ErrandCategory | null
  /** Quien entrega el encargo en el origen. Vacío = el propio cliente. */
  senderPhone: string
  /** Quien lo recibe, que puede no ser el cliente. */
  recipientPhone: string
  driverNotes: string
  /** Para quién es el mandado (ciclo 26). */
  recipientType: RecipientType
  /** Por quién pregunta el repartidor al entregar. Obligatorio con `OTHER`. */
  recipientName: string
  /**
   * Ciclo 70. La banda de tarifa que devolvió el servidor para este par de
   * puntos: piso, sugerido y desde dónde es "más de lo normal".
   */
  tarifa: BandaDeTarifa | null
  /** Ciclo 73: los km que midió OSRM. Viajan al crear para que el servidor los acote. */
  routeKm: number | null
  /**
   * Si el cliente ya tocó el precio a mano. Mientras sea `false`, una
   * sugerencia nueva puede pisar el número; después, no — nada peor que
   * escribir un precio y que la app lo cambie sola.
   */
  feeTocado: boolean
  /** Método de pago seleccionado en la hoja de oferta (YAPE, PLIN, EFECTIVO). */
  paymentMethod: PaymentMethod
  /** Si el destinatario paga el envío al recibir. */
  recipientPays: boolean
  /** Pedido ya creado que espera repartidor. Solo se usa en el paso `searching`. */
  searchingOrderId: string | null
  /** Epoch ms en que empezó la espera. Persistido para que el cronómetro
   *  sobreviva al cierre de la app en vez de reiniciarse en cero. */
  searchingStartedAt: number | null

  /**
   * 2026-11-12: vuelve a la espera de un mandado que ya existe (el cliente puede
   * tener varios). Carga sus direcciones y su tarifa para dibujar la ruta, y el
   * cronómetro arranca desde que se creó, no desde ahora.
   */
  retomarEspera: (order: Order) => void
  setStep: (step: ErrandStep) => void
  setPickup: (address: string, coords: Coordinates | null) => void
  setDelivery: (address: string, coords: Coordinates | null) => void
  setDescription: (description: string) => void
  setFee: (fee: number) => void
  /** La pone el servidor. No marca el precio como tocado por el cliente. */
  aplicarTarifa: (banda: BandaDeTarifa, routeKm?: number) => void
  setDeliveryMode: (mode: DeliveryMode) => void
  /** Volver a tocar la categoría elegida la deselecciona: es opcional. */
  setItemCategory: (category: ErrandCategory | null) => void
  setSenderPhone: (phone: string) => void
  setRecipientPhone: (phone: string) => void
  setDriverNotes: (notes: string) => void
  /** Cambiar a `SELF` limpia el nombre del tercero. Del teléfono se ocupa la hoja. */
  setRecipientType: (type: RecipientType) => void
  setRecipientName: (name: string) => void
  setPaymentMethod: (method: PaymentMethod) => void
  setRecipientPays: (pays: boolean) => void
  /** Pasa a la espera en el mapa conservando los puntos, para poder dibujarlos. */
  startSearching: (orderId: string) => void
  reset: () => void
}

/** Clave de AsyncStorage. Cambiarla descarta los borradores guardados. */
const STORAGE_KEY = 'errand-draft'
/**
 * Subir esto invalida lo guardado cuando cambia la forma del borrador.
 *
 * Los campos del ciclo 23 NO la subieron, a propósito: descartar el borrador
 * puede tirar un `searching` con un mandado vivo en el servidor, y el cliente
 * perdería la pantalla de espera de un pedido que sigue existiendo. El `merge`
 * de abajo (`{...current, ...saved}`) ya deja los valores por defecto en los
 * campos que un JSON viejo no trae.
 */
const STORAGE_VERSION = 1

/**
 * Ciclo 19: la tarifa es el precio TOTAL del mandado, lo único que paga el
 * cliente. Ya no es un extra sobre el precio de un producto.
 *
 * Sin tope (D2): el cliente puede ofrecer lo que quiera por un encargo urgente
 * o pesado, pero nunca bajar del mínimo. Debe coincidir con
 * `backend/src/config/pricing.ts` — el backend valida el mismo mínimo.
 */
export const DEFAULT_FEE = 5
export const MIN_FEE = 3
export const FEE_STEP = 0.5
/** Solo para la barra de progreso del stepper: no limita cuánto se puede ofrecer. */
export const FEE_BAR_MAX = 30

const EMPTY_DRAFT = {
  step: 'pickup' as ErrandStep,
  pickupAddress: '',
  pickupCoords: null,
  deliveryAddress: '',
  deliveryCoords: null,
  description: '',
  fee: DEFAULT_FEE,
  deliveryMode: DEFAULT_DELIVERY_MODE,
  itemCategory: null,
  senderPhone: '',
  recipientPhone: '',
  driverNotes: '',
  recipientType: DEFAULT_RECIPIENT_TYPE,
  recipientName: '',
  tarifa: null as BandaDeTarifa | null,
  routeKm: null as number | null,
  feeTocado: false,
  paymentMethod: 'EFECTIVO' as PaymentMethod,
  recipientPays: false,
  searchingOrderId: null,
  searchingStartedAt: null,
}

/**
 * Borrador del mandado en curso.
 *
 * Vive en un store y no en la pantalla porque ahora el mapa es el tab de
 * inicio: cambiar de tab para mirar los pedidos y volver no puede borrar el
 * punto que el usuario acaba de elegir en el mapa.
 *
 * Persistido en AsyncStorage: cerrar la app a mitad del alta ya no borra las
 * direcciones cargadas, y sobre todo no deja huérfana la espera —un mandado
 * creado y esperando repartidor seguía vivo en el servidor mientras la app
 * volvía al primer paso como si nada—.
 *
 * La rehidratación es asíncrona: el store arranca vacío y el estado guardado
 * llega un tick después. Quien dependa de eso debe tolerar ese instante; el
 * "sembrado" de la ubicación en HomeScreen ya lo hace, porque comprueba
 * `pickupCoords` antes de escribir y la rehidratación gana igual.
 *
 * Lo guardado NO es la fuente de verdad del pedido: al volver a `searching` el
 * HomeScreen contrasta el estado real contra el servidor, así que un mandado
 * ya aceptado, entregado o cancelado no deja la espera girando.
 */
export const useErrandDraftStore = create<ErrandDraftState>()(
  persist(
    (set) => ({
      ...EMPTY_DRAFT,

      setStep: (step) => set({ step }),
      setPickup: (pickupAddress, pickupCoords) => set({ pickupAddress, pickupCoords }),
      // Otro destino es otra distancia: la banda anterior ya no vale, y el
      // precio vuelve a poder sugerirse.
      setDelivery: (deliveryAddress, deliveryCoords) =>
        set({ deliveryAddress, deliveryCoords, tarifa: null, routeKm: null, feeTocado: false }),
      setDescription: (description) => set({ description }),
      setFee: (fee) => set({ fee, feeTocado: true }),

      aplicarTarifa: (tarifa, routeKm) =>
        set((state) => ({
          tarifa,
          routeKm: routeKm ?? state.routeKm,
          fee: state.feeTocado ? state.fee : tarifa.sugerido,
        })),
      setDeliveryMode: (deliveryMode) => set({ deliveryMode }),
      setItemCategory: (itemCategory) => set({ itemCategory }),
      setSenderPhone: (senderPhone) => set({ senderPhone }),
      setRecipientPhone: (recipientPhone) => set({ recipientPhone }),
      setDriverNotes: (driverNotes) => set({ driverNotes }),
      // Al volver a "para mí" se borra el NOMBRE: el destinatario es quien
      // pide, y su nombre ya está en la cuenta.
      //
      // El TELÉFONO no se toca acá aunque también cambie con el tipo —vacío
      // para un tercero, el número registrado para uno mismo—. Escribirlo en
      // los dos sitios hacía parpadear el campo: el store lo limpiaba y la
      // hoja lo reponía un instante después. Manda `ErrandExtrasSheet`, que es
      // quien conoce el número de la cuenta.
      setRecipientType: (recipientType) =>
        set(recipientType === 'SELF'
          ? { recipientType, recipientName: '' }
          : { recipientType }),
      setRecipientName: (recipientName) => set({ recipientName }),
      setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
      setRecipientPays: (recipientPays) => set({ recipientPays }),
      retomarEspera: (order) =>
        set({
          ...EMPTY_DRAFT,
          step: 'searching',
          searchingOrderId: order.id,
          searchingStartedAt: Date.parse(order.createdAt) || Date.now(),
          pickupAddress: order.pickupAddress ?? '',
          pickupCoords:
            order.pickupLat != null && order.pickupLng != null
              ? { latitude: Number(order.pickupLat), longitude: Number(order.pickupLng) }
              : null,
          deliveryAddress: order.deliveryAddress ?? '',
          deliveryCoords:
            order.deliveryLat != null && order.deliveryLng != null
              ? { latitude: Number(order.deliveryLat), longitude: Number(order.deliveryLng) }
              : null,
          description: order.itemDescription ?? '',
          fee: Number(order.deliveryFee),
          feeTocado: true,
        }),
      startSearching: (orderId) =>
        set({ step: 'searching', searchingOrderId: orderId, searchingStartedAt: Date.now() }),
      reset: () => set(EMPTY_DRAFT),
    }),
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => AsyncStorage),
      // Solo los datos. Las acciones se recrean en cada arranque y guardarlas
      // dejaría funciones muertas en el JSON.
      partialize: (state) => ({
        step: state.step,
        pickupAddress: state.pickupAddress,
        pickupCoords: state.pickupCoords,
        deliveryAddress: state.deliveryAddress,
        deliveryCoords: state.deliveryCoords,
        description: state.description,
        fee: state.fee,
        // `feeTocado` sí; `tarifa` no. La banda depende de la hora: una
        // calculada a las 17:00 y rehidratada a las 23:00 mostraría un recargo
        // que ya no corresponde. Se vuelve a pedir al montar.
        feeTocado: state.feeTocado,
        deliveryMode: state.deliveryMode,
        itemCategory: state.itemCategory,
        senderPhone: state.senderPhone,
        recipientPhone: state.recipientPhone,
        driverNotes: state.driverNotes,
        recipientType: state.recipientType,
        recipientName: state.recipientName,
        paymentMethod: state.paymentMethod,
        recipientPays: state.recipientPays,
        searchingOrderId: state.searchingOrderId,
        searchingStartedAt: state.searchingStartedAt,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ErrandDraftState>
        // Un `searching` sin id de pedido no se puede resolver contra el
        // servidor: la pantalla quedaría esperando algo que no sabe identificar.
        // Puede pasar si el proceso muere entre crear el pedido y guardar.
        const isOrphanSearch = saved.step === 'searching' && !saved.searchingOrderId
        // 2026-11-15. Si se cerró la app eligiendo el recojo, al volver el punto
        // arranca donde la persona está ahora, no donde estaba la última vez
        // (lo siembra HomeScreen). Más adelante en el alta se conserva todo:
        // ese punto ya lo eligió a propósito.
        if (!saved.step || saved.step === 'pickup' || isOrphanSearch) {
          delete saved.pickupCoords
          delete saved.pickupAddress
        }
        return {
          ...current,
          ...saved,
          ...(isOrphanSearch
            ? { step: 'pickup' as ErrandStep, searchingOrderId: null, searchingStartedAt: null }
            : {}),
        }
      },
    },
  ),
)
