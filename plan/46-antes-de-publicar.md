# Antes de publicar — lo que pasa factura si se olvida

**Ref:** `plan/13-deploy.md` (variables de entorno), `plan/09-pagos.md` (Culqi),
`plan/44-mandaditos-courier.md` (el split), `AGENTS.md` §Pendientes para producción

> **Lo que ya se cerró de esta lista está en
> [`47-saneamiento.md`](47-saneamiento.md)**, con el detalle de cada arreglo y
> qué bloquea lo que queda.

Esto no es un ciclo de código: es la lista de lo que hoy está a medias y **solo
duele el día del lanzamiento**, cuando arreglarlo cuesta diez veces más. Está
ordenada por cuándo hay que hacerlo, no por dificultad.

Cada punto dice tres cosas: **qué pasa hoy**, **qué factura llega si se ignora**
y **cómo se arregla**.

---

## A. Irreversible: antes de subir el PRIMER AAB

Estas tres no se pueden deshacer después de publicar. No hay parche, no hay
migración, no hay soporte de Google que lo cambie.

### A1. El identificador de la app dice `anonymous` — ✅ decidido (ciclo 47)

> Es **`pe.mandaditos.app`**, el dominio `mandaditos.pe` invertido, y la app ya
> está registrada en el proyecto `mandaditos-pe` con su `google-services.json`
> en sitio. Falta subir a EAS la Service Account del proyecto nuevo: la que hay
> es de `tuencargoya` y sin cambiarla las push no salen.

**Cómo era:** `app.json` tenía `android.package` e `ios.bundleIdentifier` en
`com.anonymous.mandaditos`, el marcador que pone Expo cuando uno no elige.

**La factura:** el identificador es la clave primaria de la app en Play y en App
Store. Una vez publicada **no se cambia nunca**. Cambiarlo significa una ficha
nueva: se pierden las instalaciones, las reseñas, la calificación, la URL, el
historial de la consola y los usuarios se quedan en la app vieja sin
actualizaciones. Y "anonymous" es lo que el usuario ve en la URL de Play.

**Cómo se arregla:** elegir el definitivo —`pe.mandaditos.app` o el dominio real
al revés— y cambiarlo en `app.json` **antes del primer envío**. Arrastra dos
cosas más:

- `google-services.json` está emitido para el package actual. Hay que crear la
  app Android en Firebase con el nuevo y bajar el archivo otra vez, o las push
  dejan de llegar.
- ~~Las huellas SHA-1/SHA-256 de FCM van atadas a la firma y al package.~~
  **Falso, comprobado en el ciclo 47:** las huellas SHA solo hacen falta para
  Google Sign-In, Dynamic Links, phone auth y App Check. Este proyecto usa
  Firebase únicamente como transporte de las push, y para FCM basta con
  `google-services.json`.

### A2. La firma del AAB

**Hoy:** **no existe ningún keystore todavía.** Comprobado contra la API de EAS
en el ciclo 47: `pe.mandaditos.app → keystores: 0`. La versión anterior de este
documento decía que EAS ya lo tenía guardado y era incorrecto.

El keystore **nace en la primera build de EAS**: al correr
`eas build --platform android`, EAS ofrece generarlo y lo guarda en su servidor.
Hasta entonces no hay nada que respaldar.

> No confundirlo con `android/app/debug.keystore`, que sí está en el proyecto:
> ese viene con la plantilla de React Native, es idéntico en todos los proyectos
> del mundo y no sirve para Play. Ojo con que **las builds de release locales se
> firman hoy con él** — está así en `android/app/build.gradle`, con su comentario
> de advertencia. Para probar un APK a mano da igual; para Play, no.

**La factura:** perder el keystore es perder la app. Sin él no se puede publicar
una actualización de la app ya instalada; hay que empezar de cero con otro
identificador (ver A1), dejando a quien la tenga instalada en una versión que ya
nunca se actualiza. No lo arregla el soporte de Google.

**Cómo se arregla:** en cuanto exista, `eas credentials` → Android → *Keystore* →
*Download existing keystore*. Baja el `.jks` e imprime la contraseña del almacén,
el alias y la contraseña de la clave: **se guardan las cuatro cosas juntas**, en
el gestor de contraseñas de la empresa, fuera del repositorio.

