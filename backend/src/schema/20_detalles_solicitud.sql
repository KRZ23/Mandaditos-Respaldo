-- ============================================================
-- 20 — DETALLES DE LA SOLICITUD (ciclo 23)
-- ============================================================
-- Un mandado se pedía con dos puntos, una descripción libre y un precio. El
-- repartidor aceptaba sabiendo dónde y cuánto, pero no qué lleva, a quién se lo
-- entrega ni hasta dónde tiene que subir. Eso se resolvía por chat DESPUÉS de
-- haber aceptado.
--
-- `delivery_mode` con DEFAULT: los pedidos que ya existen no quedan en NULL y
-- se leen como lo que se venía haciendo. No se "corrigen" hacia atrás.
--
-- `item_category` queda nullable a propósito: los pedidos anteriores no tienen
-- categoría y no se les inventa una. 'OTROS' es una elección del cliente, no un
-- relleno del sistema.
--
-- Los teléfonos se guardan como `users.phone`: 9 dígitos, sin prefijo (ver
-- `normalizePeruPhone` en config/errandDetails.ts). `recipient_phone` es PII de
-- alguien que ni siquiera usa la app — `mapOrder` solo se lo muestra al
-- repartidor asignado.
-- ============================================================

ALTER TABLE orders
    ADD COLUMN delivery_mode   VARCHAR(20) NOT NULL DEFAULT 'A_LA_PUERTA'
        CHECK (delivery_mode IN ('AL_INMUEBLE', 'A_LA_PUERTA')),
    ADD COLUMN item_category   VARCHAR(20)
        CHECK (item_category IN ('ALIMENTOS', 'ROPA', 'DOCUMENTOS', 'ELECTRONICOS', 'FARMACIA', 'OTROS')),
    ADD COLUMN sender_phone    VARCHAR(20),
    ADD COLUMN recipient_phone VARCHAR(20),
    ADD COLUMN driver_notes    TEXT;
