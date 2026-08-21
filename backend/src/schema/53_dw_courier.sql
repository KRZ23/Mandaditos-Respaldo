-- ============================================================
-- 53 — DW: Dimensiones y hechos para Courier (ciclo 44)
-- ============================================================

-- Dimensión de comercios
CREATE TABLE IF NOT EXISTS dim_merchant (
    merchant_key SERIAL PRIMARY KEY,
    merchant_id UUID NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    kind VARCHAR(15) NOT NULL,
    address TEXT,
    commission_rate NUMERIC(5,4),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Dimensión de ítems del menú
CREATE TABLE IF NOT EXISTS dim_menu_item (
    menu_item_key SERIAL PRIMARY KEY,
    menu_item_id UUID NOT NULL UNIQUE,
    merchant_id UUID NOT NULL,
    name VARCHAR(120) NOT NULL,
    category_name VARCHAR(80),
    price NUMERIC(10,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Columnas nuevas en fact_pedidos para Courier
ALTER TABLE fact_pedidos
    ADD COLUMN IF NOT EXISTS merchant_key INTEGER REFERENCES dim_merchant(merchant_key),
    ADD COLUMN IF NOT EXISTS menu_item_key INTEGER REFERENCES dim_menu_item(menu_item_key),
    ADD COLUMN IF NOT EXISTS items_subtotal NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS promo_discount NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS charged_amount NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS commission_amount NUMERIC(10,2);

COMMENT ON COLUMN fact_pedidos.merchant_key IS 'Ciclo 44. FK a dim_merchant. NULL para pedidos ERRAND.';
COMMENT ON COLUMN fact_pedidos.items_subtotal IS 'Ciclo 44. Subtotal de ítems antes de descuentos. NULL para ERRAND.';