### A3. Datos que Play pide y no se improvisan

**Hoy:**
- ✅ **Aceptación de Términos y Privacidad en la app:** Implementado mediante modal interactivo ([`TermsModal.tsx`](../mobile/src/components/TermsModal.tsx)) y casilla obligatoria en el registro ([`RegisterScreen.tsx`](../mobile/src/screens/auth/RegisterScreen.tsx)).
- ✅ **Páginas Legales del Backend:** `/privacidad` y `/borrar-cuenta` implementadas ([`privacidad.ts`](../backend/src/views/privacidad.ts)).
- 🚧 **Pendiente de Producción:** Desplegar el servidor en el dominio HTTPS final y llenar el formulario de **Seguridad de los Datos (Data Safety)** en Google Play Console declarando ubicación (primer y segundo plano), datos personales, fotos/documentos, pagos Culqi e identificadores FCM.

**La factura:** el envío se queda bloqueado en la consola si no se completa el formulario de Seguridad de los Datos.

**Cómo se arregla:** desplegar el backend en el dominio HTTPS final e ingresar a Play Console a llenar el cuestionario declarando exactamente el uso de datos del sistema.

---

### A4. Quién es el proveedor — falta el nombre (ciclo 74)

**Hoy:** hasta el ciclo 74 los documentos legales decían **"Mandaditos SAC"**, y esa sociedad no
existe. El RUC del titular es **10754611915**, que empieza en `10`: persona natural con negocio. Una
S.A.C. tendría RUC que empieza en `20`.

Ya está separado en dos conceptos y parametrizado, así que el cambio a S.A.C. es una variable:

| Concepto | Valor | Dónde vive |
|---|---|---|
| Nombre comercial | `Mandaditos` | `NOMBRE_COMERCIAL` en los dos `config/legal.ts` |
| RUC | `10754611915` | `LEGAL_RUC` (backend) |
| Razón social | **vacía** | `LEGAL_NAME` (backend) y `EXPO_PUBLIC_LEGAL_NAME` (app) |

**La factura:** con la razón social vacía, `/privacidad`, `/borrar-cuenta` y los Términos
identifican al proveedor solo por RUC. El reglamento del Libro de Reclamaciones exige el nombre del
proveedor, e Indecopi mira primero quién es la contraparte del contrato. Peor todavía es llenarlas
distinto entre backend y app: la web y la app declararían proveedores diferentes.

**Cómo se arregla:** copiar de la cabecera de la consulta RUC de SUNAT los apellidos y nombres
—`10754611915 - APELLIDOS NOMBRES`— y ponerlos **idénticos** en `LEGAL_NAME` y
`EXPO_PUBLIC_LEGAL_NAME`. En un RUC tipo 10 eso *es* la razón social; no hay denominación que buscar.

**Cuando exista la S.A.C.:** cambiar `LEGAL_RUC` al RUC 20, `LEGAL_NAME` a la denominación social, y
subir `TERMS_VERSION` en los dos `config/legal.ts` para que los usuarios acepten de nuevo. Cambió la
contraparte del contrato: la re-aceptación no es opcional.

### A5. Términos 2026-09-25 y domicilio fiscal (ciclo 77)

La landing publica los términos **2026-09-25**; la app sigue en 2026-09-24. **No se sube un AAB ni se
publica la landing con versiones distintas.** Lo que falta —texto en `TermsModal.tsx`, la versión en
los dos `config/legal.ts`, `LEGAL_ADDRESS` en los tres lados y el registro de aceptación al cancelar
tarde— está en [`77-terminos-2026-09-25.md`](77-terminos-2026-09-25.md).

---

## B. Configuración que hoy apunta a ninguna parte

### B1. Una build de producción sale sin backend

**Hoy:** `eas.json`, perfiles `preview` y `production`:

```json
"EXPO_PUBLIC_API_URL": "https://REEMPLAZAR-CON-LA-URL-DEL-SERVIDOR"
```

