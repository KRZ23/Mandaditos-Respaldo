-- ============================================================
-- 29 — UN TOKEN DE PUSH PERTENECE A UN SOLO USUARIO
-- ============================================================
-- `push_tokens` tenía `UNIQUE(user_id, token)`, que permite la MISMA cadena de
-- token en varias filas, una por cuenta. Y `POST /push/register` hacía
-- `ON CONFLICT (user_id, token) DO UPDATE SET updated_at = now()`: al iniciar
-- sesión con otra cuenta en el mismo teléfono, en vez de reasignar el token,
-- insertaba una fila más.
--
-- Consecuencia real, encontrada en la base: el token
-- `ExponentPushToken[uJ8e...]` estaba registrado a la vez para
-- `driver@mandaditos.pe` y para una cuenta de cliente. Ese teléfono recibía las
-- notificaciones de las dos identidades — el cliente veía "Te calificaron",
-- que es un aviso dirigido al repartidor.
--
-- No es solo ruido: una notificación lleva datos del pedido. Un teléfono
-- prestado, revendido o compartido en el piloto filtraría avisos de la cuenta
-- anterior indefinidamente, porque nada los borraba.
--
-- Un token identifica un DISPOSITIVO. El dueño es quien tiene la sesión activa
-- ahí, y solo uno a la vez.
-- ============================================================

-- Limpieza previa: si un token quedó en varias cuentas, se conserva el registro
-- más reciente, que es el de la última sesión iniciada en ese teléfono.
DELETE FROM push_tokens p
 USING push_tokens q
 WHERE p.token = q.token
   AND (p.updated_at, p.id) < (q.updated_at, q.id);

ALTER TABLE push_tokens DROP CONSTRAINT IF EXISTS push_tokens_user_id_token_key;

-- El token es único por sí solo. Con esto, `ON CONFLICT (token)` puede
-- reasignar la fila al usuario que acaba de iniciar sesión.
ALTER TABLE push_tokens
    ADD CONSTRAINT push_tokens_token_unico UNIQUE (token);
