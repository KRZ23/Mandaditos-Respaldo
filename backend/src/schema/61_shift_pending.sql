-- Ciclo 61: Agregar estado PENDING para turnos programados
-- Un turno PENDING se activa automáticamente cuando el turno actual expira.
-- Esto permite que un driver compre su turno de noche mientras aún tiene el de día.

-- 1. Agregar PENDING al CHECK constraint
ALTER TABLE driver_shift_subscriptions
  DROP CONSTRAINT driver_shift_subscriptions_status_check;

ALTER TABLE driver_shift_subscriptions
  ADD CONSTRAINT driver_shift_subscriptions_status_check
  CHECK (status IN ('ACTIVE','PENDING','EXPIRED','CANCELLED'));

-- 2. Índice para buscar turnos PENDING que ya deberían activarse
-- (sweep: PENDING con starts_at <= now())
CREATE INDEX driver_shift_subscriptions_pending_idx
  ON driver_shift_subscriptions (driver_id, starts_at)
  WHERE status = 'PENDING';
