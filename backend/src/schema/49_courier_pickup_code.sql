-- ============================================================
-- 49 — COURIER: CÓDIGO DE RECOJO (ciclo 44)
-- ============================================================
-- El 39 dejó el hash del código de recojo (`pickup_code_hash`) pero no su ciclo
-- de vida: sin expiración ni momento de verificación, un hash huérfano no
-- sirve. Este archivo completa las tres columnas y sella la coherencia con
-- CHECKs, mismo patrón que el código de entrega (ciclo 35) y el de relevo
-- (ciclo 38): solo el hash en la base, TTL, y un solo uso.
--
-- Además siembra el motivo `INCIDENTE_LOCAL` en el DW: cuando el local no
-- puede cumplir, el pedido muere con ese `cancel_reason_code`, y la dimensión
-- tiene que saber leerlo o el informe de demanda perdida lo contaría como
-- "faltó flota" cuando lo que faltó fue la cocina.
-- ============================================================

ALTER TABLE merchant_orders
    ADD COLUMN IF NOT EXISTS pickup_code_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pickup_code_verified_at TIMESTAMPTZ;

COMMENT ON COLUMN merchant_orders.pickup_code_expires_at IS
    'Ciclo 44. Hasta cuándo vale el código de recojo (15 min). Después de eso hay que regenerarlo.';
COMMENT ON COLUMN merchant_orders.pickup_code_verified_at IS
    'Ciclo 44. Cuándo el repartidor presentó el código. Una vez verificado, el hash deja de valer: la verificación es de un solo uso.';

-- El hash y su vencimiento van juntos: un código sin fecha es un código que no
-- caduca. Las filas viejas (todo NULL) pasan el CHECK.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'merchant_orders_codigo_con_vencimiento'
          AND conrelid = 'merchant_orders'::regclass
    ) THEN
        ALTER TABLE merchant_orders ADD CONSTRAINT merchant_orders_codigo_con_vencimiento
            CHECK ((pickup_code_hash IS NULL) = (pickup_code_expires_at IS NULL));
    END IF;
END $$;

-- Verificado implica que había un código que verificar.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'merchant_orders_verificado_sin_codigo'
          AND conrelid = 'merchant_orders'::regclass
    ) THEN
        ALTER TABLE merchant_orders ADD CONSTRAINT merchant_orders_verificado_sin_codigo
            CHECK (pickup_code_verified_at IS NULL OR pickup_code_hash IS NOT NULL);
    END IF;
END $$;

-- ============================================================
-- El motivo en el DW
-- ============================================================
-- `es_perdida_de_demanda = false` a propósito: no faltó quien llevara el
-- pedido, faltó quien lo hiciera. Contarlo como demanda perdida ensuciaría la
-- métrica de cuándo ampliar la flota con un problema de cocina.
INSERT INTO dim_motivos_cancelacion
    (codigo_motivo, nombre_motivo, responsable, categoria, es_perdida_de_demanda, descripcion)
VALUES
    ('INCIDENTE_LOCAL', 'Incidente en el local', 'MERCHANT', 'PERCANCE', false,
     'El comercio no pudo cumplir el pedido (sin stock, cierre imprevisto u otro motivo con texto).')
ON CONFLICT (codigo_motivo) DO NOTHING;
