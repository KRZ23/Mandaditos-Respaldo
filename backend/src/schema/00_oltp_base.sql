-- ============================================================
-- MANDADITOS SAC - TABLAS OLTP OPERACIONALES
-- Base transaccional para la aplicación
-- ============================================================
-- Ejecutar ANTES de los scripts del modelo estrella.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- TABLA: USERS
-- ============================================================
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20),
    role VARCHAR(20) NOT NULL CHECK (role IN ('CLIENT','DRIVER','PLATFORM_ADMIN')),
    created_at TIMESTAMP DEFAULT now()
);

-- ============================================================
-- TABLA: ORDERS
-- ============================================================
CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES users(id),
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
    item_description TEXT,
    pickup_address TEXT,
    pickup_lat DECIMAL(10,7),
    pickup_lng DECIMAL(10,7),
    delivery_address TEXT,
    delivery_lat DECIMAL(10,7),
    delivery_lng DECIMAL(10,7),
    estimated_budget DECIMAL(10,2),
    actual_product_cost DECIMAL(10,2),
    receipt_image_url TEXT,
    delivery_fee DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT now()
);

-- ============================================================
-- TABLA: PAYMENTS
-- ============================================================
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    stripe_payment_intent_id VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',   -- PENDING | PAID | VOIDED (ciclo 22)
    total_amount DECIMAL(10,2),
    platform_commission DECIMAL(10,2),
    driver_earnings DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT now(),
    captured_at TIMESTAMP
);

-- ============================================================
-- TABLA: DELIVERIES
-- ============================================================
CREATE TABLE deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    driver_id UUID NOT NULL REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED',
    assigned_at TIMESTAMP DEFAULT now(),
    picked_up_at TIMESTAMP,
    delivered_at TIMESTAMP
);

-- ============================================================
-- TABLA: DRIVER GPS TRACK
-- ============================================================
CREATE TABLE driver_gps_track (
    driver_id UUID PRIMARY KEY REFERENCES users(id),
    last_lat DECIMAL(10,7),
    last_lng DECIMAL(10,7),
    is_online BOOLEAN DEFAULT false,
    updated_at TIMESTAMP DEFAULT now()
);

-- ============================================================
-- TABLA: DRIVER GPS HISTORY
-- ============================================================
CREATE TABLE driver_gps_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id),
    latitude DECIMAL(10,7),
    longitude DECIMAL(10,7),
    recorded_at TIMESTAMP DEFAULT now()
);

-- ============================================================
-- SEED DATA
-- ============================================================

-- Usuarios demo (passwords hasheados con bcrypt)
-- Password para todos: password123
INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at) VALUES
    ('a1b2c3d4-e5f6-7890-abcd-111111111111', 'cliente@mandaditos.pe', '$2b$10$pCAEVD2l2XI16unaGd//6OCptR.P/mwpqoRwm5mQBoxv3jzDABRy2', 'Ana', 'García', '999111222', 'CLIENT', now()),
    ('b2c3d4e5-f6a7-8901-bcde-222222222222', 'driver@mandaditos.pe', '$2b$10$pCAEVD2l2XI16unaGd//6OCptR.P/mwpqoRwm5mQBoxv3jzDABRy2', 'Carlos', 'López', '999333444', 'DRIVER', now()),
    ('c3d4e5f6-a7b8-9012-cdef-333333333333', 'admin@mandaditos.pe', '$2b$10$pCAEVD2l2XI16unaGd//6OCptR.P/mwpqoRwm5mQBoxv3jzDABRy2', 'María', 'Torres', '999555666', 'PLATFORM_ADMIN', now());

-- Orden demo
-- Ciclo 19: sin presupuesto ni costo de producto — el cliente solo paga la tarifa.
INSERT INTO orders (id, client_id, status, item_description, pickup_address, pickup_lat, pickup_lng, delivery_address, delivery_lat, delivery_lng, delivery_fee, created_at) VALUES
    ('d4e5f6a7-b8c9-0123-defa-444444444444', 'a1b2c3d4-e5f6-7890-abcd-111111111111', 'ASSIGNED', 'Sobre con documentos', 'Mercado Central, Av. Principal 123, Piura', -5.1941000, -80.6327000, 'Calle Los Olivos 456, Piura', -5.1885000, -80.6289000, 5.00, now());

-- Entrega demo
INSERT INTO deliveries (id, order_id, driver_id, status, assigned_at) VALUES
    ('e5f6a7b8-c9d0-1234-efab-555555555555', 'd4e5f6a7-b8c9-0123-defa-444444444444', 'b2c3d4e5-f6a7-8901-bcde-222222222222', 'ASSIGNED', now());

-- Pago demo
INSERT INTO payments (id, order_id, stripe_payment_intent_id, status, total_amount, platform_commission, driver_earnings) VALUES
    ('f6a7b8c9-d0e1-2345-fabc-666666666666', 'd4e5f6a7-b8c9-0123-defa-444444444444', 'pi_mock_12345', 'PENDING', 50.00, 7.50, 5.00);
