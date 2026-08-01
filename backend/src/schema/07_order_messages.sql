-- ============================================================
-- Ciclo 15 — Chat E2EE: clave pública + order_messages
-- ============================================================

-- ============================================================
-- Clave pública E2EE por usuario (X25519, hex de 32 bytes = 64 chars)
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_key VARCHAR(64);

-- ============================================================
-- TABLA: ORDER_MESSAGES — chat 1:1 cliente ↔ repartidor por pedido
-- ============================================================
-- El servidor NO puede leer el contenido: solo almacena el ciphertext.
--
-- RLS habilitado SIN políticas a propósito: el mobile no usa Supabase Auth
-- (auth.uid() es null) y la anon key es pública, así que el único predicado
-- seguro sería `false` — que es justo lo que da RLS sin políticas. Todo acceso
-- pasa por el backend Express con el pool pg, que bypasea RLS.
-- NO agregar políticas permisivas para "arreglar" el warning del linter.
CREATE TABLE IF NOT EXISTS order_messages (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id          UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sender_id         UUID NOT NULL REFERENCES users(id),
    recipient_id      UUID NOT NULL REFERENCES users(id),
    ciphertext        TEXT NOT NULL,
    nonce             VARCHAR(48) NOT NULL,
    sender_public_key VARCHAR(64) NOT NULL,
    client_msg_id     VARCHAR(64) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at           TIMESTAMPTZ,
    CONSTRAINT order_messages_ciphertext_len CHECK (char_length(ciphertext) BETWEEN 1 AND 4000),
    CONSTRAINT order_messages_not_self CHECK (sender_id <> recipient_id)
);

-- Idempotencia: el mismo mensaje puede llegar por socket, por retry REST y por
-- el replay de la cola offline. Solo se persiste una vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_messages_client_msg
    ON order_messages (sender_id, client_msg_id);

-- Paginación keyset del historial (más nuevo primero).
CREATE INDEX IF NOT EXISTS idx_order_messages_order_created
    ON order_messages (order_id, created_at DESC, id DESC);

-- Contador de no leídos sin escanear la tabla.
CREATE INDEX IF NOT EXISTS idx_order_messages_unread
    ON order_messages (recipient_id, order_id)
    WHERE read_at IS NULL;

ALTER TABLE order_messages ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE order_messages IS
  'Chat E2EE por pedido. El servidor solo almacena ciphertext. RLS enabled sin políticas = deny-all para anon; acceso exclusivo del backend Express vía pool pg.';

-- ============================================================
-- Retención: borra conversaciones 24 h después del cierre del pedido.
-- Se cuenta desde el cierre, no desde el envío (Parte 3).
--
-- Requiere pg_cron. Guardado: en la DB local no está instalada la extensión,
-- así que el job solo se crea si existe, para no romper la migración.
-- ============================================================
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('purge-order-messages', '0 * * * *', $$
      DELETE FROM order_messages m
      USING orders o
      WHERE m.order_id = o.id
        AND o.status IN ('COMPLETED_CONFIRMED', 'CANCELLED')
        AND m.created_at < now() - interval '24 hours'
    $$);
  END IF;
END $do$;
