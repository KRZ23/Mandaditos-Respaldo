// ============================================================
// MANDADITOS SAC - Parámetros del comercio (ciclo 44)
// ============================================================
// Fuente única de los números del catálogo y del corte. Antes de que existiera
// este archivo, la tentación era escribirlos en la consulta y en la pantalla, y
// el ciclo 19 ya pagó ese precio con el rango de la tarifa duplicado en cuatro
// sitios.

/** Radio por defecto de un comercio nuevo, en kilómetros. */
export const DEFAULT_DELIVERY_RADIUS_KM = Number(process.env.MERCHANT_RADIUS_KM ?? 5)

/** Minutos de preparación por defecto si el comercio no dice otra cosa. */
export const DEFAULT_PREP_MINUTES = Number(process.env.MERCHANT_PREP_MINUTES ?? 20)

/**
 * Margen sobre el tiempo de preparación para calcular el corte de pedidos.
 *
 * El corte NO es la hora de cierre: si cierran 22:00 y entra un pedido de 25
 * minutos a las 21:58, la cocina sigue prendida a las 22:23 y el comercio va a
 * incumplir con toda la razón. El margen cubre el rato entre que la comida está
 * lista y alguien la recoge.
 */
export const DEFAULT_CLOSE_MARGIN_MINUTES = Number(process.env.MERCHANT_CLOSE_MARGIN ?? 10)

/** Tope de pausa temporal: "vuelvo en 30 min" no puede ser "vuelvo en marzo". */
export const MAX_PAUSE_MINUTES = Number(process.env.MERCHANT_MAX_PAUSE_MINUTES ?? 240)

/** Cuántos comercios devuelve el catálogo por página. */
export const CATALOG_PAGE_SIZE = Number(process.env.MERCHANT_PAGE_SIZE ?? 30)

/**
 * Zona horaria del negocio.
 *
 * El horario del comercio se guarda como `TIME` sin zona —"abre a las 8"— y hay
 * que compararlo contra la hora LOCAL, no contra UTC. En Perú (UTC-5) hacerlo
 * mal cierra los comercios cinco horas antes, y es el mismo error que el ciclo
 * 38 ya pagó con `order_audit.created_at`.
 */
export const BUSINESS_TIMEZONE = process.env.BUSINESS_TIMEZONE ?? 'America/Lima'

/**
 * Rubros que no preparan nada: el producto se baja de la estantería.
 *
 * Solo el restaurante tiene cocina. Un comercio de cualquier otro rubro nace
 * con despacho inmediato (ciclo 63): su pedido sale a la flota al confirmarse
 * en vez de hacer esperar una preparación que no existe.
 */
export function despachoInmediatoPorRubro(kind: string): boolean {
  return kind !== 'RESTAURANTE'
}

/**
 * Pedido rápido (plan 93): un comercio sin cocina (`immediate_dispatch`) pasa su
 * pedido a LISTO apenas se confirma el pago, para que el cliente ponga la
 * dirección sin esperar a que alguien toque "Listo" en el panel. `false` vuelve
 * al comportamiento anterior (todo comercio espera su botón).
 */
export const QUICK_ORDER_AUTO_READY = process.env.QUICK_ORDER_AUTO_READY !== 'false'

/**
 * 2026-11-12: el checkout de un comercio sin cocina exige al menos un
 * repartidor activo y libre (409 `sin_repartidores`). `false` lo apaga.
 */
export const QUICK_ORDER_REQUIRE_DRIVER = process.env.QUICK_ORDER_REQUIRE_DRIVER !== 'false'

/**
 * Los minutos de preparación que ve el cliente en el catálogo (plan 93). Un
 * comercio sin cocina con el pedido rápido activo no prepara: 0, y la app lo
 * muestra como "Sin espera". El valor guardado no se toca (el panel lo sigue
 * mostrando y editando). `alias` es el de la tabla `merchants`.
 */
export function sqlPrepVisible(alias: string): string {
  return QUICK_ORDER_AUTO_READY
    ? `(CASE WHEN ${alias}.immediate_dispatch THEN 0 ELSE ${alias}.default_prep_minutes END)`
    : `${alias}.default_prep_minutes`
}

/**
 * ¿Puede la flota ver este pedido? Un mandado sí; un pedido de comercio, solo
 * pagado (ciclo 81).
 *
 * Los comercios sin cocina (`immediate_dispatch`, ciclo 63) publican el pedido
 * apenas se crea, y se crea ANTES de pagar. Sin este filtro la bolsa, el
 * anuncio por push y las ofertas veían comida que nadie había pagado: un
 * repartidor podía salir a recoger algo que el cliente iba a abandonar en la
 * pantalla de pago. La cocina ya filtraba por pagado (ciclo 47); la flota no.
 *
 * Fragmento SQL para incrustar: `alias` es el de la tabla `orders`.
 */
export function sqlVisibleParaFlota(alias: string): string {
  return `(${alias}.order_kind IS DISTINCT FROM 'MERCHANT' OR (${alias}.payment_status = 'paid' AND NOT ${alias}.courier_delivery_pending))`
}
