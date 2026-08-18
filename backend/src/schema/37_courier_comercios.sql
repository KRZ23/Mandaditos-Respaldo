-- ============================================================
-- 37 — COURIER: LOS COMERCIOS AFILIADOS (ciclo 44)
-- ============================================================
-- Hasta ahora el cliente describía lo que quería y el repartidor lo iba a
-- recoger. Courier invierte el origen del pedido: el cliente elige de un
-- catálogo, paga, y el comercio prepara antes de que ninguna moto se entere.
--
-- Nada de esto es una tubería nueva. Un pedido de comercio es un `orders`
-- normal con un tramo previo colgado al lado, y desde que el repartidor entra
-- en escena corre por el mismo código que un mandado: tracking, chat, códigos,
-- calificaciones, sanciones.
--
-- Por qué `MERCHANT` y no `FOOD`: esto empezó pensando solo en restaurantes y
-- creció a bodegas, licorerías y farmacias. El nombre técnico no puede
-- quedarse en el rubro con el que se empezó.
-- ============================================================

-- ============================================================
-- El comercio
-- ============================================================
CREATE TABLE IF NOT EXISTS merchants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(120) NOT NULL,

    -- El rubro NO es una etiqueta para pintar un ícono: decide qué reglas
    -- corren. Una licorería tiene horario de venta de alcohol distinto del
    -- horario del local, y una farmacia distingue venta libre de receta.
    kind VARCHAR(15) NOT NULL DEFAULT 'RESTAURANTE'
        CHECK (kind IN ('RESTAURANTE','BODEGA','LICORERIA','FARMACIA','OTRO')),

    ruc VARCHAR(11),
    phone VARCHAR(20),
    address TEXT NOT NULL,
    lat DECIMAL(10,7) NOT NULL,
    lng DECIMAL(10,7) NOT NULL,
    logo_file_name VARCHAR(255),

    -- Igual que las cuentas de repartidor (ciclo 39): nace en revisión. A un
    -- comercio hay que verle la licencia y el carné sanitario antes de dejarlo
    -- vender, y con más razón si es licorería o farmacia.
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING_REVIEW'
        CHECK (status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')),

    -- DOS interruptores, dos dueños. `status` lo mueve el admin; `is_open` lo
    -- mueve el comercio porque se le acabó el pollo. Confundirlos haría que
    -- cerrar por un rato pareciera una sanción.
    is_open BOOLEAN NOT NULL DEFAULT false,
    -- "Vuelvo en 30 min" sin cerrar el día. Se lee SOLO en el catálogo y en la
    -- revalidación del checkout: ninguna ruta que toque el estado de un pedido
    -- lo mira jamás, y por eso pausarse con pedidos en cocina no puede
    -- romperlos. Además no necesita barrido: al evaluarse en la lectura, vence
    -- sola. Es la diferencia con `users.suspended_until` del ciclo 43, que sí
    -- lo necesita porque bloquea el login.
    paused_until TIMESTAMPTZ,

    default_prep_minutes SMALLINT NOT NULL DEFAULT 20 CHECK (default_prep_minutes > 0),
    -- Margen sobre el tiempo de preparación para calcular el CORTE de pedidos.
    -- El corte no se guarda: se calcula (cierre − preparación − margen). Si
    -- cierran 22:00 y un pedido de 25 min entra 21:58, la cocina sigue
    -- prendida a las 22:23 y el comercio va a incumplir con razón.
    close_margin_minutes SMALLINT NOT NULL DEFAULT 10 CHECK (close_margin_minutes >= 0),

    -- Hasta dónde reparte ESTE comercio. Distinto del geofence de
    -- `services/geofence.ts`, que es la zona de operación de la plataforma.
    delivery_radius_km NUMERIC(4,1) NOT NULL DEFAULT 5 CHECK (delivery_radius_km > 0),

    -- Misma disciplina que PLATFORM_COMMISSION_RATE (ciclo 19): parametrizada
    -- desde el día uno aunque hoy valga 0.
    commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0
        CHECK (commission_rate >= 0 AND commission_rate < 1),

    -- Sube con CADA escritura de catálogo. El carrito guarda la versión que
    -- vio; si al pagar no coincide y el cambio afecta a algo suyo, el checkout
    -- responde 409 con el diff en vez de cobrar y avisar después.
    menu_version INTEGER NOT NULL DEFAULT 1,

    payout_ref VARCHAR(120),      -- su cuenta en la pasarela, para el split
    yape_phone VARCHAR(20),       -- reembolsos manuales por Yape

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN merchants.kind IS
    'Ciclo 44. Rubro del comercio. Decide reglas: LICORERIA exige franja horaria del alcohol y verificación de edad; FARMACIA distingue venta libre de receta (la receta queda fuera de v1).';
COMMENT ON COLUMN merchants.paused_until IS
    'Ciclo 44. Pausa temporal del comercio. Se lee SOLO en el catálogo y en la revalidación del checkout; ninguna ruta de estado de pedido debe mirarlo. No necesita barrido: vence al leerse.';
COMMENT ON COLUMN merchants.menu_version IS
    'Ciclo 44. Sube con cada escritura de catálogo. El checkout compara contra la versión que vio el carrito para detectar cambios de precio o disponibilidad.';

-- El catálogo pregunta por esto en cada carga: comercios que se pueden mostrar.
CREATE INDEX IF NOT EXISTS merchants_visibles_idx
    ON merchants (kind) WHERE status = 'ACTIVE' AND is_open = true;

-- ============================================================
-- Quién entra al panel de un comercio
-- ============================================================
-- Tabla puente y no una columna en `users`: un comercio tiene varias personas
-- y una persona podría llevar dos comercios. Por eso también el JWT NO lleva
-- `merchantId` — un claim fijo obligaría a re-loguearse para cambiar de local.
CREATE TABLE IF NOT EXISTS merchant_users (
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    merchant_role VARCHAR(10) NOT NULL CHECK (merchant_role IN ('OWNER','STAFF')),

    -- El responsable designado del contrato: a quién llega el escalado cuando
    -- nadie toca el tablero. La audiencia se resuelve POR CONSULTA al enviar
    -- —igual que `notifyAdmins()` del ciclo 43— con cascada:
    -- on_call → todos los OWNER → el admin. Un aviso que no llega a nadie es
    -- peor que no tenerlo.
    is_on_call BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY (merchant_id, user_id)
);

CREATE INDEX IF NOT EXISTS merchant_users_por_usuario_idx
    ON merchant_users (user_id);

COMMENT ON COLUMN merchant_users.is_on_call IS
    'Ciclo 44. Recibe el escalado de 60 s cuando nadie atiende el tablero. Si ningún miembro lo tiene, el aviso cae en todos los OWNER; si tampoco hay, en el admin.';

-- ============================================================
-- Horario de atención
-- ============================================================
-- Varias franjas por día a propósito: muchos comercios cierran de 3 a 6. Con
-- una sola fila por día habría que inventar horarios que cruzan el mediodía.
CREATE TABLE IF NOT EXISTS merchant_hours (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0 = domingo
    opens_at  TIME NOT NULL,
    closes_at TIME NOT NULL,
    -- Un cierre ANTERIOR a la apertura sería un horario que cruza medianoche, y
    -- eso se expresa con dos franjas, no con una invertida. Sin este CHECK el
    -- cálculo del corte da un número negativo y el comercio desaparece del
    -- catálogo sin que nadie entienda por qué.
    CONSTRAINT merchant_hours_franja_valida CHECK (closes_at > opens_at)
);

CREATE INDEX IF NOT EXISTS merchant_hours_por_comercio_idx
    ON merchant_hours (merchant_id, weekday);

-- ============================================================
-- El pedido pasa a tener DOS orígenes posibles
-- ============================================================
-- `DEFAULT 'ERRAND'` no es comodidad: es lo que hace que una app publicada hace
-- tres meses siga funcionando sin enterarse de que Courier existe. La API no
-- puede romper al móvil viejo, y los cambios son aditivos.
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS order_kind VARCHAR(10) NOT NULL DEFAULT 'ERRAND',
    ADD COLUMN IF NOT EXISTS merchant_id UUID REFERENCES merchants(id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'orders_order_kind_valido'
    ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_order_kind_valido
            CHECK (order_kind IN ('ERRAND','MERCHANT'));
    END IF;
END $$;

-- Un mandado no tiene comercio y un pedido de comercio no puede no tenerlo.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'orders_comercio_coherente'
    ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_comercio_coherente
            CHECK (
                (order_kind = 'ERRAND'   AND merchant_id IS NULL) OR
                (order_kind = 'MERCHANT' AND merchant_id IS NOT NULL)
            );
    END IF;
END $$;

COMMENT ON COLUMN orders.order_kind IS
    'Ciclo 44. ERRAND = mandado descrito por el cliente (el modelo del ciclo 19). MERCHANT = pedido de catálogo a un comercio afiliado. Toda consulta pensada para mandados debe filtrar por esto.';

-- El tablero del comercio y el barrido preguntan por sus pedidos vivos.
CREATE INDEX IF NOT EXISTS orders_por_comercio_idx
    ON orders (merchant_id, status) WHERE order_kind = 'MERCHANT';
