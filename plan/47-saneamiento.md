# Ciclo 47 — Saneamiento: un solo reloj, un solo cobro, un solo entorno

**Depende de:** Ciclo 45 (cobros en app), Ciclo 44 (Courier)
**Ref:** [`46-antes-de-publicar.md`](46-antes-de-publicar.md) (el checklist), `AGENTS.md` §Pendientes para producción

El ciclo 46 listó lo que solo duele el día del lanzamiento. Este lo va cerrando,
por fases ordenadas según lo que cuesta arreglarlas **después**, no según lo
difíciles que son.

La regla que atraviesa todo el ciclo, y que vale para las tres primeras fases:

> **Cuando dos cosas deciden lo mismo, tarde o temprano dicen cosas distintas.**
> Dos relojes, dos importes, dos configuraciones para dos entornos.

---

## Fase 0 — Lo cerrado ✅

### 0.1 y 0.2 · Los vencimientos los decide Postgres

Tres sitios comparaban con `Date.now()` una fecha que había escrito la base con
`now() + interval`. Dos relojes decidiendo lo mismo, y con la API y Postgres en
máquinas distintas —el caso desde el primer día: la API local contra Supabase—
el desfase existe siempre.

| Dónde | Qué se rompía |
|---|---|
| `config/deliveryCode.ts` | El código de entrega vence a los 15 min según la base, pero lo declaraba vencido el proceso. Adelantado: el repartidor teclea un código válido y le dicen que caducó. Atrasado: la ventana dura más de lo que dice el diseño |
| `services/merchantOrders.ts` · `verificarCodigoRecojo` | Lo mismo con el código de recojo del comercio |
| `services/refreshTokens.ts` | El vencimiento se escribía con el reloj del proceso y `consumeRefreshToken` ya lo comparaba con `now()`: la misma fila enfrentaba dos relojes |

`isDeliveryCodeActive` desaparece y pasa a ser `SQL_CODIGO_ENTREGA_ACTIVO`, un
fragmento SQL que se interpola en las dos consultas que lo necesitan; la
vigencia llega resuelta de la base como booleano. El refresh guarda
`now() + make_interval(secs => $4)` — la constante de 30 días sigue mandando,
ahora en segundos.

> **Esto no es sincronización de relojes**, y conviene no confundirlo. No hay
> varios nodos negociando una hora común: NTP entre procesos, Berkeley y
> Cristian no aplican. La solución no es sincronizar dos relojes, es **no tener
> dos**. Un reloj manda, y es el de Postgres.
>
> Donde el reloj sí es un problema que no se controla es el del teléfono: nunca
> confiar en una hora que venga del móvil para decidir nada. Hoy no se hace.

### 0.3 · `merchant_charges` cuadra siempre

El tope se le ponía al resultado —`Math.max(0.1, subtotal − descuento)`— y el
descuento se guardaba entero, así que una promoción mayor que el carrito rompía
la identidad de la tabla que es fuente de verdad de lo cobrado, y que es
inmutable por diseño. Ahora el tope se le pone **al descuento**:

```
subtotal=30   descuento=100  → aplicado=29.90  cobrado=0.10   ✓ cuadra
subtotal=0.05 descuento=10   → aplicado=0      cobrado=0.05   ✓ cuadra
```

`MINIMO_COBRABLE` (S/0.10) existe porque un cargo de S/0 lo rechaza la pasarela.

### 0.4 · `PromotionsScreen` enrutada

No era una pantalla mock: ya estaba conectada al catálogo y navegaba a comercios
reales, pero no estaba en `CourierStack` ni en `CourierStackParamList`. Ahora
tiene ruta y entrada desde el "Ver todos" de la sección de promociones.

---

## Fase 1 — La identidad de la app ✅

**Es lo único del plan que no se puede hacer después.** El identificador es la
clave primaria de la app en Play y en App Store, y tras publicar no se cambia:
sería una ficha nueva, sin instalaciones, sin reseñas y con otra URL.

Era `com.anonymous.mandaditos`, el marcador que pone Expo cuando uno no elige.
El dominio de la empresa es **mandaditos.pe**, así que el identificador es su
forma invertida:

```
pe.mandaditos.app     ← android.package e ios.bundleIdentifier
```

Se eligió con `.app` al final y no `pe.mandaditos` a secas porque un
identificador de dos segmentos, aun siendo válido, incomoda a varias
herramientas de la cadena de compilación.

**Firebase, hecho.** La app quedó registrada en un proyecto nuevo:

| | Antes | Ahora |
|---|---|---|
| Proyecto | `tuencargoya` (37459208076) | **`mandaditos-pe`** (302642669269) |
| App Android | `1:37459208076:android:3dcb…` | **`1:302642669269:android:8ed9e08ea27d76eb0de45c`** |
| Package | `com.anonymous.mandaditos` | **`pe.mandaditos.app`** |

