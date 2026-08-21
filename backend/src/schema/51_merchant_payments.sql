-- ============================================================
-- 51 — COURIER: Pagos de comercio (ciclo 44, fase 7)
-- ============================================================
-- El cobro al cliente por la comida. El dinero entra DIRECTO a la cuenta
-- del comercio vía split en la pasarela: Mandaditos nunca retiene.
-- La tarifa de delivery se cobra en mano, fuera de la app.

CREATE TABLE IF NOT EXISTS merchant_charges (
    order_id UUID PRIMARY KEY REFERENCES orders(id),
    items_subtotal NUMERIC(10,2) NOT NULL,
    discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    charged_amount NUMERIC(10,2) NOT NULL,
    commission NUMERIC(10,2) NOT NULL,
    paid_to_merchant NUMERIC(10,2) NOT NULL,
    method VARCHAR(20) NOT NULL,
    provider VARCHAR(20) NOT NULL,
    provider_ref VARCHAR(120) NOT NULL UNIQUE,
    split_ref VARCHAR(120),
    status VARCHAR(12) NOT NULL CHECK (status IN ('PENDING','PAID','FAILED','REFUNDED')),
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Eventos crudos de la pasarela. Cada webhook se guarda ANTES de procesarlo.
-- Si el handler falla, se puede reprocesar sin pedir nada a la pasarela.
CREATE TABLE IF NOT EXISTS payment_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider VARCHAR(20) NOT NULL,
    event_id VARCHAR(120) NOT NULL,
    payload JSONB NOT NULL,
    processed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, event_id)
);

COMMENT ON TABLE merchant_charges IS
    'Ciclo 44. Lo cobrado en UN pedido de comercio. Inmutable. El dinero entra directo al comercio vía split.';
COMMENT ON TABLE payment_events IS
    'Ciclo 44. Eventos crudos de la pasarela. Guardados ANTES de procesar para poder reprocesar.';
