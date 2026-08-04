-- ============================================================
-- MANDADITOS SAC - MODELO ESTRELLA (STAR SCHEMA)
-- Base de Datos Analítica para Auditoría y Reportes
-- ============================================================
-- Este esquema complementa las tablas OLTP operacionales.
-- Las dimensiones almacenan contexto descriptivo.
-- La tabla de hechos almacena métricas de negocio.
-- ============================================================

-- Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- DIMENSIÓN: USUARIOS
-- Almacena información de todos los usuarios del sistema.
-- Permite análisis por rol, fecha de registro, etc.
-- ============================================================
CREATE TABLE dim_usuarios (
    usuario_key        SERIAL PRIMARY KEY,
    usuario_id         UUID NOT NULL UNIQUE,           -- ID original de la tabla users
    correo             VARCHAR(255) NOT NULL,           -- Email del usuario
    nombres            VARCHAR(100) NOT NULL,           -- Nombres completos
    apellidos          VARCHAR(100) NOT NULL,           -- Apellidos completos
    telefono           VARCHAR(20),                     -- Número de teléfono
    rol                VARCHAR(30) NOT NULL,            -- CLIENT / DRIVER / PLATFORM_ADMIN
    fecha_registro     TIMESTAMP NOT NULL,              -- Cuándo se registró
    activo             BOOLEAN DEFAULT true,            -- Si el usuario está activo
    fecha_carga        TIMESTAMP DEFAULT now()          -- Cuándo se cargó en el DW
);

-- ============================================================
-- DIMENSIÓN: TIEMPO
-- Tabla de calendario para análisis temporal.
-- Pre-cargada con datos para los próximos 5 años.
-- ============================================================
CREATE TABLE dim_tiempo (
    tiempo_key         SERIAL PRIMARY KEY,
    fecha_completa     DATE NOT NULL UNIQUE,            -- Fecha completa (YYYY-MM-DD)
    anio               INTEGER NOT NULL,                -- Año (2024, 2025, etc.)
    mes                INTEGER NOT NULL,                -- Mes (1-12)
    nombre_mes         VARCHAR(20) NOT NULL,            -- Nombre del mes (Enero, Febrero, etc.)
    dia_mes            INTEGER NOT NULL,                -- Día del mes (1-31)
    dia_semana         INTEGER NOT NULL,                -- Día de la semana (1=Lunes, 7=Domingo)
    nombre_dia         VARCHAR(20) NOT NULL,            -- Nombre del día (Lunes, Martes, etc.)
    semana_anio        INTEGER NOT NULL,                -- Número de semana del año
    trimestre          INTEGER NOT NULL,                -- Trimestre (1-4)
    es_finde           BOOLEAN NOT NULL,                -- Si es fin de semana
    hora               INTEGER DEFAULT 0,               -- Hora (0-23)
    minuto             INTEGER DEFAULT 0,               -- Minuto (0-59)
    fecha_carga        TIMESTAMP DEFAULT now()          -- Cuándo se cargó
);

-- ============================================================
-- DIMENSIÓN: UBICACIONES
-- Almacena direcciones y coordenadas geográficas.
-- Permite análisis por distrito, ciudad, zona, etc.
-- ============================================================
CREATE TABLE dim_ubicaciones (
    ubicacion_key      SERIAL PRIMARY KEY,
    direccion_texto    TEXT NOT NULL,                    -- Dirección completa escrita
    latitud            DECIMAL(10,7),                   -- Coordenada latitud
    longitud           DECIMAL(10,7),                   -- Coordenada longitud
    distrito           VARCHAR(100),                    -- Distrito (si se puede extraer)
    ciudad             VARCHAR(100) DEFAULT 'Piura',    -- Ciudad por defecto
    region             VARCHAR(100) DEFAULT 'Piura',    -- Región
    pais               VARCHAR(50) DEFAULT 'Perú',      -- País
    tipo_ubicacion     VARCHAR(30),                     -- ORIGEN / DESTINO / AMBOS
    fecha_carga        TIMESTAMP DEFAULT now()          -- Cuándo se cargó
);

-- ============================================================
-- DIMENSIÓN: ESTADOS DE PEDIDO
-- Catálogo de estados posibles de un pedido.
-- Permite agrupar estados por categoría para reportes.
-- ============================================================
CREATE TABLE dim_estados_pedido (
    estado_key         SERIAL PRIMARY KEY,
    codigo_estado      VARCHAR(30) NOT NULL UNIQUE,     -- Código del estado (PENDING_ASSIGNMENT, etc.)
    nombre_estado      VARCHAR(50) NOT NULL,            -- Nombre legible (Pendiente de Asignación)
    categoria          VARCHAR(30) NOT NULL,            -- Categoría agrupada (PENDIENTE / EN_PROCESO / COMPLETADO / CANCELADO)
    orden_flujo        INTEGER NOT NULL,                -- Orden en el flujo de estados (1, 2, 3, etc.)
    descripcion        TEXT,                            -- Descripción del estado
    fecha_carga        TIMESTAMP DEFAULT now()          -- Cuándo se cargó
);

-- ============================================================
-- DIMENSIÓN: ESTADOS DE PAGO
-- Catálogo de estados posibles de un pago.
-- ============================================================
CREATE TABLE dim_estados_pago (
    pago_estado_key    SERIAL PRIMARY KEY,
    codigo_estado      VARCHAR(20) NOT NULL UNIQUE,     -- PENDING / PAID / VOIDED / FAILED (ciclo 22; antes AUTHORIZED / CAPTURED / REFUNDED)
    nombre_estado      VARCHAR(50) NOT NULL,            -- Autorizado / Capturado / Reembolsado / Fallido
    categoria          VARCHAR(30) NOT NULL,            -- PENDIENTE / PROCESADO / RECHAZADO
    descripcion        TEXT,                            -- Descripción del estado
    fecha_carga        TIMESTAMP DEFAULT now()          -- Cuándo se cargó
);
