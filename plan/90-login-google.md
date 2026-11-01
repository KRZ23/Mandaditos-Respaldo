# Plan 90 — Inicio de sesión con Google

> Plan de implementación. La investigación previa —librerías, las tres SHA-1,
> consentimiento, lo que exige Play Console— está en
> [`65-login-google.md`](65-login-google.md). Esto la convierte en trabajo
> concreto y actualizado al estado del repositorio después del ciclo 84.
>
> **Estado (2026-11-01): implementado en código** (rama `feat/login-google`).
> Falta lo que solo puede hacer el dueño de la cuenta de Google: §8 (proyecto,
> pantalla de consentimiento, client IDs, las tres SHA-1) y las variables de §7.2.
> Sin `GOOGLE_CLIENT_IDS` el backend responde 503, y sin
> `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` la app no muestra el botón: nada se rompe
> mientras tanto.
>
> Escrito como "ciclo 85" antes de que ese número se usara para el alta de
> repartidores; la migración que aquí se llama `82_login_google.sql` es
> **`86_login_google.sql`**, y se aplica sola al desplegar (`npm run migrate`),
> sin proxy ni `psql -f`.

## 0. Lo que cambió al implementarlo

- **Nadie queda en un callejón sin salida.** Si el correo ya tiene cuenta y no
  se enlaza sola, `/auth/google` responde `409 usa_password` con
  `vinculable: true` y el correo; la app pide la contraseña de esa cuenta y
  llama a **`POST /auth/google/link`** `{ idToken, password }`. Con las dos
  pruebas (buzón por Google, cuenta por contraseña) se enlaza y el correo queda
  verificado. Es la "fase 2" de §12, adelantada. Vale también para repartidores
  y comercios; solo un admin no puede entrar con Google.
- **Enlace automático** (sin contraseña) solo para una cuenta en modo cliente,
  que no sea repartidora (`is_driver`) ni de comercio (`merchant_users` /
  `group_users`), con el correo verificado y sin otro `google_sub`. Con el
  ciclo 89, el rol es el modo y no basta para decidirlo.
- **Un comercio vinculado a una cuenta solo-Google** (alta del admin con
  `linkExistingUser`) recibe en SU correo el enlace para crear la contraseña del
  panel web. Al admin no se le devuelve: con él podría ponerle contraseña a la
  cuenta de otra persona.
- **Borrar la cuenta limpia `google_sub`**: después, Google empieza una cuenta
  nueva (antes de esto chocaba con el índice único de la lápida).
- **Límite propio** (`googleLimiter`, 30/15 min por IP): un idToken no se
  adivina. `/auth/google/link` sí usa `authLimiter`, porque lleva contraseña.
- **Botón oficial del SDK** (`GoogleSignInButton` de la librería) en vez de un
  `GoogleButton` dibujado a mano, y **Web Client ID explícito** en vez de
  `autoDetect`: el `google-services.json` actual no trae `oauth_client`.
- **El teléfono se edita en el perfil de cliente** (antes solo se mostraba): la
  cuenta de Google nace sin él.
- Librerías: `react-native-nitro-google-signin` **2.3.0** y
  `react-native-nitro-modules` **0.37.1** (fijadas), `google-auth-library`
  **11.3.1** en el backend.

## 1. Qué se quiere

Un botón **“Continuar con Google”** en `LoginScreen` y en `RegisterScreen`.
El usuario ve el selector de cuentas del teléfono, elige una, y entra a la app
como cualquier otro cliente. Si es la primera vez, la cuenta se crea sola.

**Dentro del alcance**

- Login y alta de **CLIENT** con Google.
- Vinculación automática con una cuenta de correo existente **solo si esa
  cuenta ya demostró que controla el buzón** (`email_verified_at`).
- Reutilizar sin cambios: JWT + refresh, `token_version`, compuerta de
  términos, E2EE, registro del token push, borrado de cuenta.

**Fuera del alcance**

- Repartidores, comercios y administradores. Sus cuentas las crea el panel y
  Google no debe abrir esa puerta.
- iOS y “Sign in with Apple”. Cuando haya build de iOS, App Store exige Apple
  si hay Google; se planifica aparte.
- Web / One Tap en navegador.
- Vincular Google desde el perfil de una cuenta que ya usa contraseña
  (fase 2, ver §12).

