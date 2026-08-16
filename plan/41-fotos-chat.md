# Ciclo 41 — Fotos por el chat, sin romper el cifrado

**Depende de:** Ciclo 15 (chat E2EE), Ciclo 28 (subida endurecida de archivos), Ciclo 19 fase 7
(prueba de entrega por foto — este ciclo la desbloquea)

> **ESTADO: IMPLEMENTADO Y VERIFICADO** (fases 1 a 6).
>
> 11 comprobaciones de las rutas (`backend/scripts/verificar-ciclo-41.sh`), 6 del cifrado, y el ciclo
> completo cifrar→subir→bajar→descifrar (`mobile/scripts/ciclo-completo-adjunto.mjs`). Datos y
> archivos de prueba borrados.

## 1. El problema

Mandar una foto por el chat parece trivial hasta que se mira cómo está hecho el chat.

`lib/e2ee.ts` cifra cada mensaje con **X25519 + HKDF-SHA256 + XChaCha20-Poly1305**. La clave privada
no sale del teléfono (`expo-secure-store`) y el servidor solo ve `ciphertext`, `nonce` y
`sender_public_key`. Esa promesa —*el servidor no puede leer esto*— es la razón de ser del ciclo 15.

Una foto no cabe en ese esquema tal cual:

- `order_messages.ciphertext` es `TEXT` con `CHECK (char_length BETWEEN 1 AND 4000)`. Una foto en
  base64 son cientos de miles de caracteres.
- Aunque cupiera, meter medio megabyte por el socket bloquearía el chat mientras viaja.

Y subirla como los recibos del ciclo 28 —autorización, sin cifrar— **rompería la promesa**: el chat
seguiría siendo ilegible para el servidor salvo por las imágenes, que suelen ser lo más
comprometedor. Una dirección escrita a mano en un papel fotografiado dice más que el mensaje que la
acompaña.

## 2. Cómo lo resuelve el resto del mundo

El patrón de Signal y WhatsApp, y el que se aplica acá:

1. El teléfono genera una **clave simétrica de un solo uso** para ese archivo.
2. Cifra la foto con ella y **sube el resultado**. El servidor guarda bytes opacos: no sabe si es una
   foto, un PDF o ruido.
3. Manda por el chat un mensaje **normal, cifrado como cualquier otro**, cuyo contenido es el
   `attachmentId` + la clave del archivo + el nonce.
4. El receptor lee ese mensaje (solo él puede), descarga el blob y lo descifra.

La clave del archivo viaja **dentro** del sobre E2EE, así que el servidor nunca la ve. Sin ella, el
blob es basura aleatoria.

## 3. Modelo de datos — `schema/34_adjuntos_chat.sql`

