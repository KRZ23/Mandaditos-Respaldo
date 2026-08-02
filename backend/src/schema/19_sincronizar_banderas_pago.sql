-- ============================================================
-- 19 — Las dos banderas de pago dejan de contradecirse
-- ============================================================
-- El mismo hecho —si el mandado está pagado— se guarda en dos sitios que nadie
-- reconciliaba, y con dos escritores que no se ven entre sí:
--
--   · `orders.payment_status` ('pending' | 'paid' | 'failed')
--     La escriben los webhooks de las pasarelas (stripe-webhook, taypi-webhook)
--     DIRECTO contra Supabase, sin pasar por el backend Express. Es la que lee
--     la app.
--   · `payments.status` ('PENDING' | 'PAID' | 'VOIDED', ver script 17)
--     La escribe el backend Express al confirmar la entrega. La app no la lee.
--
-- Resultado medido antes de aplicar esto: 4 de 10 pedidos en desacuerdo, y en
-- las dos direcciones.
--
--   32f8bc6c  orders=paid     payments=PENDING   el webhook cobró; el backend
--                                                nunca se enteró
--   ad5c538a  orders=pending  payments=PAID      el backend dio por cobrado; el
--                                                webhook nunca dijo paid
--   da47ca53  orders=pending  payments=VOIDED    cancelados: `orders` se quedó
--   622c5fdd                                     diciendo "pendiente"
--
-- Unificar en una sola columna obligaría a tocar las Edge Functions ya
-- desplegadas y los cuatro sitios de la app que leen `paymentStatus`. Se
-- resuelve donde ambos escritores confluyen —la base— con dos triggers que se
-- propagan el valor. Así da igual quién escriba: quedan coherentes siempre,
-- incluso si mañana aparece otro escritor.
-- ============================================================

-- ── Equivalencias ──
-- PENDING ↔ pending · PAID ↔ paid · VOIDED ↔ failed
--
-- `VOIDED` (anulado sin cobro) cae en 'failed' porque `orders.payment_status`
-- no tiene un valor propio para eso. No es exacto —anular no es que el pago
-- fallara— pero un mandado cancelado se borra (ciclo 18), así que esa fila casi
-- nunca sobrevive para que la diferencia importe.

CREATE OR REPLACE FUNCTION fn_pago_a_pedido()
RETURNS TRIGGER AS $$
DECLARE
    v_destino TEXT;
BEGIN
    v_destino := CASE NEW.status
        WHEN 'PAID' THEN 'paid'
        WHEN 'VOIDED' THEN 'failed'
        WHEN 'PENDING' THEN 'pending'
        WHEN 'FAILED' THEN 'failed'
        ELSE NULL
    END;

    -- `IS DISTINCT FROM` corta la recursión: el trigger gemelo va a escribir de
    -- vuelta el mismo valor, ese UPDATE no cambia nada y no dispara otra vuelta.
    IF v_destino IS NOT NULL THEN
        UPDATE orders SET payment_status = v_destino
        WHERE id = NEW.order_id AND payment_status IS DISTINCT FROM v_destino;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_pedido_a_pago()
RETURNS TRIGGER AS $$
DECLARE
    v_destino TEXT;
BEGIN
    v_destino := CASE NEW.payment_status
        WHEN 'paid' THEN 'PAID'
        WHEN 'failed' THEN 'VOIDED'
        WHEN 'pending' THEN 'PENDING'
        ELSE NULL
    END;

    -- Un pago ya dado por cobrado no vuelve a "pendiente" porque el webhook
    -- llegue tarde con otro valor: el dinero ya se recibió.
    IF v_destino IS NOT NULL AND NOT (v_destino = 'PENDING') THEN
        UPDATE payments SET status = v_destino
        WHERE order_id = NEW.id AND status IS DISTINCT FROM v_destino;
    ELSIF v_destino = 'PENDING' THEN
        UPDATE payments SET status = 'PENDING'
        WHERE order_id = NEW.id AND status = 'PENDING';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pago_a_pedido ON payments;
CREATE TRIGGER trg_pago_a_pedido
    AFTER INSERT OR UPDATE OF status ON payments
    FOR EACH ROW EXECUTE FUNCTION fn_pago_a_pedido();

DROP TRIGGER IF EXISTS trg_pedido_a_pago ON orders;
CREATE TRIGGER trg_pedido_a_pago
    AFTER UPDATE OF payment_status ON orders
    FOR EACH ROW EXECUTE FUNCTION fn_pedido_a_pago();

-- ── Los que ya estaban en desacuerdo ──
-- Regla: si CUALQUIERA de las dos afirma que se pagó, se pagó. Las dos son
-- afirmaciones positivas hechas por sistemas distintos —el webhook confirma
-- dinero real en la pasarela; el backend confirma que el cliente dio la entrega
-- por buena— y ninguna se inventa un cobro. Al revés sí habría riesgo: dar por
-- impago algo cobrado hace que el repartidor lo cobre dos veces.

UPDATE payments p SET status = 'PAID'
FROM orders o
WHERE o.id = p.order_id AND o.payment_status = 'paid' AND p.status <> 'PAID';

UPDATE orders o SET payment_status = 'paid'
FROM payments p
WHERE p.order_id = o.id AND p.status = 'PAID' AND o.payment_status <> 'paid';

UPDATE orders o SET payment_status = 'failed'
FROM payments p
WHERE p.order_id = o.id AND p.status = 'VOIDED' AND o.payment_status <> 'failed';

COMMENT ON COLUMN orders.payment_status IS
  'pending | paid | failed. Espejo de payments.status, sincronizado por trigger en ambos sentidos (ciclo 22). Lo escriben tanto los webhooks de las pasarelas como el backend.';
