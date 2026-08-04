# Ciclo 28 — Endurecimiento: lo que estaba abierto y ya no

**Depende de:** Ciclo 27 (ofertas), Ciclo 15 (contacto y PII)

> **ESTADO: IMPLEMENTADO.** Cada control se verificó contra un servidor levantado,
> con la petición que lo ataca. Los datos de la prueba se borraron.

## Qué había

Nada de esto es teórico: son cosas que estaban en el código y se podían usar.

### 1. El secreto de los tokens tenía un valor por defecto escrito en el repositorio

```ts
const JWT_SECRET = process.env.JWT_SECRET || 'mandaditos-dev-secret-change-in-prod'
```

Un despliegue al que se le olvide la variable **arranca igual** y firma con un secreto que
está en el código. Cualquiera que lo lea puede fabricarse un token así:

```js
jwt.sign({ userId: '…', role: 'PLATFORM_ADMIN' }, 'mandaditos-dev-secret-change-in-prod')
```

y entrar como administrador. Lo peor no es el secreto: es que **arranca sin quejarse**, así que
nada avisa de que está pasando.

Y había una **segunda copia** en `ws/tracking.ts`, con un valor por defecto **distinto**
(`'mandaditos-dev-secret'`). Sin la variable de entorno, el HTTP y el socket firmaban con secretos
diferentes: la sesión valía para uno y no para el otro.

**Ahora:** el proceso no levanta sin `JWT_SECRET`, y el socket usa `verifyToken()` del middleware, que
es la única copia de las reglas.

### 2. `jwt.verify` sin declarar el algoritmo

Aceptaba cualquiera de los que la librería soporte. La versión 9 rechaza `alg: none` por su cuenta,
pero depender de eso es dejar la puerta cerrada solo por fuera: el día que se añada una clave pública
para RS256, un atacante puede firmar con HS256 usando esa clave pública como secreto.

**Ahora:** `algorithms: ['HS256']`, más `issuer` y `audience`.

> ⚠ Al añadir `issuer`/`audience`, **los tokens emitidos antes dejan de valer**. Quien tuviera sesión
> abierta la pierde una vez y vuelve a entrar.

### 3. Probar contraseñas no costaba nada

`/auth/login` no tenía límite: un diccionario contra una cuenta conocida solo costaba tiempo de red.

**Ahora:** 10 intentos cada 15 minutos por IP.

### 4. El login decía qué correos tienen cuenta, sin acertar ninguna contraseña

Con un correo que no existía, la respuesta salía **de inmediato**; con uno que sí, tardaba lo que
tarda bcrypt. Medir esa diferencia da la lista de clientes de la plataforma.

Se arregla en tres capas, y las tres hacen falta:

1. **Comparar siempre**, exista o no el usuario, contra un hash de relleno.
2. **Rehasheo progresivo**: el relleno usa el coste actual (12) y los hashes guardados eran de coste
   10, cuatro veces más rápidos — así que la señal seguía ahí, invertida. Medido: 0.20 s contra
   0.42 s. Al iniciar sesión con éxito, un hash de coste viejo se rehace con el actual.
3. **Piso de tiempo** de 600 ms en las respuestas fallidas, que cierra la diferencia ahora y la deja
   cerrada aunque el coste vuelva a cambiar.

### 5. Sin cabeceras de seguridad ni tope al cuerpo de la petición

`express.json()` aceptaba el tamaño que le mandaran: unas cuantas peticiones grandes y el proceso se
queda sin memoria.

**Ahora:** `helmet()` y `express.json({ limit: '64kb' })`.

### 6. Ofertar podía usarse para acosar (ciclo 27)

Cada oferta manda una notificación al cliente. Sin límite, un repartidor podía ofertar y retirar en
bucle y convertir el teléfono de alguien en una alarma.

**Ahora:** 30 ofertas por minuto y repartidor.

### 7. Una escalada de privilegios no dejaba rastro

`requireRole` devolvía 403 en silencio. **Ahora** lo registra con usuario, rol y ruta.

### 8. Las fotos de los encargos se servían a cualquiera

```ts
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')))
```

Sin sesión, sin comprobar nada. Y el nombre del archivo era
`receipt_<timestamp>_<6 chars aleatorios>`: **adivinable**, así que no hacía falta ni que se filtrara
una URL. El contenido es la foto del encargo de alguien, con su dirección de fondo si se ve.

Se cambió el modelo entero, no solo el permiso:

| Antes | Ahora |
|---|---|
| `GET /uploads/<archivo>` público | `GET /orders/:id/receipt`, con sesión y comprobando que sea el cliente dueño o el repartidor asignado |
| Nombre `receipt_<timestamp>_<6 chars>` | 16 bytes aleatorios (`receipt_<32 hex>.<ext>`) |
| Extensión tomada de `originalname` | Derivada del mimetype, de una lista cerrada |
| `/jpeg|jpg|png|webp/.test(mimetype)`, sin anclas — `image/jpeg-loquesea` pasaba | Allowlist exacta: `image/jpeg`, `image/png`, `image/webp` |
| En la base, la ruta `/uploads/<archivo>` | Solo el nombre; la ruta la construye `mapOrder` |
| `receiptImageUrl` salía para cualquiera que viera el pedido | Solo bajo `canSeeContacts`, la misma regla que los teléfonos |

**SVG queda fuera de la lista a propósito**: es XML y admite `<script>`. Servido con
`Content-Type: image/svg+xml`, un navegador lo ejecuta.

### 9. La cola offline podía apuntar la foto de un pedido a cualquier archivo

