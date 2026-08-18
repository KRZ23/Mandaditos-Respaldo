-- ============================================================
-- 42 — COURIER: COMERCIO DEMO (ciclo 44)
-- ============================================================
-- Mismo criterio que el seed de `00_oltp_base`: datos de prueba con los que se
-- pueda abrir la app y ver algo, en vez de una pantalla vacía que no distingue
-- "no hay comercios" de "la consulta está rota".
--
-- Contraseña: password123, la misma que los tres usuarios demo. El hash se
-- copia del usuario cliente en vez de escribirlo a mano, para que siga
-- valiendo si algún día se recalcula.
-- ============================================================

-- La persona que atiende el panel.
INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
SELECT 'comercio@mandaditos.pe', u.password_hash, 'Rosa', 'Chumacero', '999777888', 'MERCHANT'
  FROM users u WHERE u.email = 'cliente@mandaditos.pe'
ON CONFLICT (email) DO NOTHING;

-- El comercio. Coordenadas de Paita, que es donde se opera.
INSERT INTO merchants (
    id, name, kind, ruc, phone, address, lat, lng,
    status, is_open, default_prep_minutes, close_margin_minutes,
    delivery_radius_km, commission_rate
) VALUES (
    '44000000-0000-4000-8000-000000000001',
    'Pollería El Buen Sabor', 'RESTAURANTE', '20512345678', '073555111',
    'Av. Miguel Grau 210, Paita', -5.0892, -81.1144,
    'ACTIVE', true, 25, 10, 5, 0
) ON CONFLICT (id) DO NOTHING;

INSERT INTO merchant_users (merchant_id, user_id, merchant_role, is_on_call)
SELECT '44000000-0000-4000-8000-000000000001', u.id, 'OWNER', true
  FROM users u WHERE u.email = 'comercio@mandaditos.pe'
ON CONFLICT DO NOTHING;

-- Abierto todos los días de 08:00 a 22:00. Con 25 min de preparación y 10 de
-- margen, el CORTE cae a las 21:25: a partir de esa hora el comercio deja de
-- aparecer en el catálogo aunque siga abierto, que es justo lo que hay que
-- poder comprobar.
INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
SELECT '44000000-0000-4000-8000-000000000001', d, TIME '08:00', TIME '22:00'
  FROM generate_series(0, 6) AS d
 WHERE NOT EXISTS (
    SELECT 1 FROM merchant_hours h
     WHERE h.merchant_id = '44000000-0000-4000-8000-000000000001' AND h.weekday = d
 );
