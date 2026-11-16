-- ============================================================
-- Notificaciones push: preferencias, registro y Web Push (2026-11-15)
-- ============================================================
-- Ver plan/99-notificaciones.md.
BEGIN;

-- Qué categorías apagó cada persona. Sin fila = todo prendido: es el valor por
-- defecto que pidió el dueño, también para las promocionales. "pedidos" no está:
-- los avisos de un pedido o de la cuenta no se pueden apagar.
CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    chat          BOOLEAN NOT NULL DEFAULT true,
    recordatorios BOOLEAN NOT NULL DEFAULT true,
    promociones   BOOLEAN NOT NULL DEFAULT true,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Lo enviado que hace falta recordar: los avisos con clave (recordatorios de una
-- sola vez, "no repetir en N minutos") y las promocionales (tope diario). Los
-- avisos de un pedido sin clave no se anotan. Se purga a los 45 días.
CREATE TABLE IF NOT EXISTS notification_log (
    id         BIGSERIAL PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category   VARCHAR(20) NOT NULL,
    dedup_key  VARCHAR(160),
    type       VARCHAR(60),
    sent_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notification_log_clave_idx
    ON notification_log (user_id, dedup_key, sent_at DESC) WHERE dedup_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notification_log_categoria_idx
    ON notification_log (user_id, category, sent_at DESC);
CREATE INDEX IF NOT EXISTS notification_log_fecha_idx ON notification_log (sent_at);

-- Los canales de Android que el dispositivo ya creó. Un push a un canal que el
-- teléfono no tiene NO SE MUESTRA: el servidor solo usa los que están acá y, si
-- no, el de siempre (`mandaditos`).
ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS channels TEXT[] NOT NULL DEFAULT '{}';

-- Web Push del panel de comercios: avisa con la pestaña cerrada.
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_push_subscriptions_user_idx ON web_push_subscriptions (user_id);

ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE web_push_subscriptions ENABLE ROW LEVEL SECURITY;

COMMIT;
