-- ============================================================
-- 28 — CÓDIGO DE CONFIRMACIÓN DE ENTREGA
-- ============================================================
-- El cliente puede exigir un código de 6 dígitos para dar por entregado el
-- mandado: lo genera él, se lo dicta al repartidor EN PERSONA y el repartidor
-- lo ingresa en la app para poder marcar DELIVERED. Es la prueba de que la
-- entrega ocurrió cara a cara — la app no puede verificarlo sola.
--
-- En la base NUNCA va el código en plano: solo su SHA-256. El hash se arma
-- con `order_id:código`, así que un hash robado no sirve ni para adivinar el
-- código de este pedido ni para otro. El endpoint de generación devuelve el
-- código una sola vez; si el cliente lo pierde, regenera (invalida el viejo).
--
-- `delivery_code_verified_at` marca que el repartidor ya presentó el código
-- correcto. El paso a DELIVERED exige esa marca; al entregar, las tres
-- columnas se limpian (código de un solo uso).
-- ============================================================

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS delivery_code_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS delivery_code_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS delivery_code_verified_at TIMESTAMPTZ;

-- Un código vencido o ya usado no debe frenar la entrega: el repartidor que
-- intenta cerrar un pedido viejo no puede quedar atrapado. El filtro de
-- "activo" es `expires_at > now() AND verified_at IS NULL` en la consulta.
CREATE INDEX IF NOT EXISTS orders_delivery_code_active_idx
    ON orders (id)
    WHERE delivery_code_hash IS NOT NULL;
