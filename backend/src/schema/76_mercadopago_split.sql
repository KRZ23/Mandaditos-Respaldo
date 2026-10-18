-- ============================================================
-- 76 — Cobro de Courier con Mercado Pago Split de Pagos 1:1
-- ============================================================
-- La comida de un pedido de comercio se cobraba con la cuenta Culqi de
-- Mandaditos. Culqi lo confirmó por escrito (2026-10-17): no tiene split, y
-- cobrar con una cuenta las ventas de otros negocios incumple su contrato y las
-- normas de SUNAT. La política del negocio, además, es que el dinero de cada
-- venta llegue directo al comercio.
--
-- Mercado Pago Split 1:1 hace eso: cada comercio conecta SU cuenta por OAuth y
-- el cobro se crea con SU token, así que el dinero entra a su cuenta. Mandaditos
-- solo guarda los tokens, y por eso esta tabla.
--
-- Idempotente: se puede correr de nuevo sin efecto.
-- ============================================================

-- ── 1. La cuenta de cobro conectada de cada comercio ──
--
-- Una por comercio. Los tokens van CIFRADOS (AES-256-GCM con
-- `PAYMENT_TOKEN_KEY`, ver `services/secretBox.ts`): con el access token de un
-- comercio se cobra y se reembolsa a su nombre. Una copia de la base no tiene
-- que alcanzar para eso.
--
-- `mp_client_id` dice con QUÉ aplicación de Mandaditos se autorizó. Cuando la
-- cuenta pase de la persona natural a la SAC habrá otra aplicación, y los
-- tokens viejos siguen sirviendo hasta que cada comercio se reconecte; sin esta
-- columna no habría forma de saber quién falta.
CREATE TABLE IF NOT EXISTS merchant_payment_accounts (
    merchant_id        UUID PRIMARY KEY REFERENCES merchants(id) ON DELETE CASCADE,
    provider           VARCHAR(20)  NOT NULL DEFAULT 'MERCADOPAGO'
                       CHECK (provider IN ('MERCADOPAGO')),
    mp_client_id       VARCHAR(40)  NOT NULL,
    -- `user_id` de Mercado Pago = `collector_id` de los pagos. Se compara contra
    -- cada pago antes de darlo por bueno: un pago a otra cuenta no es de este
    -- comercio aunque traiga su `external_reference`.
    mp_user_id         VARCHAR(40)  NOT NULL,
    public_key         VARCHAR(120) NOT NULL,
    access_token_enc   TEXT         NOT NULL,
    refresh_token_enc  TEXT         NOT NULL,
    expires_at         TIMESTAMPTZ  NOT NULL,
    live_mode          BOOLEAN      NOT NULL,
    -- CONNECTED cobra. REVOKED: el comercio quitó la autorización o el refresh
    -- falló sin remedio; hay que volver a conectar.
    status             VARCHAR(12)  NOT NULL DEFAULT 'CONNECTED'
                       CHECK (status IN ('CONNECTED','REVOKED')),
    last_error         TEXT,
    connected_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    connected_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    refreshed_at       TIMESTAMPTZ,
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);

COMMENT ON TABLE merchant_payment_accounts IS
  'Cuenta de Mercado Pago conectada por OAuth (Split 1:1). Tokens cifrados con PAYMENT_TOKEN_KEY. El dinero de la comida entra a esta cuenta, nunca a la de Mandaditos.';

-- El barrido de renovación busca las que vencen pronto.
CREATE INDEX IF NOT EXISTS idx_mpa_vencimiento
    ON merchant_payment_accounts (expires_at)
 WHERE status = 'CONNECTED';

-- El aviso de desautorización (`mp-connect`) llega con el user_id de MP.
CREATE INDEX IF NOT EXISTS idx_mpa_mp_user
    ON merchant_payment_accounts (mp_user_id);

ALTER TABLE merchant_payment_accounts ENABLE ROW LEVEL SECURITY;

-- ── 2. Los intentos de conexión en curso ──
--
-- El `state` de OAuth: identifica a qué comercio pertenece el `code` que vuelve
-- por el redirect y evita que alguien le cuele a un comercio la cuenta de otro.
-- Guarda también el `code_verifier` de PKCE. Diez minutos de vida, igual que el
-- `code` de Mercado Pago; un solo uso (se borra al consumirse).
CREATE TABLE IF NOT EXISTS mp_oauth_states (
    state          VARCHAR(64)  PRIMARY KEY,
    merchant_id    UUID         NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    user_id        UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_verifier  VARCHAR(128) NOT NULL,
    expires_at     TIMESTAMPTZ  NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

ALTER TABLE mp_oauth_states ENABLE ROW LEVEL SECURITY;

-- ── 3. El proveedor de la comida ──
--
-- Las filas existentes dicen 'CULQI' y se quedan así: son lo que pasó. Las
-- nuevas nacen 'MERCADOPAGO' desde `createMerchantOrder`.
COMMENT ON COLUMN merchant_charges.provider IS
  'Pasarela del cobro de la comida. MERCADOPAGO desde el ciclo 81 (Split 1:1, cuenta del comercio); CULQI en pedidos anteriores.';
COMMENT ON COLUMN merchant_charges.provider_ref IS
  'Id del pago en la pasarela (Mercado Pago: payment id). Para Checkout Pro se completa al confirmarse el pago.';
