-- ============================================================
-- Chat cliente ↔ local y fecha de cierre de pedidos y reembolsos (2026-11-15)
-- ============================================================
-- Ver plan/100-chat-comercio-y-reembolso.md.
BEGIN;

-- Cuándo terminó el pedido (entregado, confirmado o cancelado). El chat con el
-- local se cierra contando desde aquí, y antes no había dónde leerlo.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION fn_orders_closed_at() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED')
       AND NEW.closed_at IS NULL
       AND NEW.status IS DISTINCT FROM OLD.status THEN
        NEW.closed_at := now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_orders_closed_at ON orders;
CREATE TRIGGER trg_orders_closed_at BEFORE UPDATE OF status ON orders
    FOR EACH ROW EXECUTE FUNCTION fn_orders_closed_at();

-- Los anteriores quedan cerrados desde que se crearon: su chat no se abre.
UPDATE orders SET closed_at = created_at AT TIME ZONE 'UTC'
 WHERE closed_at IS NULL AND status IN ('DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED');

-- Cuándo se terminó de devolver el dinero. Lo pone la base en cualquier camino
-- (Mercado Pago, comprobante del local o del admin).
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION fn_refunds_completed_at() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'DONE' AND OLD.status IS DISTINCT FROM 'DONE' AND NEW.completed_at IS NULL THEN
        NEW.completed_at := now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_refunds_completed_at ON refunds;
CREATE TRIGGER trg_refunds_completed_at BEFORE UPDATE OF status ON refunds
    FOR EACH ROW EXECUTE FUNCTION fn_refunds_completed_at();

UPDATE refunds SET completed_at = created_at WHERE status = 'DONE' AND completed_at IS NULL;

-- El chat con el local. NO es cifrado de punta a punta (a diferencia del chat
-- con el repartidor): lo atiende todo el equipo del local desde el panel y
-- sirve de prueba si hay un reclamo. Lo dice la política de privacidad.
CREATE TABLE IF NOT EXISTS merchant_chat_messages (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id             UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    merchant_id          UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    sender_id            UUID NOT NULL REFERENCES users(id),
    sender_side          VARCHAR(8) NOT NULL CHECK (sender_side IN ('CLIENT', 'MERCHANT')),
    body                 TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
    client_msg_id        VARCHAR(64) NOT NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_by_client_at    TIMESTAMPTZ,
    read_by_merchant_at  TIMESTAMPTZ,
    -- El comprobante de una devolución, publicado solo al subirlo el local.
    -- La imagen se sirve con sesión (GET /orders/:id/refunds/:refundId/proof).
    refund_id            UUID REFERENCES refunds(id) ON DELETE SET NULL,
    UNIQUE (sender_id, client_msg_id)
);
CREATE INDEX IF NOT EXISTS merchant_chat_por_pedido_idx ON merchant_chat_messages (order_id, created_at);
CREATE INDEX IF NOT EXISTS merchant_chat_por_local_idx ON merchant_chat_messages (merchant_id, created_at DESC);
ALTER TABLE merchant_chat_messages ENABLE ROW LEVEL SECURITY;

COMMIT;
