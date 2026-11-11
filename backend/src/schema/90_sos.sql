-- ============================================================
-- 90 · Botón SOS (2026-11-09)
-- ============================================================
-- Cada vez que alguien toca un número de emergencia desde un mandado en curso
-- queda una fila: quién, en qué pedido, dónde y a qué servicio. Sin FK al
-- pedido a propósito: un mandado cancelado se borra, y el registro de que
-- alguien pidió ayuda no puede irse con él.
--
-- RLS sin políticas (patrón order_audit): solo el backend la lee.

CREATE TABLE IF NOT EXISTS sos_alertas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id),
    order_id UUID,
    rol VARCHAR(20) NOT NULL,
    servicio VARCHAR(20) NOT NULL,
    region VARCHAR(20),
    lat NUMERIC(10,7),
    lng NUMERIC(10,7),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sos_alertas_creado_idx ON sos_alertas (created_at DESC);
ALTER TABLE sos_alertas ENABLE ROW LEVEL SECURITY;