`google-services.json` reemplazado y `expo prebuild` regenerado, con lo que
`applicationId` pasa a `pe.mandaditos.app` y `processDebugGoogleServices` vuelve
a pasar. El `namespace` de Gradle sigue en `com.anonymous.mandaditos` a
propósito: es el paquete Java de las fuentes, no lo que ve Play ni Firebase, y
cambiarlo obliga a mover `MainActivity` y `MainApplication` de carpeta. Un
`prebuild --clean` lo haría solo, cuando convenga.

> **Las huellas SHA-1/SHA-256 no hacen falta.** Lo dije antes y era incorrecto:
> son obligatorias para Google Sign-In, Dynamic Links, phone auth y App Check, y
> el proyecto no usa ninguno — Firebase acá es solo el transporte de las push.
> Para FCM a secas, con `google-services.json` basta.

**La credencial de envío también se rehizo.** La que EAS tenía era una Service
Account de `tuencargoya`; ahora es la de `mandaditos-pe`
(`firebase-adminsdk-fbsvc@mandaditos-pe.iam.gserviceaccount.com`), asignada a
los dos identificadores:

```
com.anonymous.mandaditos     FCM V1 → mandaditos-pe
pe.mandaditos.app            FCM V1 → mandaditos-pe
```

El detalle que casi lo deja a medias: **EAS guarda las credenciales por
identificador de aplicación**, y subir la clave solo creó la entrada del
identificador viejo. La del nuevo había que crearla aparte, con la misma
Service Account — no hace falta generar otra. Sin ese paso el síntoma habría
sido de los que cuesta diagnosticar: `/push/register` responde 200, el token se
guarda, y no llega ninguna notificación.

La entrada del identificador viejo se deja viva mientras haya dev clients
instalados con `com.anonymous.mandaditos`.

### Qué implica para el trabajo diario

Cambiar el package no es cosmético: para Android, `pe.mandaditos.app` y
`com.anonymous.mandaditos` son **dos aplicaciones distintas**. Y los tres
cambios recientes —package, `expo-system-ui` y los permisos recortados— son
nativos: ninguno entra recargando el bundle de JavaScript.

```bash
adb uninstall com.anonymous.mandaditos    # el dev client viejo
npx expo run:android                      # uno nuevo, ya con pe.mandaditos.app
```

Después de esa vez, el desarrollo vuelve a ser el de siempre: recargar JS y
listo, hasta el próximo cambio nativo.

> **Al probar push, no mezclar builds.** Los tokens son por proyecto de
> Firebase: el dev client viejo lleva dentro el `google-services.json` de
> `tuencargoya` y sus tokens apuntan ahí; los del build nuevo salen contra
> `mandaditos-pe`. Que el viejo no reciba algo no dice nada sobre la
> configuración nueva.

### Lo único que queda, y es de producción

**Respaldar el keystore** — pero todavía no existe: EAS reporta `keystores: 0`.
Nace en la primera build de EAS, y ahí mismo se descarga y se guarda, con su
contraseña de almacén, alias y contraseña de clave. Mientras tanto las builds
locales se firman con el `debug.keystore` de la plantilla, que sirve para
instalar a mano y no para Play. Detalle en [`46-antes-de-publicar.md`](46-antes-de-publicar.md) §A2.

---

## Fase 2 — Un solo entorno por compilación

### 2.1 · El tráfico sin cifrar solo en desarrollo ✅

`app.json` fijaba `usesCleartextTraffic: true` para poder pegarle al backend de
la LAN por HTTP, y esa clave no distingue entre compilar para el escritorio y
compilar para repartir.

> **Corrección sobre lo que se dijo al hacerlo:** *no* estaba llegando al APK de
> release. Al revisar los manifiestos fusionados del build real, el de release
> sale **sin** `usesCleartextTraffic` y el de debug **con** él — y viene del
> `android/app/src/debug/AndroidManifest.xml` del template de React Native, que
> por definición solo aplica a compilaciones de depuración. Es decir: el agujero
> no estaba abierto. Lo que había era un arma cargada — una clave en `app.json`
> que el template actual no dispara, y que un cambio de versión o un
> `prebuild --clean` podrían llevar al manifiesto principal, que sí aplica a
> release. `app.config.js` la descarga.

Nuevo `mobile/app.config.js`: Expo lee `app.json`, lo normaliza y se lo pasa
como `config`; ahí solo se sobrescribe lo que depende del entorno. Comprobado:

