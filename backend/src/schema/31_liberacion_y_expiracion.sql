-- ============================================================
-- 31 — NINGÚN MANDADO SE QUEDA EN EL AIRE (ciclo 38)
-- ============================================================
-- Tres agujeros que esta migración prepara para cerrar:
--
--   1. Un `PENDING_ASSIGNMENT` vivía para siempre. Nada lo expiraba: `cron.job`
--      solo purga el GPS, `bidSweep` expira ofertas y `presence` apaga
--      repartidores. Había pedidos de 18 días circulando en la lista.
--   2. Un repartidor que aceptaba y no se movía bloqueaba el mandado Y se
--      bloqueaba a sí mismo —la guarda `driver_busy`— sin forma de soltarlo:
--      `PUT /orders/:id/status` responde 403 a quien no sea el cliente.
--   3. `PICKED_UP` no tenía salida. Ni cliente, ni repartidor, ni admin, ni
--      barrido: se arreglaba con un UPDATE a mano.
--
-- Verificado antes de aplicar: cero pedidos con más de una fila en
-- `deliveries`, así que el índice parcial de abajo entra sin conflictos.
--
-- Las columnas nuevas son TIMESTAMPTZ, como las del ciclo 28. Las viejas de
-- estas tablas son `timestamp` naive; se comparan igual porque Supabase corre
-- la sesión en UTC y ahí las dos representaciones coinciden.
-- ============================================================

-- ── Pedidos ──

ALTER TABLE orders
    -- Cuándo es (o fue) visible para la flota. El plazo de expiración se mide
    -- desde acá y no desde `created_at`, por dos motivos:
    --   · al volver a la bolsa el reloj se reinicia, o el mandado reasignado
    --     nacería medio vencido;
    --   · al crearse se pone unos segundos en el futuro (ventana de gracia):
    --     si el cliente cancela dentro de ella, la flota no se entera de nada.
    ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
    -- Cuándo se emitió el `order:new` y la push. Sin esto, el barrido que
    -- publica los diferidos los anunciaría en cada pasada.
    ADD COLUMN IF NOT EXISTS announced_at TIMESTAMPTZ,
    -- Cuántas veces volvió a la bolsa. Corta el bucle de un mandado que rebota
    -- entre repartidores y es una métrica por sí sola.
    ADD COLUMN IF NOT EXISTS released_count SMALLINT NOT NULL DEFAULT 0,
    -- Se escriben en el MISMO UPDATE que pone CANCELLED, para que el trigger
    -- del DW los vea: `fn_sincronizar_pedido` solo tiene acceso a NEW, y esta
    -- es la única forma de que el motivo llegue al fact sin abrir una segunda
    -- vía de escritura.
    ADD COLUMN IF NOT EXISTS cancel_reason_code VARCHAR(40),
    ADD COLUMN IF NOT EXISTS cancel_notes TEXT;

-- Punto de traspaso: dónde ir a buscar el encargo cuando el repartidor lo
-- soltó con el paquete encima.
--
-- NO se pisa `pickup_lat/lng`. El origen real es un dato del negocio —el DW lo
-- usa para saber de dónde sale la demanda— y sobreescribirlo con la esquina
-- donde alguien se quedó sin gasolina lo falsearía para siempre.
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS handoff_lat NUMERIC(10, 8),
    ADD COLUMN IF NOT EXISTS handoff_lng NUMERIC(11, 8),
    ADD COLUMN IF NOT EXISTS handoff_address TEXT,
    ADD COLUMN IF NOT EXISTS handoff_from_driver_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS handoff_updated_at TIMESTAMPTZ;

-- Los pedidos que ya existen se publicaron y anunciaron cuando se crearon.
-- Sin este backfill, `published_at` arrancaría en NULL y el barrido no sabría
-- si expirarlos; con DEFAULT now() habría sido peor, porque los dos pedidos de
-- 18 días parecerían recién nacidos.
UPDATE orders
   SET published_at = COALESCE(published_at, created_at),
       announced_at = COALESCE(announced_at, created_at)
 WHERE published_at IS NULL OR announced_at IS NULL;

ALTER TABLE orders
    ALTER COLUMN published_at SET NOT NULL,
    ALTER COLUMN published_at SET DEFAULT now();

-- El barrido busca pendientes vencidos y pendientes sin anunciar. Las dos
-- consultas entran por (status, published_at).
CREATE INDEX IF NOT EXISTS orders_pendientes_por_publicacion_idx
    ON orders (status, published_at)
    WHERE status = 'PENDING_ASSIGNMENT';

COMMENT ON COLUMN orders.published_at IS
    'Ciclo 38: desde cuándo es visible para la flota. Se pone en el futuro al crear (ventana de gracia) y se reinicia al volver a la bolsa.';
COMMENT ON COLUMN orders.handoff_from_driver_id IS
    'Ciclo 38: si no es NULL, el mandado es un RELEVO — el encargo ya fue recogido y está en poder de este repartidor.';

