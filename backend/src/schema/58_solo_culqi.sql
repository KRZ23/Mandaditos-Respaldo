-- ============================================================
-- 58 — SOLO CULQI: fuera el rastro de Stripe
-- ============================================================
-- La plataforma quedó con una sola pasarela. Stripe nunca llegó a producción
-- —el ciclo 09 lo dejó en standby y el 44 cableó Culqi— pero dejó el nombre
-- puesto en la columna que guarda el identificador del cargo, y un nombre
-- equivocado en una tabla de pagos es de las cosas que se leen mal a las tres
-- de la mañana.
--
-- El destino ya existía: `provider_payment_id`, que el ciclo de Yape/Plin
-- (migración 08) agregó justamente para "el ID del pago en el proveedor". Se
-- consolida ahí y la columna con nombre de Stripe desaparece.
--
-- Además: los pagos EN LA APP son solo del módulo Courier. Un mandado se
-- acuerda y se cobra fuera de la app, así que su fila de `payments` es un
-- registro contable, no un cobro con pasarela.

-- 1. Mudar lo que hubiera. `provider_payment_id` manda si las dos tienen algo:
--    es la que escriben los webhooks vigentes.
UPDATE payments
   SET provider_payment_id = stripe_payment_intent_id
 WHERE provider_payment_id IS NULL
   AND stripe_payment_intent_id IS NOT NULL;

-- 2. Fuera la columna. Ningún índice, vista ni trigger la referencia: las
--    menciones a Stripe que quedan en el esquema son comentarios sobre los
--    códigos de estado históricos (AUTHORIZED/CAPTURED/REFUNDED), no la columna.
ALTER TABLE payments DROP COLUMN IF EXISTS stripe_payment_intent_id;

-- 3. El proveedor por defecto ya no es una pasarela que no usamos.
ALTER TABLE payments ALTER COLUMN provider SET DEFAULT 'CULQI';
UPDATE payments SET provider = 'CULQI' WHERE provider = 'STRIPE';

COMMENT ON COLUMN payments.provider IS
    'Pasarela que procesó el cobro. Hoy siempre CULQI; el histórico puede traer STRIPE o TAYPI.';
COMMENT ON COLUMN payments.provider_payment_id IS
    'Identificador del cargo o de la orden QR en la pasarela (chr_… / ord_… en Culqi). NULL mientras no se haya emitido ninguno: es la marca de "todavía no se cobró nada".';
