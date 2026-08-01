/**
 * El repartidor reporta un `DeliveryStatus`, pero el pedido se guarda con un
 * `OrderStatus`. La traducción vivía duplicada en el endpoint online
 * (`PUT /orders/:id/delivery-status`) y en el sync offline (`POST /offline/sync`),
 * que además la aplicaba con `if`/`else` encadenados y sin validar el valor.
 *
 * `PURCHASING` significa "el repartidor recogió el encargo". El nombre viene del
 * modelo anterior, en el que compraba el producto en la tienda; se conserva
 * mientras no se ejecute el rename del ciclo 19, que exige migrar también
 * `dim_estados_pedido` para no partir la serie histórica del DW.
 */
export const DELIVERY_TO_ORDER_STATUS: Record<string, string> = {
  ASSIGNED: 'ASSIGNED',
  ARRIVED_TO_STORE: 'PURCHASING',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
}