```sql
CREATE TABLE order_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id),
    -- Nombre en disco, aleatorio. El del cliente se descarta entero (ciclo 28).
    file_name VARCHAR(255) NOT NULL,
    -- Tamaño del BLOB CIFRADO, no del original: es lo único que el servidor
    -- puede medir, y sirve para cuotas y para pintar la barra de descarga.
    byte_size INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**Lo que NO está en esa tabla es lo importante.** No hay `mime_type`, ni ancho, ni alto, ni miniatura:
todo eso describe el contenido, y el servidor no debe saberlo. Viaja dentro del mensaje cifrado, que
es donde el receptor lo necesita.

`ON DELETE CASCADE` sobre `orders` porque cancelar un pedido lo borra (ciclo 18), y un adjunto
huérfano sería un archivo que nadie puede reclamar ni descifrar.

## 4. Retención: 7 días desde que el mandado se completó

Con `pg_cron`, que ya está montado desde el ciclo 37.

**Solo se purga lo de mandados terminados.** Un pedido vivo conserva su chat entero por mucho que
dure: cortarle las fotos a alguien que todavía está entregando sería absurdo.

Y de paso **se cierra la purga de `order_messages`**, que el ciclo 15 dejó escrita en su plan y nunca
se programó — `cron.job` solo tiene `purge-gps-history`. Los mensajes y sus adjuntos se van juntos,
que es lo coherente: un mensaje que dice "mira la foto" sin foto no le sirve a nadie.

Borrar la fila no borra el archivo, así que la función devuelve los `file_name` y un barrido en Node
los quita del disco. Es la única parte que no puede vivir en `pg_cron`.

## 5. Fases

### Fase 1 — Base de datos
`schema/34_adjuntos_chat.sql`: la tabla, sus índices, `fn_purgar_chat(7)` y el `cron.schedule`.

### Fase 2 — Cifrado del archivo
`lib/e2ee.ts` gana `encryptBytes` / `decryptBytes` con clave de un solo uso. El texto ya cifrado no
se toca: es el mismo XChaCha20-Poly1305, aplicado a un `Uint8Array` en vez de a una cadena.

### Fase 3 — Rutas
- `POST /orders/:id/attachments` — sube el blob cifrado. Solo participantes del pedido.
- `GET /attachments/:id` — lo sirve. Misma autorización que el chat (`getParticipants`).

Límite de 5 MB y de cuántos por pedido: sin tope, el chat es un disco duro gratis.

### Fase 3b — Validar por contenido, no por etiqueta

**En los adjuntos cifrados el servidor no puede validar nada**: recibe bytes indistinguibles de ruido,
que es exactamente el punto. Así que la comprobación se hace en dos sitios y ninguno es el servidor:

1. **Antes de cifrar**, en el teléfono de quien envía: que lo elegido sea de verdad una imagen.
2. **Después de descifrar**, en el de quien recibe: porque el emisor podría ser malicioso y mandar
   cualquier cosa dentro del sobre. Nada se pinta sin comprobar los primeros bytes.

Es la consecuencia lógica del E2EE: si el servidor no puede leer el contenido, tampoco puede
protegerte de él. El filtro se muda a los extremos.

> **Hecho ya, fuera de este ciclo.** En los uploads que el servidor SÍ ve —recibos del ciclo 28 y
> documentos del ciclo 39— la validación era `file.mimetype in TIPOS`, y `file.mimetype` es el
> `Content-Type` **que declara quien sube**. Un HTML con `<script>`, o un ejecutable ELF, anunciados
> como `image/jpeg`, pasaban el filtro y quedaban guardados con extensión `.jpg`. Ahora se leen los
> primeros bytes y el archivo se borra si mintió.

### Fase 4 — El envío en la app
Elegir la foto, **redimensionar antes de cifrar** (una foto de móvil son 4 MB; a 1600 px de lado
largo baja a ~300 KB sin perder nada útil), cifrar, subir, y mandar el mensaje con la referencia.

### Fase 5 — La recepción
Descargar, descifrar, guardar en caché local y pintar. Con su estado de carga: en una moto con mala
señal, una imagen que aparece de golpe sin aviso parece un fallo.

### Fase 6 — Verificación
Contra la base real: que el blob subido sea ilegible sin la clave, que un tercero reciba 403, que el
purgado se lleve fila y archivo, y que un pedido vivo no pierda nada.

## 6. Decisiones

- **D1 — La clave del archivo viaja dentro del mensaje cifrado.** Es lo que mantiene la promesa del
  ciclo 15 intacta. Guardarla en la tabla sería tener la caja fuerte y la llave en el mismo cajón.
- **D2 — El servidor no sabe qué contiene el archivo.** Ni el tipo, ni las dimensiones. Todo eso va
  en el sobre cifrado. Es incómodo —no se puede generar miniatura en el servidor— y es el precio.
- **D3 — Se redimensiona en el teléfono antes de cifrar, a 1600 px y calidad 0.7.** Con
  `expo-image-manipulator`, que es nativo y **exige rebuild del dev-client**. Una foto de móvil son
  4 MB y 4000 px de ancho; nada de eso hace falta para leer una dirección escrita a mano o comprobar
  que un paquete llegó entero, y sí hace falta que suba por el 3G de una moto. Tiene que ocurrir
  ANTES de cifrar: después son bytes opacos y ya no hay imagen que tocar.
- **D4 — Purga a los 7 días del cierre, no de la creación.** Un mandado que duró tres días conserva
  su chat una semana **después** de terminar, no cuatro días.
- **D5 — Los mensajes se purgan con sus adjuntos.** Se cierra de paso el pendiente del ciclo 15.

## 7. Lo que NO entra

- **Vídeo y audio.** Mismo mecanismo, otro día.
- **Miniaturas en el servidor**: imposible por D2. Si hace falta, la genera quien envía y va cifrada
  con el mensaje.
- **Reenviar una foto a otro pedido**: exigiría recifrar para otro destinatario.
