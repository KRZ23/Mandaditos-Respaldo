-- ============================================================
-- 80 — INTEGRACIÓN CON COMANDAS: LA COMANDA AUTOMÁTICA (ciclo 82, parte 1)
-- ============================================================
-- Un pedido de comida pagado sale solo por las comanderas del local, si el
-- grupo conectó Comandas y ese local está emparejado con una sede. Sin
-- integración, nada cambia: el tablero del panel sigue siendo el camino.
--
-- La entrega NO se hace dentro del cobro: va por una cola (`outbox`) que vacía
-- un barrido. Si Comandas está caído, el cobro no puede fallar ni quedarse
-- esperando un timeout. Comandas es idempotente por `order_id`, así que un
-- reintento nunca imprime dos comandas.
--
-- La carta sincronizada (PLU, avisos, asistente) es la parte 2 del plan 82.
-- ============================================================

BEGIN;

-- Grupo ↔ empresa de Comandas. El token es de la empresa entera y se guarda
-- cifrado (`secretBox`, PAYMENT_TOKEN_KEY): con él se manda a imprimir.
CREATE TABLE IF NOT EXISTS group_integrations (
    group_id UUID PRIMARY KEY REFERENCES merchant_groups(id) ON DELETE CASCADE,
    base_url TEXT NOT NULL,
    token_sealed TEXT NOT NULL,
    tenant_name VARCHAR(120),
    -- ERROR: el token dejó de valer (lo revocaron en Comandas). Se sigue
    -- intentando: si lo regeneran y lo pegan de nuevo, vuelve a ACTIVE.
    status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ERROR')),
    linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    linked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    last_ok_at TIMESTAMPTZ,
    last_error TEXT
);
ALTER TABLE group_integrations ENABLE ROW LEVEL SECURITY;

-- Local ↔ sede. Un local sin sede emparejada sigue como hoy.
CREATE TABLE IF NOT EXISTS merchant_location_links (
    merchant_id UUID PRIMARY KEY REFERENCES merchants(id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES group_integrations(group_id) ON DELETE CASCADE,
    comandas_location_id UUID NOT NULL,
    comandas_location_name VARCHAR(120),
    -- La pausa automática la puso la integración: al volver a imprimir se
    -- levanta sola. Una pausa del dueño no se toca.
    auto_paused_at TIMESTAMPTZ,
    UNIQUE (group_id, comandas_location_id)
);
ALTER TABLE merchant_location_links ENABLE ROW LEVEL SECURITY;

-- La cola. Sin FK a `orders` a propósito: un pedido cancelado se BORRA (ciclo
-- 18) y su anulación todavía tiene que llegar a la cocina.
CREATE TABLE IF NOT EXISTS merchant_order_dispatch (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL,
    merchant_id UUID REFERENCES merchants(id) ON DELETE SET NULL,
    kind VARCHAR(8) NOT NULL CHECK (kind IN ('CREATE','CANCEL')),
    -- SKIPPED: ya no hacía falta (se canceló antes de salir, se desconectó).
    status VARCHAR(8) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','SKIPPED')),
    attempts SMALLINT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT,
    comandas_order_id UUID,
    -- Lo que dice Comandas de la impresión: none | pending | printed | failed.
    print_status VARCHAR(8),
    printed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ,
    UNIQUE (order_id, kind)
);
CREATE INDEX IF NOT EXISTS merchant_order_dispatch_pendientes_idx
    ON merchant_order_dispatch (next_attempt_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS merchant_order_dispatch_por_local_idx
    ON merchant_order_dispatch (merchant_id, created_at DESC);
ALTER TABLE merchant_order_dispatch ENABLE ROW LEVEL SECURITY;

-- La anulación sale sola, venga de donde venga la cancelación: el local
-- (incidente), el admin, un reembolso total, o el borrado del pedido. Va en la
-- base por la misma razón que `menu_version` (47): una ruta nueva que cancele
-- no puede olvidarse de avisar a la cocina.
CREATE OR REPLACE FUNCTION fn_anular_comanda() RETURNS TRIGGER AS $$
DECLARE v_order RECORD;
BEGIN
    v_order := COALESCE(NEW, OLD);
    IF TG_OP = 'UPDATE' AND NOT (NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED') THEN
        RETURN NULL;
    END IF;
    INSERT INTO merchant_order_dispatch (order_id, merchant_id, kind)
    SELECT d.order_id, d.merchant_id, 'CANCEL'
      FROM merchant_order_dispatch d
     WHERE d.order_id = v_order.id AND d.kind = 'CREATE' AND d.status <> 'SKIPPED'
    ON CONFLICT (order_id, kind) DO NOTHING;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_anular_comanda ON orders;
CREATE TRIGGER trg_anular_comanda AFTER UPDATE OF status OR DELETE ON orders
    FOR EACH ROW WHEN (OLD.order_kind = 'MERCHANT')
    EXECUTE FUNCTION fn_anular_comanda();

REVOKE EXECUTE ON FUNCTION fn_anular_comanda() FROM PUBLIC;

COMMIT;