## 2. Estado actual que condiciona el diseño

| Pieza | Dónde | Cómo afecta |
|---|---|---|
| Registro público con código de 6 dígitos | `routes/auth.ts`, `73_verificacion_de_correo.sql` | Un correo registrado sin verificar **no puede** enlazarse solo: es justo el ataque que el ciclo 76 cerró |
| `password_hash NOT NULL` | `00_oltp_base.sql` | Una cuenta solo-Google no tiene contraseña |
| Login busca por `lower(email)` | `routes/auth.ts` | Google devuelve el correo normalizado; hay que evitar duplicados por mayúsculas |
| `CompuertaTerminos` | `components/CompuertaTerminos.tsx` | Ya obliga a aceptar términos a cualquier sesión con `termsVersion` distinto. Se reutiliza |
| `abrirSesion()` | `store/authStore.ts` | Ya publica la clave E2EE, registra push, limpia datos de otro usuario y refresca el socket. El login con Google debe pasar por ahí, no duplicarlo |
| `DUMMY_HASH` | `routes/auth.ts` | El login siempre compara bcrypt, exista o no la cuenta. Con `password_hash` nullable hay que conservar esa propiedad |
| Tokens de acceso 7 días + refresh rotativo | ciclo 42 / 80 | Google no cambia nada: se sigue emitiendo lo mismo |
| Cuenta borrada = lápida | ciclo 66 | `deleted_at IS NOT NULL` se rechaza sin revelar nada |

## 3. Librería

**Elegida: `react-native-nitro-google-signin` 2.3.0.**

- Es la ruta gratuita a **Credential Manager**, que es lo que Google empuja
  hoy. `@react-native-google-signin/google-signin` 16.1.5 sigue mantenida, pero
  su API gratuita usa el SDK clásico deprecado.
- Ya la recomienda el plan 65. React Native 0.85 cumple el mínimo (≥ 0.76).
- Pide `react-native-nitro-modules >= 0.36.0`.

**Costo:** módulo nativo. No corre en Expo Go y **obliga a rebuild del
dev-client** y a una build nueva de EAS. Este proyecto ya vive así por MapLibre,
bottom-sheet y `expo-image-manipulator`.

**Plan B:** si la librería falla, `@react-native-google-signin/google-signin`
tiene la misma forma (`configure` → `signIn` → `idToken`). El backend no cambia.

**Backend:** `google-auth-library` 11.3.1. Verifica firma, emisor y audiencia;
no se escribe criptografía a mano.

## 4. Flujo

```
App                         Google                    Backend
 │  botón "Continuar"          │                         │
 ├────────────────────────────>│                         │
 │  selector de cuentas        │                         │
 │<────────────────────────────┤ idToken                 │
 │                                                      │
 ├──────── POST /auth/google { idToken, termsVersion? } ─>
 │                                                      │
 │                                       verifyIdToken(aud = los 3 client IDs)
 │                                       exige email_verified === true
 │                                       busca por google_sub
 │                                         ├─ existe  → sesión
 │                                         ├─ correo existe y verificado → enlaza
 │                                         ├─ correo existe sin verificar → 409
 │                                         └─ no existe → crea CLIENT
 │<──────── { user, token, refreshToken } ──────────────┤
 │                                                      │
 └─ abrirSesion(): E2EE, push, socket, compuerta de términos
```

No hay `state` ni `nonce`: no es un redirect OAuth, es un `idToken` nativo.
Si algún día se agrega el flujo web, ahí sí hacen falta PKCE y `nonce`.

## 5. Base de datos — `82_login_google.sql`

```sql
-- Ciclo 85. Identidad de Google y cuentas sin contraseña.
--
-- `google_sub` es el `sub` del idToken: la identidad estable. El correo puede
-- cambiar; el sub no. Nunca se enlaza por correo sin comprobar el buzón.

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255);

COMMENT ON COLUMN users.google_sub IS
  'Ciclo 85. `sub` del idToken de Google. NULL = la cuenta no usa Google.';

CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unico
    ON users (google_sub) WHERE google_sub IS NOT NULL;

-- Una cuenta solo-Google no tiene contraseña. Nullable es más honesto que
-- guardar un hash imposible: `/auth/login` tiene que rechazarla igual, y el
-- reseteo de contraseña puede devolverle una.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Ninguna cuenta puede quedar sin ninguna credencial.
ALTER TABLE users
  ADD CONSTRAINT users_con_credencial
  CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL) NOT VALID;

ALTER TABLE users VALIDATE CONSTRAINT users_con_credencial;

-- El login ya busca por lower(email). Esta garantía evita que Google cree
-- `ana@x.com` cuando existe `Ana@x.com`.
-- ANTES de aplicarlo, comprobar que no haya duplicados:
--   SELECT lower(email), count(*) FROM users
--    GROUP BY 1 HAVING count(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unico
    ON users (lower(email)) WHERE deleted_at IS NULL;
```