**La factura:** el AAB compila, se sube, se instala y **no funciona nada**: ni
login. Y como es una variable de compilación, arreglarlo es una build nueva y
otra revisión de Play.

**Cómo se arregla:** poner la URL real del backend desplegado. Verificarlo antes
de cada build:

```bash
grep -rn "REEMPLAZAR" mobile/eas.json && echo "NO CONSTRUIR"
```

### B2. Tráfico sin cifrar habilitado en producción — ✅ resuelto (ciclo 47)

> Resuelto con `mobile/app.config.js`: `usesCleartextTraffic` queda en `true`
> solo sin perfil de EAS o con el de desarrollo, y en `false` para `preview` y
> `production`.
>
> Matiz comprobado después, en los manifiestos fusionados del build real: el de
> release ya salía **sin** la clave, y el `true` del de debug viene del
> `src/debug/AndroidManifest.xml` del template de React Native, que solo aplica
> a depuración. El agujero no estaba abierto; lo que había era una clave en
> `app.json` que un cambio de versión o un `prebuild --clean` podían llevar al
> manifiesto principal. Lo de abajo se conserva por el razonamiento.

**Cómo era:** `app.json` tenía `android.usesCleartextTraffic: true` fijo, para
poder pegarle al backend de desarrollo en `http://192.168.x.x:3000`.

**La factura:** no es rechazo automático, pero deja la app aceptando HTTP en
producción: cualquiera en la misma red puede leer y modificar el tráfico —
incluidos los JWT. Y contradice lo que se declare en Seguridad de los Datos
sobre cifrado en tránsito.

**Cómo se arregla:** pasar `app.json` a `app.config.js` y activarlo solo en
desarrollo:

```js
// app.config.js
const esDesarrollo = process.env.EAS_BUILD_PROFILE === 'development'
module.exports = ({ config }) => ({
  ...config,
  android: { ...config.android, usesCleartextTraffic: esDesarrollo },
})
```

---

## C. Permisos y revisión de Play

### C1. Lo que ya se hizo (ciclo 45, commit `858d182`)

El AAB declaraba **38 permisos** y `app.json` solo listaba 7: el resto los metían
las librerías al fusionar sus manifiestos. Quedaron **8 declarados** y **26
bloqueados** con `android.blockedPermissions`.

Los que se fueron y por qué importan: `RECORD_AUDIO` (micrófono sin ninguna
función en la app — rechazo directo), `SYSTEM_ALERT_WINDOW` (dibujar sobre otras
apps, lo trae `expo-dev-client`, revisión manual garantizada),
`WRITE_EXTERNAL_STORAGE`, `USE_BIOMETRIC`/`USE_FINGERPRINT`, y veinte de badge y
launcher que arrastra `expo-notifications` — "escribir ajustes del launcher" en
una app de delivery es exactamente lo que dispara una revisión a mano.

**La regla, de acá en adelante:** cada permiso nuevo que aparezca se justifica
con una función visible o se bloquea. Comprobar el manifiesto **fusionado**, no
el de `app.json`, antes de cada release:

```bash
cd mobile && npx expo prebuild --platform android
grep -o 'uses-permission [^>]*' \
  android/app/build/intermediates/merged_manifest/*/*/AndroidManifest.xml | sort -u
```

> `android/` no está en git: lo regenera `prebuild` desde `app.json`. Editar el
> manifiesto a mano se pierde en la siguiente regeneración.

### C2. El GPS en segundo plano y la Divulgación Destacada (Prominent Disclosure)

**Hoy:**
- ✅ **Divulgación Destacada en la App (Prominent Disclosure):** Implementada en [`backgroundLocation.ts`](../mobile/src/tasks/backgroundLocation.ts) con un diálogo previo explícito antes de invocar los permisos del sistema nativo.
- 🚧 **Declaración en Play Console:** Falta llenar el formulario de declaración de ubicación en segundo plano en la consola de Google Play y adjuntar el vídeo demostrativo de 30-60 segundos (YouTube no listado) mostrando el aviso en la app y el rastreo en segundo plano funcionando.

**La factura:** sin la declaración aprobada y el vídeo adjunto en Play Console, Google rechaza cualquier actualización que solicite permisos de ubicación en segundo plano.

