-- ============================================================
-- 27 — CALIFICACIONES Y PERFIL PÚBLICO DEL REPARTIDOR (ciclo 34)
-- ============================================================
-- Hasta acá, el repartidor era un nombre y un teléfono que aparecía solo
-- mientras había un pedido activo, y el cliente no tenía forma de decir cómo
-- le fue con él. El perfil del repartidor mostraba "--" en lugar de números
-- porque no había de dónde sacarlos.
--
-- `driver_reviews` es OLTP puro: una review por pedido (UNIQUE sobre order_id)
-- con rating 1..5 y comentario opcional. RLS activada sin políticas (patrón
-- order_messages/order_audit): solo el backend expresa, el API de PostgREST
-- no ve la tabla.
--
-- El DW y los triggers NO se tocan: una calificación no es un monto
-- financiero, y `fn_sincronizar_pedido`/`fn_sincronizar_pago` solo copian
-- dinero desde `payments`. La consistencia de la review la garantiza el
-- endpoint, no un trigger.
--
-- `vehicle_plate` ya existe en `users` (fue parte de esta migración); el
-- script queda idempotente por si se corre contra una base que no la tenga.
-- ============================================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS vehicle_plate VARCHAR(20);

-- ON DELETE CASCADE no es comodidad: el ciclo 18 BORRA el pedido al
-- cancelarlo. Sin la cascada, cancelar un mandado ya calificado fallaría por
-- clave foránea (mismo patrón que order_bids).
CREATE TABLE IF NOT EXISTS driver_reviews (
    id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id   UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    driver_id  UUID NOT NULL REFERENCES users(id),
    client_id  UUID NOT NULL REFERENCES users(id),
    rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment    TEXT,
    created_at TIMESTAMP DEFAULT now()
);

-- El perfil público del repartidor lista sus reviews y su rating.
CREATE INDEX IF NOT EXISTS driver_reviews_driver_id_idx ON driver_reviews (driver_id);

-- RLS activada sin políticas = denegar todo al rol anon (mismo patrón que
-- order_messages y order_audit: las tablas privadas no se exponen).
ALTER TABLE driver_reviews ENABLE ROW LEVEL SECURITY;