Notas:

- El índice es **parcial** (`deleted_at IS NULL`): las lápidas del ciclo 66
  reescriben el correo, pero el parcial deja explícita la regla.
- `ADD CONSTRAINT ... NOT VALID` + `VALIDATE` evita bloquear la tabla mientras
  valida. En esta base son dos filas, pero el script se escribe para producción.
- `DbUser.password_hash` pasa a `string | null` en
  `backend/src/types/db.ts`.
- En `/auth/login`, el `bcrypt.compare` sigue corriendo contra `DUMMY_HASH`
  cuando el hash es `NULL`; y `bcrypt.getRounds(...)` solo se llama si el hash
  existe.

## 6. Backend

### 6.1 Contrato

`POST /auth/google` — `authLimiter` (el mismo de login).

```jsonc
// request
{
  "idToken": "eyJhbGciOi...",
  "termsVersion": "2026-09-25"   // opcional; la app la manda si el usuario ya la vio
}

// 200 — idéntico al login, más una pista para la app
{
  "user": { "...": "..." },
  "token": "...",
  "refreshToken": "...",
  "isNewUser": true
}
```

| Caso | Respuesta |
|---|---|
| Token inválido, vencido, firma mala o `aud` ajeno | `401 invalid_google_token` |
| `email_verified !== true` | `401 invalid_google_token` (no se dice por qué) |
| Cuenta suspendida | `403` con el mismo `code`/mensaje que el login |
| Correo existe y **nunca** verificó el buzón | `409 usa_password` — “Entra con tu contraseña y vincula Google desde tu perfil” |
| Correo de DRIVER / MERCHANT / PLATFORM_ADMIN | `409 usa_password` |
| Cuenta borrada | `401 invalid_google_token` |
| Google sin `email` o sin `sub` | `401 invalid_google_token` |

El `409` no filtra nada explotable: para llegar ahí hay que tener un idToken
válido de Google con ese correo, o sea, controlar el buzón.

### 6.2 Verificación

En `services/googleTokens.ts`:

```ts
const cliente = new OAuth2Client()

export async function verificarIdToken(idToken: string) {
  const ticket = await cliente.verifyIdToken({
    idToken,
    // Web + Android + iOS: cada plataforma emite para su client ID.
    audience: process.env.GOOGLE_CLIENT_IDS!.split(',').map((s) => s.trim()),
  })
  const p = ticket.getPayload()
  if (!p?.sub || !p.email || p.email_verified !== true) {
    throw new InvalidGoogleTokenError()
  }
  return { sub: p.sub, email: p.email.toLowerCase(), firstName: p.given_name ?? '',
           lastName: p.family_name ?? '' }
}
```

Reglas:

- **`sub` es la identidad**, no el correo.
- `email_verified` se exige explícitamente aunque Google ya lo garantice para
  Gmail: una cuenta de Workspace puede tener correos no verificados.
- El issuer lo valida la librería; no se reimplementa.
- La función se inyecta/mockea en las pruebas para no llamar a Google.

### 6.3 Enlazar o crear

Orden exacto:

1. Buscar `users.google_sub = sub AND deleted_at IS NULL`.
   → existe: comprobar suspensión y abrir sesión.
2. Si no, buscar `lower(email) = email AND deleted_at IS NULL`.
   - **No existe** → `INSERT`:
     ```
     role = 'CLIENT'
     account_status = estadoInicial('CLIENT')   // ACTIVE
     google_sub = sub
     password_hash = NULL
     email_verified_at = now()
     email_verification_required = false
     first_name / last_name = los de Google (si vienen vacíos, se piden luego)
     phone = NULL
     terms_accepted_at / terms_version = los del request, si vinieron
     ```
   - **Existe, `email_verified_at IS NOT NULL` y rol `CLIENT`** → `UPDATE
     google_sub = sub`. Queda con contraseña y Google; cualquiera de las dos
     entra.
   - **Existe y no verificó** o **rol distinto de CLIENT** → `409 usa_password`.
     No se enlaza. El ciclo 76 existe precisamente para que un atacante que
     registró `victima@gmail.com` con su contraseña no termine dueño de la
     cuenta cuando la víctima entra con Google.