**Cómo se arregla:** grabar el vídeo demostrativo con la pantalla del móvil en uso y completar el formulario en la consola de Play antes del envío a revisión.

### C3. `expo-dev-client` viaja en las dependencias

**Hoy:** está en `dependencies`, no en `devDependencies`.

**La factura:** es de donde salía `SYSTEM_ALERT_WINDOW`. Ya está bloqueado, pero
conviene confirmar que el AAB de producción no lleva el lanzador de desarrollo.

**Cómo se arregla:** compilar con el perfil `production` (sin
`developmentClient`) y revisar el listado de permisos de C1 sobre el artefacto
final.

---

## D. Dinero: antes de cobrar de verdad

### D1. Las llaves de Culqi son de prueba

**Hoy:** `pk_test_…` / `sk_test_…`, cuenta sin verificar. El cobro real nunca se
ha ejecutado.

**Cómo se arregla:** cuenta Culqi verificada, llaves `pk_live`/`sk_live` en
`backend/.env` y en la app, webhook del panel apuntando al backend de producción,
y **una compra de prueba de punta a punta** con tarjeta, Yape y Plin antes de
abrir a clientes.

### D2. La contraseña del webhook está en el historial de git

**Hoy:** `CULQI_WEBHOOK_PASS` estaba escrita en claro en `plan/09-pagos.md`. Se
quitó del documento, **pero sigue en el historial de commits**.

**La factura:** cualquiera con acceso al repositorio —hoy o el día que se comparta
con alguien— puede firmar webhooks falsos y marcar pedidos como pagados.

**Cómo se arregla:** rotarla en CulqiPanel antes de pasar a producción. No sirve
de nada reescribir el historial si la contraseña sigue siendo válida.

### D3. El split no llega a la pasarela — el "float cero" no se cumple

**Hoy:** `merchant_charges` guarda la comisión y `paid_to_merchant`, pero el cargo
se hace contra la cuenta de la plataforma. `merchants.payout_ref` está vacío y
nadie lo usa.

**La factura:** es lo que el ciclo 44 evita a propósito. Si el dinero de la comida
pasa por la cuenta de Mandaditos, aparecen las tres cosas que ese diseño elimina
por construcción: retención de fondos de terceros, liquidación pendiente con cada
comercio y riesgo concursal sobre dinero que no es propio. Y la frase comercial
—"cobras al instante, antes de cocinar"— deja de ser cierta.

**Cómo se arregla:** en este orden, que es el del ciclo 44:

1. Preguntarle a Culqi si tienen **modo marketplace o split en Perú**. No hay
   documentación pública; es la pregunta 1 de la lista del ciclo 44 y sigue sin
   respuesta. Sin eso no se puede escribir el payload.
2. Quién hace el KYC de cada comercio, si ellos o nosotros.
3. Reembolso total y parcial por API.
4. Si se puede descontar de un split futuro lo reembolsado en uno pasado.

Si la 1 es **no**, el respaldo es cuenta segregada con liquidación corta: legal,
pero reintroduce float y tesorería. El ciclo 44 pide documentarlo **como
respaldo, no como plan**.

Mientras tanto, la métrica de control del ciclo 44 ya se puede consultar: cargos
`PAID` sin `split_ref` solo deberían existir por fallo de la pasarela — hoy son
el 100%.

### D4. Un pedido se cocina antes de que el pago se confirme — ✅ resuelto (ciclo 47)

> Un comercio no recibe pedidos sin pagar: el aviso sale del webhook al
> confirmarse el pago, y el tablero filtra por `payment_status = 'paid'`. El
> efectivo se va del checkout de Courier — un pedido en efectivo nunca estaría
> pagado al crearse.

**Cómo era:** el aviso a la cocina salía al crear el pedido y la confirmación
del pago llegaba después, por webhook.

**La factura:** una tarjeta rechazada deja comida hecha que nadie paga. Con dos
locales en piloto se absorbe; con veinte, no.

