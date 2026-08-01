/**
 * El repartidor reporta un `DeliveryStatus`, pero el pedido se guarda con un
 * `OrderStatus`. La traducción vivía duplicada en el endpoint online
 * (`PUT /orders/:id/delivery-status`) y en el sync offline (`POST /offline/sync`),
 * que además la aplicaba con `if`/`else` encadenados y sin validar el valor.
 *
 * Ciclo 19: `PURCHASING`/`ARRIVED_TO_STORE` se renombraron a
 * `PICKED_UP`/`ARRIVED_TO_PICKUP` — bajo el modelo de recojo el repartidor no
 * compra nada. El rename de los datos va en `15_rename_estados.sql` y **tiene
 * que aplicarse antes** de desplegar este backend: si no, el trigger del DW
 * inserta `PICKED_UP` como fila nueva en `dim_estados_pedido` y parte la serie
 * histórica de `fact_pedidos` en dos claves.
 */
export const DELIVERY_TO_ORDER_STATUS: Record<string, string> = {
  ASSIGNED: 'ASSIGNED',
  ARRIVED_TO_PICKUP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
}
