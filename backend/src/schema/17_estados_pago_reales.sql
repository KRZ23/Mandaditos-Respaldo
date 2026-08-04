-- ============================================================
-- 17 — payments.status pasa a describir lo que de verdad ocurre
-- ============================================================
-- Los tres estados venían del ciclo de vida de un pago con tarjeta en Stripe
-- (autorizar → capturar → reembolsar). Ese ciclo nunca existió acá:
--
--   · AUTHORIZED — Stripe Checkout se crea con `mode: "payment"`, que cobra de
--     una. Nunca hubo una autorización pendiente de captura. El valor marcaba,
--     en realidad, "pedido creado y todavía sin pagar", y se quedaba ahí aunque
--     el webhook ya hubiera confirmado el cobro.
--   · CAPTURED — se escribe al confirmar la entrega y no captura nada en
--     Stripe. Es una marca local con nombre de una operación que no ocurre.
--   · REFUNDED — no lo escribe ninguna ruta del backend. Hay dos filas con ese
--     valor, residuo de una versión anterior, y nadie devolvió dinero jamás.
--
-- Con la tarjeta en standby (ciclo 21) el 100% de los cobros son en mano, así
-- que lo único que importa registrar es si el repartidor cobró o no.
--
-- Mismo procedimiento que `15_rename_estados.sql`: los códigos viejos se dejan
-- en `dim_estados_pago` para no partir la serie histórica del DW, que ya los
-- referencia por clave.
-- ============================================================

-- Primero las filas nuevas de la dimensión: si los datos migraran antes, el
-- trigger `fn_sincronizar_pago` los insertaría solo, con categoría DESCONOCIDO.
INSERT INTO dim_estados_pago (codigo_estado, nombre_estado, categoria, descripcion) VALUES
    ('PENDING', 'Pendiente', 'PENDIENTE', 'El mandado existe y todavía no se pagó'),
    ('PAID',    'Pagado',    'PROCESADO', 'El cliente pagó: en mano al entregar, o por pasarela'),
    ('VOIDED',  'Anulado',   'RECHAZADO', 'El mandado se canceló sin que hubiera cobro')
ON CONFLICT (codigo_estado) DO NOTHING;

UPDATE payments SET status = 'PENDING' WHERE status = 'AUTHORIZED';
UPDATE payments SET status = 'PAID'    WHERE status = 'CAPTURED';
UPDATE payments SET status = 'VOIDED'  WHERE status = 'REFUNDED';

ALTER TABLE payments ALTER COLUMN status SET DEFAULT 'PENDING';

-- El trigger tiene que reconocer los códigos nuevos. Los viejos se conservan en
-- el CASE: si alguna vez reaparecen (una fila restaurada de un respaldo), deben
-- seguir cayendo en su categoría y no en DESCONOCIDO.
CREATE OR REPLACE FUNCTION fn_sincronizar_pago()
RETURNS TRIGGER AS $$
DECLARE
    v_estado_pago_key INTEGER;
BEGIN
    SELECT pago_estado_key INTO v_estado_pago_key
    FROM dim_estados_pago
    WHERE codigo_estado = NEW.status;

    IF v_estado_pago_key IS NULL THEN
        INSERT INTO dim_estados_pago (codigo_estado, nombre_estado, categoria, descripcion)
        VALUES (
            NEW.status,
            CASE NEW.status
                WHEN 'PENDING' THEN 'Pendiente'
                WHEN 'PAID' THEN 'Pagado'
                WHEN 'VOIDED' THEN 'Anulado'
                WHEN 'FAILED' THEN 'Fallido'
                -- Códigos del modelo Stripe, previos al ciclo 22.
                WHEN 'AUTHORIZED' THEN 'Autorizado'
                WHEN 'CAPTURED' THEN 'Capturado'
                WHEN 'REFUNDED' THEN 'Reembolsado'
                ELSE NEW.status
            END,
            CASE NEW.status
                WHEN 'PENDING' THEN 'PENDIENTE'
                WHEN 'PAID' THEN 'PROCESADO'
                WHEN 'VOIDED' THEN 'RECHAZADO'
                WHEN 'FAILED' THEN 'RECHAZADO'
                WHEN 'AUTHORIZED' THEN 'PENDIENTE'
                WHEN 'CAPTURED' THEN 'PROCESADO'
                WHEN 'REFUNDED' THEN 'RECHAZADO'
                ELSE 'DESCONOCIDO'
            END,
            NULL
        )
        RETURNING pago_estado_key INTO v_estado_pago_key;
    END IF;

    UPDATE fact_pedidos
    SET
        estado_pago_key = v_estado_pago_key,
        monto_total = COALESCE(NEW.total_amount, monto_total),
        comision_plataforma = NEW.platform_commission,
        ganancia_conductor = NEW.driver_earnings,
        fecha_actualizacion = now()
    WHERE pedido_id_original = NEW.order_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON COLUMN payments.status IS
  'PENDING | PAID | VOIDED. Describe si el mandado se cobró, no el ciclo de un PaymentIntent — ver plan/22-coherencia-datos.md.';
