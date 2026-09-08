-- Ciclo 60: Suscripción de turnos para repartidores
-- Los drivers pagan por acceso a turnos (MORNING/NIGHT/BOTH)

CREATE TABLE driver_shift_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id),
    shift_type VARCHAR(10) NOT NULL CHECK (shift_type IN ('MORNING','NIGHT','BOTH')),
    status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE','PENDING','EXPIRED','CANCELLED')),
    paid_amount DECIMAL(10,2) NOT NULL,
    payment_method VARCHAR(20),
    provider_payment_id VARCHAR(255),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES users(id),
    cancel_reason TEXT
);

-- Una suscripción activa por turno por driver
CREATE UNIQUE INDEX driver_shift_unique_active
    ON driver_shift_subscriptions (driver_id, shift_type)
    WHERE status = 'ACTIVE';

-- Index para buscar suscripciones por driver
CREATE INDEX driver_shift_subscriptions_driver_idx
    ON driver_shift_subscriptions (driver_id, status, starts_at, ends_at);

-- Index para barrido de expiración
CREATE INDEX driver_shift_subscriptions_expiry_idx
    ON driver_shift_subscriptions (status, ends_at)
    WHERE status = 'ACTIVE';