**Cómo se arregla:** o se avisa a la cocina recién con el webhook —cuesta los
segundos del cobro— o un barrido cancela los `PREPARING` con pago `pending` más
viejos de N minutos. Es decisión de negocio, no técnica.

### D5. Cambiar la tarifa después de cobrar — ✅ resuelto (ciclo 47)

> El precio se congela al emitir el cargo: `PUT /orders/:id/fee` responde
> **409 `precio_congelado`**. Un cambio posterior solo vale para pedidos nuevos.

**Cómo era:** el importe cobrado no se reescribía, pero el filtro era silencioso
— la tarifa del pedido cambiaba, el registro de pago no, y el cliente veía un
precio nuevo sobre un cobro viejo.

**Cómo se arregla:** o `PUT /orders/:id/fee` responde 409 cuando ya hay cargo
emitido, o se cobra/devuelve la diferencia. Hoy no hace ninguna de las dos.

### D6. El webhook no es idempotente — ✅ resuelto (ciclo 47)

> `POST /webhooks/culqi` ya guarda cada evento antes de procesarlo y descarta
> los repetidos. La función además pasó a ser una sola sentencia con
> `ON CONFLICT DO NOTHING ... RETURNING`, porque el `SELECT`+`INSERT` anterior
> dejaba pasar dos reintentos simultáneos.

**Cómo era:** `merchantPayments.registrarEventoWebhook` implementaba el guardado
en `payment_events` que pide el ciclo 44 —"cada webhook se guarda ANTES de
procesarlo"— y **no lo llamaba nadie**.

**La factura:** las pasarelas reintentan. Hoy salva la situación que
`confirmarPago` filtra por `status = 'PENDING'`, pero cualquier efecto que se
añada al handler (una notificación, un asiento contable) se ejecutará dos veces.

### D7. Descuadre de borde en `merchant_charges` — ✅ resuelto (ciclo 47)

> El tope se le pone al descuento y no al resultado, así que la identidad se
> cumple para cualquier promoción.

**Cómo era:** `charged_amount` se limitaba con `Math.max(0.1, subtotal −
descuento)` pero `discount_amount` guardaba el descuento entero. Con una
promoción mayor que el subtotal, `items_subtotal − discount_amount ≠
charged_amount`.

**La factura:** contabilidad que no cuadra en la tabla que es la fuente de verdad
de lo cobrado, y es inmutable por diseño.

---

## E. Operación (ya listadas en `AGENTS.md`, no se repiten acá)

`DRIVER_REQUIRES_REVIEW` encendido, rate limits que hoy viven en memoria del
proceso, T&C del cliente y addenda del repartidor, verificación del teléfono.
Todas con su prioridad en §Pendientes para producción.

---

## F. Limpieza

- ~~`PromotionsScreen` sin ruta~~ — ✅ enrutada en el ciclo 47. No era una
  pantalla mock: ya consumía el catálogo real.
- El mock de la pantalla de inicio ya se fue (commit `471e1f6`). Antes de
  publicar, una pasada buscando lo que quede:
  `grep -rn "mock\|Burger House\|Pizza Palace" mobile/src`.

---

## Verificación mínima antes de cada build de producción

```bash
# 1. Compila
cd mobile   && npx tsc --noEmit
cd ../backend && npx tsc --noEmit

# 2. Nada apunta a un marcador
grep -rn "REEMPLAZAR" mobile/eas.json

# 3. Nada de pruebas en el camino del dinero
grep -rn "pk_test_\|sk_test_" mobile/src backend/src

# 4. La razón social está puesta y dice lo mismo en los dos lados
grep -h "LEGAL_NAME" backend/.env mobile/.env | sed 's/.*LEGAL_NAME=//' | sort -u | wc -l
#   tiene que imprimir 1, y el valor no puede estar vacío

# 5. Los permisos del artefacto, no los de app.json
cd mobile && npx expo prebuild --platform android
grep -o 'uses-permission [^>]*' \
  android/app/build/intermediates/merged_manifest/*/*/AndroidManifest.xml | sort -u
```

Los cinco tienen que salir limpios. El tercero encuentra las llaves de prueba en
`useCulqi.ts`, que es exactamente el sitio donde olvidarlas cuesta dinero.