3. Si dos filas comparten `lower(email)` (solo posible antes del índice
   nuevo), responder `409` y registrar el caso. No elegir una al azar.

Después del INSERT/UPDATE se relee la fila y se usa **`payloadDeSesion()`**, la
misma función del login. Ni una copia del payload.

### 6.4 Casos que ya resuelve la sesión

- `refresh_tokens`: `payloadDeSesion` ya emite; la app guarda en SecureStore.
- `public_key` E2EE: `abrirSesion()` en la app llama `publishPublicKey()`.
- Push: `abrirSesion()` llama `notificationService.registerCurrentToken()`.
- Términos: si la cuenta nació sin `termsVersion`, `CompuertaTerminos` la
  bloquea al primer render y `/auth/accept-terms` deja la constancia.
- Suspensión: se comprueba igual que en el login (fecha de fin incluida).

### 6.5 Contraseña y reseteo

- Una cuenta solo-Google no puede entrar por `/auth/login`: hash `NULL` →
  `bcrypt.compare` contra `DUMMY_HASH` → `401`. El tiempo de respuesta no
  cambia.
- `/auth/forgot-password` sigue funcionando. Si esa persona resetea, se le
  asigna contraseña y desde entonces puede entrar por los dos caminos. Es
  deseable: le da una salida si pierde la cuenta de Google.
- `/auth/reset-password` no debe romper si `password_hash` es `NULL`: solo
  escribe el nuevo.

### 6.6 Pruebas (`backend/test/googleAuth.test.ts`)

Con la base local y el verificador mockeado, igual que Mercado Pago:

| Caso | Esperado |
|---|---|
| Token válido, correo nuevo | crea CLIENT, `email_verified_at` no nulo, `password_hash` nulo, 200 |
| Mismo `sub` otra vez | no duplica, 200 |
| Correo existente verificado | enlaza `google_sub`, conserva contraseña |
| Correo existente sin verificar | 409 `usa_password`, no enlaza |
| Correo de DRIVER/MERCHANT/ADMIN | 409 `usa_password` |
| `email_verified: false` | 401 |
| `aud` que no está en `GOOGLE_CLIENT_IDS` | 401 |
| Cuenta suspendida | 403 con el mismo mensaje que el login |
| Cuenta borrada | 401 |
| Términos enviados | quedan `terms_version` y `terms_accepted_at` |
| Términos ausentes | se crea igual; la compuerta los pide después |

## 7. App

### 7.1 Dependencias y configuración

```bash
cd mobile
npx expo install react-native-nitro-google-signin react-native-nitro-modules
```

`app.json`:

```jsonc
"plugins": [
  // ...
  "react-native-nitro-google-signin"
],
"android": {
  "googleServicesFile": "./google-services.json"
}
```

- Android: `googleServicesFile` ya está declarado en `app.json`; lo que hay que
  regenerar es el archivo. `webClientId: 'autoDetect'` funciona si
  `google-services.json` está actualizado y el plugin de Google Services genera
  `default_web_client_id`. Si no, pasar el Web Client ID explícito.
- iOS (cuando exista): `GoogleService-Info.plist` en la raíz de `mobile/` o
  `iosUrlScheme` con el `REVERSED_CLIENT_ID` del client iOS, más
  `expo.ios.googleServicesFile`.
- El `google-services.json` actual **no sirve**: está emitido para el package
  anterior. Se regenera (§8.4) antes de cualquier build.

### 7.2 Variables