```
sin perfil (expo start / run:android local) → usesCleartextTraffic: true
EAS_BUILD_PROFILE=development              → true
EAS_BUILD_PROFILE=preview | production     → false
```

`app.json` sigue siendo la configuración base y la fuente de verdad de todo lo
demás. Lo dinámico se queda en lo mínimo: una sola clave, y de seguridad.

### 2.2 · El backend desplegado 🚧 Bloqueada: hace falta un servidor

Es el cuello de botella real de todo lo que queda. Sin esto no hay APK que
funcione fuera del escritorio de quien lo compiló, ni prueba con un repartidor.

- Desplegar el backend Express, con las variables de `backend/.env` como
  secretos del proveedor y no en el repositorio.
- Poner esa URL en `eas.json` (`preview` y `production`) y en `mobile/.env`.
  Hoy los dos perfiles dicen `https://REEMPLAZAR-CON-LA-URL-DEL-SERVIDOR`.
- Apuntar el webhook de Culqi ahí, y **rotar `CULQI_WEBHOOK_PASS`**: la actual
  sigue en el historial de git y con ella se firman webhooks falsos que marcan
  pedidos como pagados.

**Verificación:** compilar el APK de release, instalarlo con la PC apagada y
hacer login. Si entra, la fase está cerrada.

---

## Fase 3 — Que el dinero esté bien

### 3.1 · El webhook es idempotente ✅

`merchantPayments.registrarEventoWebhook` implementaba lo que pide el ciclo 44
—cada webhook se guarda ANTES de procesarlo, para poder reprocesar si el handler
falla— y no lo llamaba nadie. Ahora `POST /webhooks/culqi` lo consulta antes de
tocar nada, y un evento repetido sale con `{ received: true, duplicate: true }`
sin volver a ejecutar el handler.

Además la función pasa a ser **una sola sentencia** con
`ON CONFLICT DO NOTHING ... RETURNING`. Antes hacía `SELECT` y luego `INSERT`:
dos reintentos simultáneos de la pasarela pasaban los dos por el `SELECT` antes
de que ninguno insertara, y el evento se procesaba por duplicado — justo lo que
la función existe para impedir.

La clave del evento es el `id` que mande Culqi; si no lo manda, `tipo:id-del-objeto`,
que identifica igual de bien "este cargo, este desenlace".

Hasta hoy lo salvaba que `confirmarPago` filtra por `status = 'PENDING'`. Eso
dejaba de bastar en cuanto el handler ganara cualquier efecto nuevo: un push, un
asiento contable, una notificación al comercio.

### 3.2 · El split real 🚧 Bloqueada: falta respuesta de Culqi

`merchant_charges` ya guarda la comisión y `paid_to_merchant`, pero el cargo se
hace contra la cuenta de la plataforma y `merchants.payout_ref` está vacío. Sin
eso, el dinero de la comida pasa por Mandaditos y el "float cero" del ciclo 44
no se cumple: reaparecen la retención de fondos de terceros, la liquidación
pendiente con cada comercio y el riesgo concursal sobre dinero ajeno.

Las cuatro preguntas del ciclo 44, en orden, siguen sin respuesta. No hay
documentación pública de un modo marketplace en Culqi, así que **la primera hay
que preguntarla, no investigarla**:

1. ¿Tienen modo marketplace o split en Perú?
2. ¿El KYC de cada comercio lo hacen ellos o nosotros?
3. ¿Reembolso total y parcial por API?
4. ¿Se puede descontar de un split futuro lo reembolsado en uno pasado?

Si la 1 es **no**, el respaldo es cuenta segregada con liquidación corta: legal,
pero reintroduce float y tesorería. El ciclo 44 pide documentarlo **como
respaldo, no como plan**.

Métrica de control mientras tanto: cargos `PAID` sin `split_ref` solo deberían
existir por fallo de la pasarela. Hoy son el 100%.

### 3.3 · Las dos políticas, decididas y aplicadas ✅

**Un comercio no recibe pedidos sin pagar.** Es la regla, y evita el pedido
fantasma: comida ocupando la cocina que una tarjeta rechazada deja sin pagar.

Antes el aviso salía al crear el pedido, con el cobro todavía por delante. Ahora
sale de `anunciarPedidoPagado`, que llama el webhook al confirmar el pago, y son
tres cosas a la vez: el `merchant:order:new` por socket, el push a quien atiende
el panel y el "Pedido en preparación" al cliente. El tablero de la cocina
(`tableroMerchant`) además filtra por `orders.payment_status = 'paid'`, así que
un pedido sin cobrar no aparece ni aunque el aviso se pierda.

