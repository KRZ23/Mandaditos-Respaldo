-- ============================================================
-- TABLA DE HECHOS: PEDIDOS
-- Almacena las métricas de negocio de cada pedido.
-- Cada fila representa un pedido completo con sus indicadores.
-- ============================================================
CREATE TABLE fact_pedidos (
    -- Identificador único del hecho
    pedido_fact_key    SERIAL PRIMARY KEY,

    -- Claves foráneas a dimensiones
    usuario_key        INTEGER NOT NULL REFERENCES dim_usuarios(usuario_key),
    tiempo_creacion_key INTEGER NOT NULL REFERENCES dim_tiempo(tiempo_key),
    tiempo_asignacion_key INTEGER REFERENCES dim_tiempo(tiempo_key),    -- Cuándo se asignó
    tiempo_entrega_key INTEGER REFERENCES dim_tiempo(tiempo_key),       -- Cuándo se entregó
    ubicacion_origen_key INTEGER REFERENCES dim_ubicaciones(ubicacion_key),
    ubicacion_destino_key INTEGER REFERENCES dim_ubicaciones(ubicacion_key),
    estado_pedido_key  INTEGER NOT NULL REFERENCES dim_estados_pedido(estado_key),
    estado_pago_key    INTEGER REFERENCES dim_estados_pago(pago_estado_key),

    -- Referencia al dato operacional original (para trazabilidad)
    pedido_id_original UUID NOT NULL,                     -- ID de la tabla orders OLTP
    conductor_id_original UUID,                           -- ID del driver en tabla users

    -- ============ MÉTRICAS DE NEGOCIO ============

    -- Montos financieros
    presupuesto_estimado    DECIMAL(10,2) NOT NULL,      -- Cuánto estimó el cliente
    costo_real_producto     DECIMAL(10,2),                -- Cuánto costó realmente
    tarifa_delivery         DECIMAL(10,2) NOT NULL,      -- Cobro por envío
    monto_total             DECIMAL(10,2) NOT NULL,      -- Total a cobrar
    comision_plataforma     DECIMAL(10,2),                -- Comisión de Mandaditos (15%)
    ganancia_conductor      DECIMAL(10,2),                -- Lo que gana el driver

    -- Métricas de tiempo (en minutos)
    tiempo_espera_asignacion_min  INTEGER,               -- Minutos desde creación hasta asignación
    tiempo_compra_min            INTEGER,               -- Minutos desde asignación hasta recogida
    tiempo_entrega_min           INTEGER,               -- Minutos desde recogida hasta entrega
    tiempo_total_min             INTEGER,               -- Minutos desde creación hasta entrega total

    -- Indicadores booleanos para reportes
    es_express               BOOLEAN DEFAULT false,      -- ¿Se entregó rápido?
    fue_cancelado            BOOLEAN DEFAULT false,      -- ¿Se canceló?
    tiene_foto_ticket        BOOLEAN DEFAULT false,      -- ¿Subió foto del ticket?

    -- Metadatos de auditoría
    fecha_carga              TIMESTAMP DEFAULT now(),
    fecha_actualizacion      TIMESTAMP DEFAULT now()
);

-- ============================================================
-- ÍNDICES PARA OPTIMIZACIÓN DE CONSULTAS
-- ============================================================
CREATE INDEX idx_fact_pedidos_tiempo ON fact_pedidos(tiempo_creacion_key);
CREATE INDEX idx_fact_pedidos_usuario ON fact_pedidos(usuario_key);
CREATE INDEX idx_fact_pedidos_estado ON fact_pedidos(estado_pedido_key);
CREATE INDEX idx_fact_pedidos_origen ON fact_pedidos(ubicacion_origen_key);
CREATE INDEX idx_fact_pedidos_destino ON fact_pedidos(ubicacion_destino_key);
CREATE UNIQUE INDEX idx_fact_pedidos_pedido_id ON fact_pedidos(pedido_id_original);
