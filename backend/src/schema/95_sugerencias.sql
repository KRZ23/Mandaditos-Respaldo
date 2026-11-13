-- ============================================================
-- 95 — Sugerir el traspaso al repartidor más cercano (plan 93, fase 3)
-- ============================================================
-- Cuando un repartidor suelta un mandado, se le ofrece primero al más cercano
-- que puede tomarlo, uno por vez y por una ventana corta. Cada fila es una de
-- esas ofertas del sistema y cómo terminó: además de ordenar el flujo, es lo que
-- permite medir cuántas se aceptan y en cuánto.
--
-- Una sola PENDING por pedido (índice único parcial): mientras exista, el
-- pedido no se anuncia a la flota ni aparece en la bolsa de los demás.
-- CASCADE: cancelar un mandado lo borra (ciclo 18) y sin la cascada fallaría.
BEGIN;

CREATE TABLE IF NOT EXISTS order_suggestions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES users(id),
    rank SMALLINT NOT NULL,
    distance_m INTEGER,
    suggested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    outcome VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (outcome IN ('PENDING','ACCEPTED','DECLINED','EXPIRED','SUPERSEDED')),
    responded_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS order_suggestions_una_pendiente
    ON order_suggestions (order_id) WHERE outcome = 'PENDING';
CREATE INDEX IF NOT EXISTS order_suggestions_por_vencer
    ON order_suggestions (expires_at) WHERE outcome = 'PENDING';
CREATE INDEX IF NOT EXISTS order_suggestions_por_repartidor
    ON order_suggestions (driver_id, outcome);

-- Solo el backend (patrón de las tablas nuevas).
ALTER TABLE order_suggestions ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE order_suggestions IS
    'Plan 93: traspaso ofrecido por el sistema a un repartidor cercano, uno por vez. PENDING retiene el pedido para él.';

COMMIT;