-- ── Entregas ──

ALTER TABLE deliveries
    -- Cuándo dejó de ser la entrega activa del pedido. Lo mira el índice
    -- parcial de abajo.
    ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS release_reason VARCHAR(40),
    ADD COLUMN IF NOT EXISTS release_notes TEXT,
    -- Si el encargo sigue en su poder. Es OTRA cosa que `released_at`, y por
    -- eso es otra columna: al soltar con el paquete encima hay que liberar la
    -- entrega —para que otro repartidor pueda tomar el mandado— sin olvidar
    -- que el paquete no se movió de su moto.
    --
    --   NONE            entrega normal
    --   PENDING_HANDOFF la soltó con el encargo y lo sigue teniendo
    --   HANDED_OFF      ya se lo pasó a otro repartidor, con código
    ADD COLUMN IF NOT EXISTS custody_state VARCHAR(20) NOT NULL DEFAULT 'NONE',
    -- Traspaso verificado, con el mismo mecanismo que el código de entrega del
    -- ciclo 28: hash en la base, nunca el código en plano.
    ADD COLUMN IF NOT EXISTS handoff_code_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS handoff_code_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS handoff_confirmed_at TIMESTAMPTZ;

ALTER TABLE deliveries
    DROP CONSTRAINT IF EXISTS deliveries_custody_state_check;
ALTER TABLE deliveries
    ADD CONSTRAINT deliveries_custody_state_check
    CHECK (custody_state IN ('NONE', 'PENDING_HANDOFF', 'HANDED_OFF'));

-- El UNIQUE del ciclo 16 impedía que un segundo repartidor tomara un pedido
-- liberado. La garantía que hacía falta no era "una entrega por pedido" sino
-- "una entrega VIVA por pedido": el histórico de quién lo tuvo y por qué lo
-- soltó es justo lo que queremos auditar, así que las filas no se borran.
ALTER TABLE deliveries
    DROP CONSTRAINT IF EXISTS deliveries_order_id_unico;

CREATE UNIQUE INDEX IF NOT EXISTS deliveries_una_activa_por_pedido
    ON deliveries (order_id)
    WHERE released_at IS NULL;

-- El barrido busca custodias que llevan demasiado esperando relevo, y la
-- guarda `driver_busy` pregunta si este repartidor tiene alguna.
CREATE INDEX IF NOT EXISTS deliveries_custodia_pendiente_idx
    ON deliveries (driver_id, released_at)
    WHERE custody_state = 'PENDING_HANDOFF';

COMMENT ON COLUMN deliveries.custody_state IS
    'Ciclo 38: PENDING_HANDOFF = soltó el mandado pero el encargo sigue en su poder. Bloquea aceptar otros mandados hasta el traspaso.';

-- ── Ofertas ──

-- La oferta ganadora cuya entrega se liberó no es lo mismo que una retirada:
-- distinguirlas es lo que permite contar abandonos por repartidor sin
-- confundirlos con las retiradas normales del barrido de presencia.
ALTER TABLE order_bids
    DROP CONSTRAINT IF EXISTS order_bids_status_check;
ALTER TABLE order_bids
    ADD CONSTRAINT order_bids_status_check
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'ABANDONED'));

-- ── Auditoría ──

-- `order_audit` ya guarda snapshot y `cancelled_by`. Lo que faltaba es POR QUÉ,
-- y en el caso del percance, el texto que escribió el repartidor.
--
-- Acciones nuevas que usará el backend, además de las que ya existen:
--   ORDER_EXPIRED      venció sin que nadie lo tomara
--   DELIVERY_RELEASED  el repartidor lo soltó (o el barrido se lo quitó)
--   HANDOFF_CONFIRMED  el encargo cambió de manos con código
ALTER TABLE order_audit
    ADD COLUMN IF NOT EXISTS reason_code VARCHAR(40),
    ADD COLUMN IF NOT EXISTS reason_notes TEXT;

-- `action` tenía un CHECK con solo dos valores (ORDER_CANCELLED,
-- ORDER_COMPLETED). Se descubrió al levantar el barrido: la transacción de
-- `expireOrder` hacía rollback entera al llegar al INSERT de auditoría, así que
-- el mandado ni se expiraba ni dejaba rastro del intento.
ALTER TABLE order_audit
    DROP CONSTRAINT IF EXISTS order_audit_action_check;
ALTER TABLE order_audit
    ADD CONSTRAINT order_audit_action_check
    CHECK (action IN (
        'ORDER_CANCELLED',
        'ORDER_COMPLETED',
        'ORDER_EXPIRED',
        'DELIVERY_RELEASED',
        'HANDOFF_CONFIRMED'
    ));

-- El cooldown por cancelaciones cuenta las del cliente en las últimas 24 h.
CREATE INDEX IF NOT EXISTS order_audit_cancelaciones_por_usuario_idx
    ON order_audit (cancelled_by, created_at)
    WHERE action = 'ORDER_CANCELLED';