| Dónde | Variable | Valor |
|---|---|---|
| App | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Web Client ID |
| App | `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | iOS Client ID (cuando haya iOS) |
| Backend | `GOOGLE_CLIENT_IDS` | Los tres IDs separados por coma |

Sin `GOOGLE_CLIENT_IDS` el endpoint responde `503 google_no_configurado`; no
arranca con un valor inventado.

### 7.3 Código

| Archivo | Cambio |
|---|---|
| `services/googleSignIn.ts` | `configure()` una vez, `presentExplicitSignIn()` (siempre muestra el selector), normaliza errores a `GoogleSignInError` |
| `services/authService.ts` | `loginWithGoogle(idToken, termsVersion?)` |
| `store/authStore.ts` | `loginWithGoogle(...)` → `abrirSesion(await authService.loginWithGoogle(...))` |
| `screens/auth/LoginScreen.tsx` | Separador “o” + botón Google |
| `screens/auth/RegisterScreen.tsx` | Botón Google; exige la casilla de términos antes y manda `TERMS_VERSION` |
| `screens/auth/authUi.tsx` | `GoogleButton` con la marca correcta (blanco, logo G, texto permitido) |
| `assets/google-g.png` | Logo oficial; no dibujarlo a mano |

Detalles de UX:

- Cancelar el selector **no es un error**: no se muestra nada.
- `PLAY_SERVICES_NOT_AVAILABLE` → aviso ámbar con “Actualiza Google Play
  Services”.
- Errores de red → `notify.*`, nunca `Alert.alert` (ciclo 29).
- `isSubmitting` independiente del login por contraseña; los dos botones no se
  pisan.
- `presentExplicitSignIn()` y no el One Tap automático: el pedido es que el
  usuario **seleccione** la cuenta. El One Tap silencioso puede entrar con la
  última cuenta sin preguntar.

### 7.4 Teléfono

Google no lo entrega. `users.phone` es nullable y `POST /orders` recibe
`sender_phone` por pedido, así que no bloquea. Aun así, al primer ingreso de un
CLIENT sin teléfono se muestra una tarjeta discreta en el perfil: “Agrega tu
teléfono para que el repartidor te ubique”. No es una compuerta.

### 7.5 Términos

- Registro: la casilla sigue siendo obligatoria; el botón Google está
  deshabilitado hasta marcarla y manda `termsVersion`.
- Login: no se pide casilla. Si la cuenta es nueva, el servidor la crea sin
  términos y `CompuertaTerminos` los exige en el primer render. Es el mismo
  mecanismo que ya usan las cuentas creadas por el admin: no se inventa otro.

## 8. Google Cloud Console, paso a paso

Esto es lo que hay que hacer **antes** de escribir los client IDs en las
variables.

### 8.1 Proyecto y consentimiento

1. `console.cloud.google.com` → crear proyecto **Mandaditos** (o reutilizar el
   de Firebase).
2. **APIs y servicios → Pantalla de consentimiento de OAuth**.
   - Tipo de usuario: **Externo**.
   - Nombre de la app: `Mandaditos`; correo de asistencia y de contacto del
     desarrollador.
   - Público: **Externo**.
3. Alcances: solo `openid`, `email`, `profile`. Con esos tres **no** hace falta
   verificación de OAuth (no son sensibles).
4. Mientras esté en **Prueba**, solo entran las cuentas listadas en “Usuarios
   de prueba”. **Publicar a Producción antes de la release**: si no, el login
   falla para todos los que no estén en esa lista.

### 8.2 Los tres client IDs

**Credenciales → Crear credenciales → ID de cliente de OAuth.**

| Tipo | Datos | Para qué |
|---|---|---|
| **Aplicación web** | Nombre `Mandaditos backend`. Sin redirect URI para el flujo nativo | `webClientId` del SDK y audiencia del idToken |
| **Android** | Package `pe.mandaditos.app` + SHA-1 | Credential Manager en Android |
| **iOS** | Bundle `pe.mandaditos.app` | Solo cuando exista build de iOS |

El client **Web** no lleva secreto en la app: el secreto de un client web no se
usa en móvil y no debe viajar al teléfono.

### 8.3 Las tres SHA-1 (Android)

Es donde falla todo el mundo. Hay que registrar **tres**:

1. **Debug local:**
   ```bash
   keytool -list -v \
     -keystore ~/.android/debug.keystore \
     -alias androiddebugkey -storepass android -keypass android
   ```
   Copiar `SHA1:`.
2. **Upload key de EAS:**
   ```bash
   cd mobile && npx eas-cli credentials -p android
   ```
   Elegir el keystore y copiar su SHA-1. También está en
   `eas credentials` → Android → Keystore.
3. **Play App Signing:** Play Console → la app → **Probar y publicar →
   Configuración → Integridad de la app → Certificado de la clave de firma de
   la app**. Esta es la que firma el APK que descarga el usuario: sin ella el
   login funciona en pruebas y falla en la tienda.

Después de agregar una SHA-1, Google puede tardar minutos u horas en
propagarla. Si falla con `DEVELOPER_ERROR` / `10`, casi siempre es una huella
que falta o un package mal escrito.

### 8.4 `google-services.json`

El actual está emitido para el package viejo y, según el `AGENTS.md`, ya rompe
el build de Android. Hay que regenerarlo:

1. Firebase Console → proyecto de Mandaditos → **Agregar app → Android**.
2. Package `pe.mandaditos.app`.
3. Agregar las tres SHA-1.
4. Descargar `google-services.json` y reemplazar `mobile/google-services.json`.

Sin esto, `webClientId: 'autoDetect'` no encuentra
`default_web_client_id` y el plugin de Google Services no compila.

### 8.5 Variables

- **Local:** `mobile/.env` con `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`; backend
  `.env` con `GOOGLE_CLIENT_IDS`.
- **Railway:** `GOOGLE_CLIENT_IDS` en el servicio `backend`.
- **EAS:** las `EXPO_PUBLIC_*` tienen que estar en el perfil de build
  (`eas.json` o variables del proyecto en expo.dev). Una build sin ellas
  compila y falla al tocar el botón.

## 9. Play Console y legal

| Requisito | Estado |
|---|---|
| Borrado de cuenta en la app y URL pública | ✅ ciclos 66-67 |
| Política de privacidad viva | ✅ `/privacidad`. Hay que **agregar a Google como origen de datos** (correo, nombre, foto) |
| Botón con la marca de Google | Pendiente: logo oficial, fondo blanco, texto “Continuar con Google”; un botón inventado es motivo de rechazo |
| Seguridad de los Datos | Declarar el inicio de sesión con Google y que se recibe correo/nombre/foto |
| Cuenta de prueba para el revisor | Ya hay correo y contraseña; no depender solo de Google |
| “Sign in with Apple” | Solo si se publica iOS. No afecta a Android |

También hay que revisar `backend/src/views/privacidad.ts`: ya menciona el
consentimiento de Google, pero hay que decir explícitamente qué datos se
reciben y que la identidad se verifica del lado del servidor.

## 10. Orden de despliegue

1. **Local:** aplicar `82_login_google.sql` a `mandaditos-pg-local` y correr
   `backend/scripts/replay_schema.sh`. El replay tiene que dar 0 fallos.
2. **Backend:** agregar `GOOGLE_CLIENT_IDS` y desplegar. El endpoint responde
   `503 google_no_configurado` hasta que la variable exista; eso es a propósito.
3. **Producción:** aplicar la migración con el procedimiento de
   `infra/postgres/README.md` (proxy TCP temporal, `psql -f`, borrar el proxy),
   **después de un dump**. La base hoy tiene solo `admin@mandaditos.pe`; el
   índice `lower(email)` no encontrará duplicados.
4. **App:** regenerar `google-services.json`, rebuild del dev-client,
   `eas build` con las variables, probar en pista interna.
5. **Producción:** subir a Play, verificar el login con la build firmada por
   Play App Signing (no con el APK de desarrollo).

La migración va **antes** del backend nuevo: el `INSERT` de Google usa
`google_sub` y `password_hash NULL`.

## 11. Matriz de pruebas manuales

| Escenario | Resultado |
|---|---|
| Cuenta Google nueva | crea CLIENT, entra, pide términos, publica E2EE, registra push |
| Cerrar sesión y volver con la misma cuenta | mismo `id` de usuario, sin duplicar |
| Cuenta de correo ya verificada (registro normal) | enlaza; después entran las dos formas |
| Cuenta de correo sin verificar | 409, mensaje “entra con tu contraseña” |
| Cuenta de repartidor / comercio / admin | 409, no enlaza |
| Cancelar el selector | no pasa nada |
| Sin Google Play Services | aviso, no crash |
| Cuenta suspendida | mensaje de suspensión igual al login |
| Cuenta borrada | 401 genérico |
| Sin red | aviso de conexión, sin cola offline |
| Token vencido o `aud` de otra app | 401 |
| Login por contraseña de una cuenta solo-Google | 401, tiempo igual al de una cuenta inexistente |
| Reset de contraseña de una cuenta solo-Google | permite crear contraseña y entrar por las dos |
| `termsVersion` ausente | compuerta de términos en el primer render |

## 12. Riesgos y decisiones abiertas

- **Librería joven.** `react-native-nitro-google-signin` nació en 2026. Si se
  rompe, el plan B es `@react-native-google-signin` y el backend no cambia.
- **Vinculación conservadora.** Las cuentas anteriores al ciclo 76 nunca
  verificaron su correo y no se enlazan solas. Para que usen Google hace falta
  una fase 2: `POST /auth/google/link` autenticado, o entrar con contraseña y
  vincular desde el perfil. No se implementa ahora.
- **Correo cambiado en Google.** El `sub` sigue igual; no se actualiza el
  correo local automáticamente. Si el correo viejo ya no existe en Google, la
  cuenta sigue entrando por `sub`. Correcto: el correo no es la identidad.
- **Foto de Google.** No se importa. La app ya tiene foto de perfil propia
  (ciclo 64) y bajar la de Google exigiría pedirla y alojarla. Fuera de
  alcance.
- **Dos cuentas, dos correos.** No hay fusión de cuentas. Si alguien tiene una
  cuenta con contraseña y otra con Google con correos distintos, son dos
  usuarios.
- **Revocación.** Google no se consulta en cada petición. La sesión se revoca
  con `token_version` como siempre; quitar el acceso a Google no cierra las
  sesiones ya emitidas (igual que cambiar la contraseña no las cierra hasta
  que el ciclo 31 sube `token_version`).
- **Menores.** Si Google devuelve una cuenta de menor, no hay verificación de
  edad. Misma situación que el registro actual.

## 13. Checklist

- [ ] Crear proyecto y pantalla de consentimiento en Google Cloud.
- [ ] Crear los client IDs Web, Android e iOS.
- [ ] Registrar las tres SHA-1 (debug, EAS, Play App Signing).
- [ ] Regenerar `mobile/google-services.json` para `pe.mandaditos.app`.
- [ ] Publicar la pantalla de consentimiento a Producción antes de la release.
- [ ] Escribir `82_login_google.sql` y probar el replay local.
- [ ] Aplicar la migración a producción con backup previo.
- [ ] Implementar `services/googleTokens.ts` y `POST /auth/google`.
- [ ] Pasar `DbUser.password_hash` a nullable y blindar `/auth/login`.
- [ ] Implementar `services/googleSignIn.ts`, `authService`, `authStore`.
- [ ] Agregar el botón en Login y Registro con la marca correcta.
- [ ] Pruebas `backend/test/googleAuth.test.ts`.
- [ ] Rebuild del dev-client y build de EAS con las variables.
- [ ] Probar en pista interna con la clave de Play App Signing.
- [ ] Actualizar privacidad y Seguridad de los Datos en Play Console.

## 14. Archivos que se tocan

| Archivo | Qué |
|---|---|
| `backend/src/schema/82_login_google.sql` | nuevo |
| `backend/src/services/googleTokens.ts` | nuevo |
| `backend/src/routes/auth.ts` | `POST /auth/google`, guardas de `password_hash` nulo |
| `backend/src/types/db.ts` | `password_hash: string \| null`, `google_sub` |
| `backend/.env.example` | `GOOGLE_CLIENT_IDS` |
| `backend/test/googleAuth.test.ts` | nuevo |
| `mobile/package.json` | dos dependencias nativas |
| `mobile/app.json` | plugin y `googleServicesFile` |
| `mobile/src/services/googleSignIn.ts` | nuevo |
| `mobile/src/services/authService.ts` | `loginWithGoogle` |
| `mobile/src/store/authStore.ts` | `loginWithGoogle` reutilizando `abrirSesion` |
| `mobile/src/screens/auth/LoginScreen.tsx` | botón |
| `mobile/src/screens/auth/RegisterScreen.tsx` | botón + términos |
| `mobile/src/screens/auth/authUi.tsx` | `GoogleButton` |
| `mobile/assets/google-g.png` | logo oficial |
| `backend/src/views/privacidad.ts` | Google como origen de datos |
| `plan/_index.md` | enlace a este plan |
