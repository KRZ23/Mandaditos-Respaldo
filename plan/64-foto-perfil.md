# Ciclo 64 — Foto de perfil

## Contexto

Hasta acá la app no sabía qué cara tiene nadie. El avatar era la inicial del nombre en todas
partes: el sidebar, el perfil, la portada del repartidor. Para un servicio donde un desconocido
toca el timbre con una bolsa, eso es información que falta en el peor momento.

El administrador queda fuera a propósito: su cuenta es un rol operativo, no una persona a la que
haya que reconocer en la calle.

## Alcance

| Componente | Qué se hace |
|---|---|
| Esquema | `users.photo_file_name` |
| Backend | `POST/DELETE /users/me/photo`, `GET /users/:id/photo` |
| Backend — auth | `photoFileName` viaja en login, registro, refresh y `/auth/me` |
| Mobile — servicio | Subida multipart y caché local del archivo |
| Mobile — componente | `UserAvatar`: foto o iniciales, mismo hueco |
| Mobile — pantallas | Perfil (cliente y repartidor), sidebar, portadas de cliente, repartidor, courier y comercio |

## 1. Esquema — `65_foto_perfil.sql`

```sql
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS photo_file_name VARCHAR(255);
```

`NULL` = sin foto, y la app pinta la inicial. No hay tabla aparte: es un dato por usuario, no una
colección.

## 2. Backend

### Nombres que no se pueden adivinar

`generateAvatarFilename` inventa `avatar_<32 hex>.<ext>` con `crypto.randomBytes`, igual que los
comprobantes y los documentos. El nombre que manda el teléfono se descarta: `AVATAR_MIME_TO_EXT`
acepta jpg, png y webp, y `AVATAR_MAX_BYTES` corta en 2 MB.

### Nada de `express.static`

El ciclo 28 retiró `app.use('/uploads', express.static(...))` y el comentario dice "no volver a
montar esto". La foto se sirve por `GET /users/:id/photo`, detrás de `requireAuth`.

Quien sube es siempre el dueño —sale del token, no hay `:userId` en la ruta de escritura—. Quien
mira puede ser otro: el cliente ve al repartidor que le toca la puerta, así que la lectura acepta
un id ajeno pero exige sesión. No se comprueba "¿tenemos un pedido en común?": eso habría que
resolverlo en cada render de cada avatar, y lo que se quiere evitar es que la cara sea pública,
no que la vea otro usuario de la plataforma.

### Reemplazar borra la anterior

El `unlink` del archivo viejo va **después** del `UPDATE`. Si algo falla antes, la foto vieja
sigue siendo la buena y no queremos haberla borrado. Guardarlas todas llenaría el disco de caras
que nadie va a volver a mirar, y sería conservar datos personales sin motivo.

## 3. Mobile

### El multipart no lleva `{ uri }`

Desde SDK 54 el `fetch` global es el de Expo (winter), que arma el `multipart/form-data` leyendo
`Blob`/`File`. El `{ uri, name, type }` de React Native ya no sirve: tira

```
Unsupported FormDataPart implementation
```

y la subida nunca sale del teléfono. Se adjunta `new File(uri)` de `expo-file-system`, que expone
`name`, `type` y `bytes()`.

> Pendiente: `orderService.uploadDocument` y cualquier otra subida que todavía use el objeto de
> React Native tienen el mismo defecto latente.

### La foto se baja, no se enlaza

`<Image source={{ uri, headers }}>` **no manda las cabeceras en Android**: la petición sale sin
`Authorization` y vuelve un 401. Por eso `archivoLocalDeFoto` baja el archivo con
`File.downloadFileAsync` —con el token— a `Paths.cache` y el `<Image>` pinta ese archivo local.

El nombre del archivo local es el que inventó el servidor, que cambia en cada subida: mientras la
foto sea la misma no se vuelve a bajar nunca, y cuando cambia la ruta local es otra y se baja
sola. `EN_VUELO` evita que dos avatares de la misma persona la bajen dos veces a la vez, y
`CACHE_MAX_ARCHIVOS = 40` recorta las más viejas, igual que la caché de fotos del chat.

### Reducir antes de subir

`ImageManipulator` la deja en 512 px de ancho y JPEG al 85 %. El servidor rechaza más de 2 MB y
una foto de cámara pesa cinco veces eso; además ahorra los segundos de subida en la conexión
móvil, que es la que va a usar casi todo el mundo.

### Dónde se ve y dónde se cambia

| Vista | Avatar | Al tocarlo |
|---|---|---|
| Perfil del cliente y del repartidor | 80 px con insignia de cámara | Menú: tomar, elegir, quitar |
| Sidebar (todos los roles menos admin) | 44 px con insignia | El mismo menú |
| Portada del cliente | 48 px, junto a la hamburguesa | Va al perfil |
| Portada del repartidor | 44 px, en el header | Va al perfil |
| Portada de Courier | 40 px, junto al saludo | El menú de la foto |
| Panel de comercio | 44 px, en el header | El menú de la foto |

Courier y el panel de comercio no tienen pantalla de perfil propia, así que ahí el avatar hace lo
único que tendría sentido desde una portada: cambiar la foto. La etiqueta de accesibilidad dice
"Mi foto de perfil" y no "Mi perfil" — el icono promete lo que cumple.

## Verificación

Contra el backend real, con `cliente@mandaditos.pe`:

| Caso | Resultado |
|---|---|
| `POST` con imagen | 201 y nombre aleatorio |
| `GET` con sesión | 200 `image/jpeg` |
| `GET` sin token | 401 |
| `GET` sin foto | 404 |
| Reemplazo | un solo archivo en `uploads/` |
| `DELETE` | archivo borrado y columna en `NULL` |
| No-imagen | rechazado por `fileFilter` |
| `login`, `register`, `/auth/me` | traen `photoFileName` |

En el emulador: subida desde galería con recorte cuadrado, la foto aparece **sin reiniciar** en
el perfil, el sidebar y la portada; "Quitar foto" vuelve a las iniciales en el acto.