> **Consecuencia: se va el efectivo del checkout de Courier.** Un pedido en
> efectivo no está pagado al crearse, así que nunca llegaría a la cocina — se
> quedaría muerto. El `checkoutSchema` acepta ahora `YAPE | PLIN | TARJETA`, sin
> valor por defecto, y la app deja de ofrecer la opción. El **reparto** se sigue
> pagando en la puerta: eso no pasa por la pasarela y no cambia.

**El precio se congela al emitir el cargo.** Lo que se cobra es lo que se pactó
al hacer el pedido; un cambio posterior solo vale para pedidos nuevos.

Para la comida ya se cumplía: `merchant_charges.charged_amount` se escribe en el
checkout y no se vuelve a tocar, y `menuVersion` protege del cambio de carta a
mitad de la elección. Faltaba `PUT /orders/:id/fee`, que traía un
`WHERE ... provider_payment_id IS NULL` silencioso: la tarifa del pedido cambiaba,
el registro de pago no, y el cliente veía un precio nuevo sobre un cobro viejo.
Ahora responde **409 `precio_congelado`** si el pedido ya tiene cargo emitido.

---

## Fase 4 — Antes de que entre gente que no seas tú 🚧

1. `DRIVER_REQUIRES_REVIEW` encendido al desplegar. Con ella apagada, cualquiera
   que se registre reparte sin presentar un papel.
2. Cambiar las contraseñas del seed: cuatro cuentas con `password123`, una de
   ellas `PLATFORM_ADMIN`, vivas en la única base que existe.
3. Borrar las cuentas de prueba de julio (`test@test.com`, `driver15@test.pe`,
   `third15@test.pe`).
4. ~~T&C del cliente y aceptación en registro~~ ✅ Hecho: Modal de Términos y Condiciones y Política de Privacidad con casilla de aceptación obligatoria en el registro ([`RegisterScreen.tsx`](../mobile/src/screens/auth/RegisterScreen.tsx) + [`TermsModal.tsx`](../mobile/src/components/TermsModal.tsx)).
5. ~~Divulgación destacada (Prominent Disclosure) para GPS en segundo plano~~ ✅ Hecho: Diálogo explícito previo antes de solicitar el permiso nativo ([`backgroundLocation.ts`](../mobile/src/tasks/backgroundLocation.ts)).
6. Formularios de Play Console: Llenar el cuestionario de **Seguridad de los Datos (Data Safety)** y la **Declaración de Permisos de Ubicación** adjuntando el vídeo demostrativo de 30-60s.
7. Publicar política de privacidad y borrado de cuenta en el dominio HTTPS de producción.

---

## Fase 5 — El día que una instancia no dé 📋

No antes, y no por gusto. Con dos comercios en Paita y un monolito Express, una
instancia sobra durante mucho tiempo; escalar vertical primero.

Lo que hay que arreglar **antes** de poner un balanceador, que es lo fácil y lo
último:

| Pieza | Qué pasa hoy con dos instancias |
|---|---|
| Socket.IO sin adaptador (`ws/io.ts`) | Las rooms viven dentro de un proceso: un cliente en el nodo A nunca recibe el `order:new` que emite el nodo B. Se resuelve con `@socket.io/redis-adapter`; las sesiones pegajosas son peor, reintroducen estado en el enrutado |
| Seis `setInterval` (`orderSweep`, `bidSweep`, `documentSweep`, `attachmentSweep`, `sanctionSweep`, `presence`) | Corren los seis por duplicado: dos publicaciones del mismo mandado a la flota, dos push al mismo repartidor, dos procesos compitiendo por expirar la misma oferta. Se resuelve con un worker único o `pg_advisory_lock` |
| Rate limits en memoria del proceso | Cada instancia cuenta por su lado y el tope real se multiplica. Incluye el `ultimoAvisoDocumentos` del ciclo 43, que avisaría al admin una vez por nodo |

El balanceador en sí no se elige: si el despliegue va a Railway, Render o Fly, es
el suyo. Si es un VPS, nginx o Caddy.

---

## Estado

| Fase | Estado | Qué la desbloquea |
|---|---|---|
| 0 · Relojes, importes, limpieza | ✅ | — |
| 1 · Identidad de la app | ✅ | Falta respaldar el keystore |
| 2.1 · Cleartext por perfil | ✅ | — |
| 2.2 · Backend desplegado | 🚧 | Contratar y desplegar |
| 3.1 · Webhook idempotente | ✅ | — |
| 3.2 · Split real | 🚧 | Respuesta de Culqi a la pregunta 1 |
| 3.3 · Cocina y tarifa | ✅ | — |
| 4 · Operación y legal | 🚧 | Despliegue + textos legales |
| 5 · Dos instancias | 📋 | Medir que una no da |

**[SKILL]:** react-native-expert
