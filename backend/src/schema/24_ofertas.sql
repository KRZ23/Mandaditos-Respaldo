-- ============================================================
-- 24 — OFERTAS DE LOS REPARTIDORES (ciclo 27)
-- ============================================================
-- Hasta acá, aceptar un mandado lo asignaba en el acto: ganaba el primero que
-- tocaba el botón, aunque estuviera más lejos o hubiera otro dispuesto a
-- hacerlo por menos. El precio lo ponía el cliente y no se negociaba.
--
-- Con esta tabla, aceptar pasa a ser OFERTAR. El repartidor propone un precio
-- (o acepta el publicado, que es una oferta por el mismo monto) y el cliente
-- elige entre las que tiene delante. La asignación deja de ser una carrera y
-- pasa a ser una decisión.
--
-- La carrera entre dos repartidores desaparece —dos ofertas conviven sin
-- conflicto— pero la de la asignación sigue viva y se resuelve igual que antes:
-- `UPDATE orders ... WHERE status = 'PENDING_ASSIGNMENT'` dentro de la misma
-- sentencia, con `deliveries_order_id_unico` como red debajo.
-- ============================================================

CREATE TABLE IF NOT EXISTS order_bids (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- ON DELETE CASCADE no es comodidad: el ciclo 18 BORRA el pedido al
    -- cancelarlo. Sin la cascada, cancelar un mandado con ofertas falla por
    -- clave foránea, justo cuando más gente le está ofertando al cliente.
    order_id       UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    driver_id      UUID NOT NULL REFERENCES users(id),

    amount         DECIMAL(10,2) NOT NULL,

    -- Tarifa publicada en el momento de ofertar. El cliente puede subirla
    -- mientras espera, así que comparar después contra `orders.delivery_fee`
    -- diría que hubo contraoferta donde no la hubo.
    published_fee  DECIMAL(10,2) NOT NULL,

    status         VARCHAR(12) NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN','EXPIRED')),

    created_at     TIMESTAMP NOT NULL DEFAULT now(),
    expires_at     TIMESTAMP NOT NULL
);

-- Una oferta viva por repartidor y pedido. Re-ofertar retira la anterior e
-- inserta una fila nueva: cuesta lo mismo que un UPDATE del monto y deja el
-- historial del regateo, que es lo que después mide el almacén.
CREATE UNIQUE INDEX IF NOT EXISTS order_bids_una_viva
    ON order_bids (order_id, driver_id) WHERE status = 'PENDING';

-- La lista que ve el cliente y el barrido de expiración solo miran las vivas.
CREATE INDEX IF NOT EXISTS order_bids_pedido
    ON order_bids (order_id) WHERE status = 'PENDING';

-- Las ofertas vivas de un repartidor: se retiran al ganar otro mandado y al
-- salir de línea.
CREATE INDEX IF NOT EXISTS order_bids_repartidor
    ON order_bids (driver_id) WHERE status = 'PENDING';

-- RLS activada sin políticas = denegar todo al rol anon (mismo patrón
-- que users/orders; la agregaron ciclos después de crear la tabla).
ALTER TABLE order_bids ENABLE ROW LEVEL SECURITY;