`POST /offline/sync` aceptaba un evento `RECEIPT_UPLOAD` y escribía `receipt_image_url` con **la
cadena que mandara el repartidor**. Mientras esa columna solo alimentaba una URL estática, era feo.
En cuanto pasó a nombrar un archivo del disco, se volvió path traversal.

El primer arreglo fue validar la forma del nombre, y **la prueba demostró que no bastaba**: un nombre
bien formado *de otro pedido* pasa igual. Ahí la columna es un puntero libre dentro del directorio, y
quien está asignado a su propio pedido puede leer lo que ese puntero señale — apuntarlo a la foto de
otro encargo era todo lo que hacía falta. Comprobado en la prueba: el puntero se movió y la foto real
quedó huérfana.

**Ahora `RECEIPT_UPLOAD` no escribe nada.** Se acepta para que las colas viejas drenen y se descarta.
Un evento offline nunca pudo subir una foto —el archivo no viaja en la cola—, así que lo único que
hacía era mover el puntero. La foto se registra donde se recibe, con un nombre que genera el
servidor.

---

## Lo que ya estaba bien

Conviene dejarlo escrito para no “arreglarlo” otra vez:

- **Cero SQL construido con plantillas.** Todo va por parámetros posicionales. Las únicas
  interpolaciones (`ORDER_COLUMNS`, `BID_SELECT`) son constantes del propio código.
- **Contraseñas con bcrypt**, nunca en claro ni reversibles.
- **`.env` fuera de git**; los `.env.example` solo llevan marcadores.
- **El registro no deja elegir `PLATFORM_ADMIN`**: el enum de Zod solo admite `CLIENT` y `DRIVER`.
- **La regla de PII del ciclo 23** se sostiene en todos los caminos.

---

## Verificación

Contra un servidor levantado, con la petición que ataca cada control:

| Qué se probó | Resultado |
|---|---|
| `' OR 1=1--` en el correo | 400 — lo corta el validador de email |
| `' OR '1'='1` en la contraseña | 401 — parámetro posicional, nunca concatenado |
| Tiempo: correo inexistente vs contraseña mala | 0.6018 s / 0.6023 s — indistinguibles |
| 12 intentos de login seguidos | 401×4, luego 429 |
| Token firmado con `'mandaditos-dev-secret-change-in-prod'` | 401 |
| Token firmado con `'mandaditos-dev-secret'` (el del socket) | 401 |
| Token con `alg: none` | 401 |
| Token con el secreto real pero sin `issuer`/`audience` | 401 |
| Cuerpo de 196 KB | 413 |
| Arranque sin `JWT_SECRET` | El proceso no levanta |
| Cabeceras | CSP, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`; sin `X-Powered-By` |
| Otro cliente contra un pedido ajeno (`bids`, `fee`, `status`, `contact`, `accept`) | 403 en los cinco |
| Un cliente usando rutas de repartidor o de admin | 403 en los cinco |
| Repartidor no asignado mirando `/orders/available` y `/orders/:id` | Sin teléfonos, sin nombre de quien recibe, sin nombre del cliente |
| Lista de ofertas que ve el cliente | Sin teléfono ni correo; nombre abreviado ("Auditor P.") |
| 35 ofertas seguidas | 29 pasan, 6 con 429 |
| `<script>alert(1)</script>` en la descripción | Se guarda tal cual y vuelve como JSON con `nosniff`; no hay HTML donde ejecutarse |
| `GET /uploads/…` y `GET /uploads/../.env` | 404 — la ruta ya no existe |
| Foto pedida por el cliente dueño y por el repartidor asignado | 200 `image/png`, con `Cache-Control: private, no-store` |
| Foto pedida por otro cliente / sin sesión / con token inventado | 403 / 401 / 401 |
| Subir PHP, SVG o `image/jpeg-evil` | 400 en los tres |
| Nombres `../../.env`, `/etc/passwd`, `receipt_x.jpg%00.png`, mayúsculas, extensión `.exe` | Rechazados por `resolveReceiptPath` |
| `RECEIPT_UPLOAD` por la cola con nombre malicioso **y con nombre bien formado** | La cola drena, no escribe, y la foto real sigue sirviéndose |

**Efecto observado en la base:** las cuentas que iniciaron sesión durante la prueba pasaron de coste
10 a 12 solas. Las que no, siguen en 10 y se pondrán al día cuando entren.

---

## Configuración nueva

| Variable | Para qué | Si falta |
|---|---|---|
| `JWT_SECRET` | Firma de los tokens | **El servidor no arranca** |
| `TRUST_PROXY` | `true` con ngrok o PaaS delante | Los límites cuentan a todos como un solo cliente, y `express-rate-limit` avisa con `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` |
| `CORS_ORIGINS` | Lista separada por comas | `*` |

`TRUST_PROXY` **solo** debe activarse si hay un proxy delante. Sin él, confiar en `X-Forwarded-For`
deja que cualquiera se invente su IP y esquive los límites escribiéndola a mano.

---

## Lo que sigue abierto

- **Los tokens duran 7 días y no se pueden revocar.** Un token robado sirve una semana y cerrar
  sesión solo lo borra del teléfono. La solución es tokens de refresco con una lista de revocación;
  es un ciclo propio.
- **El registro sigue diciendo si un correo ya tiene cuenta** (409). La alternativa —responder 201 y
  avisar por correo— necesita envío de email, que no existe todavía. Decirle a alguien que su
  registro funcionó cuando no es cierto es peor que este dato.
- **La contraseña mínima son 6 caracteres** y no se comprueba contra listas de contraseñas
  filtradas.
- **Sin bloqueo por cuenta.** El límite es por IP: alguien con muchas IPs puede seguir probando
  contra una cuenta concreta, despacio.
