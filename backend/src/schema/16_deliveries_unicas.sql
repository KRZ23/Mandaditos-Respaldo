-- ============================================================
-- 16 — UNA ENTREGA POR PEDIDO
-- ============================================================
-- `POST /orders/:id/accept` leía el estado y después escribía, sin lock. Dos
-- repartidores que tocaban Aceptar a la vez pasaban los dos y el pedido
-- terminaba con dos filas en `deliveries`: dos personas yendo al mismo recojo,
-- y las consultas que hacen JOIN con `deliveries` devolviendo el pedido
-- duplicado.
--
-- La ruta ya comprueba el estado dentro del propio UPDATE, así que la ventana
-- se cerró en la aplicación. Esto es la red debajo: aunque aparezca otro camino
-- que inserte en `deliveries`, la base no deja pasar el segundo.
--
-- Verificado antes de aplicar: cero pedidos con más de una fila.
-- ============================================================

ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_order_id_unico UNIQUE (order_id);
