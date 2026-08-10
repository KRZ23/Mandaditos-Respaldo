-- ============================================================
-- 34 — FOTOS POR EL CHAT, SIN ROMPER EL CIFRADO (ciclo 41)
-- ============================================================
-- El chat del ciclo 15 cifra de punta a punta: el servidor solo ve
-- `ciphertext`, `nonce` y `sender_public_key`. Una foto no cabe ahí —la columna
-- tiene un CHECK de 4000 caracteres— y meterla sin cifrar rompería la promesa
-- entera, porque una imagen suele decir más que el mensaje que la acompaña.
--
-- El patrón es el de Signal: la foto se cifra en el teléfono con una clave de
-- UN SOLO USO, se sube ya cifrada, y esa clave viaja dentro de un mensaje de
-- chat normal —o sea, cifrado—. El servidor guarda bytes que no puede
-- distinguir de ruido.
--
-- POR ESO ESTA TABLA NO TIENE `mime_type`, NI ANCHO, NI ALTO, NI MINIATURA.
-- Todo eso describe el contenido, y el servidor no debe saberlo. Viaja dentro
-- del sobre cifrado, que es donde el receptor lo necesita.
-- ============================================================

CREATE TABLE IF NOT EXISTS order_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id),
    -- Nombre en disco, aleatorio. El del cliente se descarta entero (ciclo 28).
    file_name VARCHAR(255) NOT NULL,
    -- Tamaño del BLOB CIFRADO, no del original: es lo único que el servidor
    -- puede medir. Sirve para el tope por pedido y para la barra de descarga.
    byte_size INTEGER NOT NULL CHECK (byte_size > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CASCADE sobre `orders` porque cancelar un pedido lo borra (ciclo 18), y un
-- adjunto huérfano sería un archivo que nadie puede reclamar ni descifrar.
CREATE INDEX IF NOT EXISTS order_attachments_por_pedido_idx
    ON order_attachments (order_id, created_at);

-- El tope por pedido se comprueba contando; sin este índice sería un scan.
CREATE INDEX IF NOT EXISTS order_attachments_por_emisor_idx
    ON order_attachments (sender_id, created_at);

COMMENT ON TABLE order_attachments IS
    'Ciclo 41: adjuntos del chat, cifrados de punta a punta. El servidor guarda bytes opacos; la clave viaja dentro del mensaje cifrado. RLS enabled sin políticas (deny-all para PostgREST).';

ALTER TABLE order_attachments ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Purga del chat: 7 días DESPUÉS de que el mandado se cerró
-- ============================================================
-- El ciclo 15 dejó escrita esta purga en su plan y nunca se programó: hasta hoy
-- `cron.job` solo tenía `purge-gps-history`. Los mensajes se acumulaban sin fin.
--
-- Se cuenta desde el CIERRE y no desde la creación: un mandado que duró tres
-- días conserva su chat una semana después de terminar, no cuatro días.
--
-- Un pedido VIVO no se toca nunca, dure lo que dure. Cortarle las fotos a
-- alguien que todavía está entregando sería absurdo.
--
-- Devuelve los `file_name` borrados porque **el DELETE no toca el disco**: los
-- archivos los quita un barrido en Node con esa lista. Es la única parte de
-- esto que no puede vivir en pg_cron.

CREATE OR REPLACE FUNCTION fn_purgar_chat(dias INTEGER DEFAULT 7)
RETURNS TABLE (archivo VARCHAR) AS $$
DECLARE
    -- El conjunto de pedidos cerrados se calcula UNA vez y se reutiliza.
    -- Estaba escrito dos veces —una por cada DELETE— y bastaba con que alguien
    -- ajustara una de las dos ventanas para que un lado purgara y el otro no,
    -- dejando mensajes que hablan de fotos que ya no existen (o al revés).
    ids UUID[];
BEGIN
    SELECT array_agg(o.id) INTO ids
    FROM orders o
    LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
    WHERE o.status IN ('COMPLETED_CONFIRMED', 'CANCELLED')
      AND COALESCE(d.delivered_at, o.created_at) < now() - (dias || ' days')::interval;

    IF ids IS NULL THEN
        RETURN;
    END IF;

    -- Los adjuntos primero, para devolver sus nombres antes de que los borre
    -- nadie más. El disco lo limpia `attachmentSweep` con esta lista.
    RETURN QUERY
    WITH borrados AS (
        DELETE FROM order_attachments a
         WHERE a.order_id = ANY(ids)
        RETURNING a.file_name
    )
    SELECT b.file_name FROM borrados b;

    DELETE FROM order_messages m WHERE m.order_id = ANY(ids);
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION fn_purgar_chat IS
    'Ciclo 41: borra mensajes y adjuntos de mandados cerrados hace más de N días (7 por defecto). Devuelve los archivos a borrar del disco — eso lo hace un barrido en Node.';

-- ============================================================
-- Trabajo programado: todos los días a las 04:00 UTC
-- ============================================================
-- Media hora después de la purga de GPS, para no solaparlas. Van en pg_cron y
-- no en Node por el criterio del ciclo 30: esto solo toca datos, así que tiene
-- que correr aunque el backend esté caído.
--
-- El barrido de Node que borra los archivos corre aparte y con su propio
-- criterio: si se pierde una pasada, los archivos quedan huérfanos un día más,
-- que es un problema de disco y no de privacidad —la fila ya no existe y nadie
-- puede pedirlos—.
SELECT cron.unschedule('purge-chat') WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'purge-chat'
);

SELECT cron.schedule(
    'purge-chat',
    '0 4 * * *',
    $$ SELECT count(*) FROM fn_purgar_chat(7) $$
);
