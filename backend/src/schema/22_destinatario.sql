-- ============================================================
-- 22 — ¿PARA TI O PARA OTRA PERSONA? (ciclo 26)
-- ============================================================
-- El sistema no sabía para quién era el mandado. Lo más cerca era
-- `recipient_phone` (ciclo 23): opcional, sin nombre, y del que solo se podía
-- INFERIR que el encargo era para un tercero si el cliente se molestaba en
-- llenarlo. Esa inferencia falla en los dos sentidos —hay quien pone su propio
-- número, y quien manda algo a su madre sin apuntar teléfono— y dejaba al
-- repartidor llegando a una puerta sin saber por quién preguntar.
--
-- `DEFAULT 'SELF'`: los pedidos que ya existen se leen como lo que se venía
-- asumiendo. NO se reinterpretan hacia atrás aunque tengan `recipient_phone`:
-- marcarlos 'OTHER' sería inventar una intención que el cliente nunca declaró.
--
-- Enum y no booleano, por lo mismo que `delivery_mode`: se lee solo en las
-- consultas y admite un tercer caso ('BUSINESS', recepción en un local) sin
-- migrar de tipo.
--
-- `recipient_name` es PII de alguien que ni siquiera usa la app: mismo trato
-- que `recipient_phone` en `mapOrder`.
-- ============================================================

ALTER TABLE orders
    ADD COLUMN recipient_type VARCHAR(10) NOT NULL DEFAULT 'SELF'
        CHECK (recipient_type IN ('SELF', 'OTHER')),
    ADD COLUMN recipient_name VARCHAR(100);
