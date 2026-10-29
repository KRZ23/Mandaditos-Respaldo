# Ciclo 85 — Inicio de sesión con Google

> Plan de implementación. La investigación previa —librerías, las tres SHA-1,
> consentimiento, lo que exige Play Console— está en
> [`65-login-google.md`](65-login-google.md). Esto la convierte en trabajo
> concreto y actualizado al estado del repositorio después del ciclo 84.
>
> **Nada de esto está implementado.** Este documento no aplica migraciones ni
> variables por sí solo.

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
| Registro público con código de 6 dígitos | `routes/auth.ts`, `73_verificacion_de_correo.sql` | Un correo registrado sin verificar **no se enlaza a la contraseña del intruso**: Google, al probar el buzón, **toma** la cuenta y borra esa credencial (§6.3) |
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
tiene la misma forma (`configure` → `signIn` → `idToken`). El backend no cambia. El soporte de `nonce`
se comprueba en el spike del §4 en ambas librerías.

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
 ├──── GET /auth/google/nonce ─────────────────────────────>
 │<──── { nonce } (firmado, 5 min) ─────────────────────────┤
 │  (el nonce viaja al pedir el idToken a Google)        │
 ├──── POST /auth/google { idToken, termsVersion? } ─────>
 │                                                      │
 │                                       verifyIdToken(aud = Web Client ID)
 │                                       exige email_verified === true
 │                                       exige nonce firmado y vigente
 │                                       busca por google_sub
 │                                         ├─ existe  → sesión
 │                                         ├─ correo CLIENT verificado → enlaza
 │                                         ├─ correo CLIENT sin verificar → toma la cuenta
 │                                         ├─ correo de otro rol → 409
 │                                         └─ no existe → sin términos: 428;
 │                                                        con términos: crea CLIENT
 │<──────── { user, token, refreshToken, isNewUser } ────┤
 │                                                      │
 └─ abrirSesion(): E2EE, push, socket
```

**Nonce.** Sin él, un `idToken` robado sirve hasta que vence (~1 h). Con un
nonce firmado por el servidor y de 5 minutos, esa ventana baja a 5 minutos. No
hace falta tabla: el nonce es `aleatorio.exp.HMAC` con una clave derivada de
`JWT_SECRET`. No es de un solo uso (eso pediría almacenarlo); es una reducción
de ventana, no una eliminación.

> **Verificar antes de implementar (spike de 30 min):** que
> `react-native-nitro-google-signin` 2.3.0 permita pasar `nonce` a
> `presentExplicitSignIn()`. Si no lo permite, se pasa al plan B
> (`@react-native-google-signin/google-signin`, que sí lo acepta en Credential
> Manager) o se acepta el riesgo y se deja escrito. No se implementa a ciegas.

Si algún día se agrega el flujo web por redirect, ahí además hacen falta PKCE y
`state`.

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

-- Ninguna cuenta puede quedar sin ninguna credencial. Idempotente: el script
-- se puede reaplicar (replay_schema.sh, un segundo psql -f) sin fallar.
-- La lápida del ciclo 66 deja `password_hash = '!'`, así que cumple el CHECK.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_con_credencial') THEN
    ALTER TABLE users
      ADD CONSTRAINT users_con_credencial
      CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL) NOT VALID;
  END IF;
END $$;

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

- El índice de correo es **parcial** (`deleted_at IS NULL`): las lápidas del
  ciclo 66 reescriben el correo, pero el parcial deja explícita la regla.
- El de `google_sub` **no** es parcial por `deleted_at`: en su lugar el borrado
  de cuenta **anula `google_sub`** (ver abajo). Así una lápida nunca retiene un
  `sub` y quien borró su cuenta puede volver a registrarse con Google.
- `ADD CONSTRAINT ... NOT VALID` + `VALIDATE` evita bloquear la tabla mientras
  valida. En producción (2026-10-27) se borraron los datos de las cuentas; el
  esquema sigue y quedan `admin@mandaditos.pe` más una cuenta CLIENT real de la
  beta, ya verificada. El script se escribe para que sirva igual con datos.
- `DbUser.password_hash` pasa a `string | null` en `backend/src/types/db.ts`,
  y se agrega `google_sub: string | null`.
- `/auth/login` **ya** compara contra `DUMMY_HASH` cuando el hash es `NULL`
  (`password_hash ?? DUMMY_HASH`, `auth.ts:214`) y `bcrypt.getRounds` solo corre
  tras una comparación exitosa (`auth.ts:289`). No hay nada que blindar: solo el
  tipo. Una prueba lo fija (ver §6.6).

**Cambio en `services/accountDeletion.ts`** (mismo ciclo, mismo PR): el
`UPDATE` de la lápida agrega `google_sub = NULL`. Sin eso, el `INSERT` de un
usuario que borró su cuenta y vuelve con Google choca con el índice único y
responde 500. `password_hash = '!'` ya satisface `users_con_credencial`.

## 6. Backend

### 6.1 Contrato

`GET /auth/google/nonce` — sin auth, `authLimiter`. Devuelve `{ nonce }`
(`aleatorio.exp.HMAC`, 5 minutos), con clave derivada de `JWT_SECRET`, que ya
es obligatorio para arrancar. No hay variable nueva.

`POST /auth/google` — `authLimiter` (el mismo de login).

```jsonc
// request
{
  "idToken": "eyJhbGciOi...",
  "termsVersion": "2026-09-25"   // obligatoria SOLO si la cuenta no existe todavía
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
| Token inválido, vencido, firma mala, `aud` ajeno o nonce ausente/vencido/alterado | `401 invalid_google_token` |
| `email_verified !== true`, o Google sin `email` o sin `sub` | `401 invalid_google_token` (no se dice por qué) |
| Cuenta suspendida | `403` con el mismo `code`/mensaje que el login (fecha de fin incluida) |
| La cuenta no existe y no vino `termsVersion` | `428 terms_required`. **No se crea nada.** La app muestra los términos y reintenta con el mismo `idToken` |
| Correo de DRIVER / MERCHANT / PLATFORM_ADMIN | `409 cuenta_no_compatible` — "Esta cuenta no puede entrar con Google. Usa tu contraseña." |
| Sin `GOOGLE_CLIENT_IDS` | `503 google_no_configurado` |

No hay respuesta para "cuenta borrada": la lápida no conserva `sub` ni correo
real, así que quien la tuvo se trata como una persona nueva (200 `isNewUser`).

El `409` no filtra nada explotable: para llegar ahí hay que tener un idToken
válido de Google con ese correo, o sea, controlar el buzón.

### 6.2 Verificación

En `services/googleTokens.ts`:

```ts
const cliente = new OAuth2Client()

export async function verificarIdToken(idToken: string) {
  const ticket = await cliente.verifyIdToken({
    idToken,
    // Solo el Web Client ID: es el `serverClientId` con que la app pide el
    // token, y por tanto el `aud` que emiten Android e iOS (con serverClientId).
    audience: process.env.GOOGLE_CLIENT_IDS!.split(',').map((s) => s.trim()),
  })
  const p = ticket.getPayload()
  if (!p?.sub || !p.email || p.email_verified !== true) {
    throw new InvalidGoogleTokenError()
  }
  if (!nonceValido(p.nonce)) throw new InvalidGoogleTokenError()
  return {
    sub: p.sub,
    email: p.email.toLowerCase(),
    ...nombreDe(p),
  }
}
```

Reglas:

- **`sub` es la identidad**, no el correo.
- `email_verified` se exige explícitamente aunque Google ya lo garantice para
  Gmail: una cuenta de Workspace puede tener correos no verificados.
- El issuer lo valida la librería; no se reimplementa.
- `GOOGLE_CLIENT_IDS` lleva **solo el Web Client ID** (y el de iOS el día que
  exista una build de iOS sin `serverClientId`). El ID de Android **no** va: su
  único uso es registrar las SHA-1 en la consola; el `aud` de un token de
  Android es el Web. Meter ids de más amplía la audiencia sin necesidad.
- `nombreDe(p)`: `firstName = given_name || primera palabra de name || parte local
  del correo`; `lastName = family_name || ''`. Ambos se recortan a 100
  caracteres (el límite de la columna). Así nunca queda vacío ni revienta el
  `INSERT`; no hay "se piden luego".
- La función se inyecta/mockea en las pruebas para no llamar a Google.

### 6.3 Enlazar, tomar o crear

Todo ocurre en una transacción (`withTransaction`) con
`pg_advisory_xact_lock(hashtext('google:' || email))`. Dos llamadas simultáneas
con el mismo correo (doble toque, reintento de red) se serializan y la segunda
ve la fila de la primera, en vez de chocar con el índice único y dar 500. Si
aun así llega un `23505`, se relee una vez y se sigue; no se responde 500.

Orden exacto:

1. Buscar `users.google_sub = sub AND deleted_at IS NULL`.
   → existe: comprobar suspensión y abrir sesión.
2. Si no, buscar `lower(email) = email AND deleted_at IS NULL`.
   - **No existe** → si falta `termsVersion`, `428 terms_required`. Si no,
     `INSERT`:
     ```
     role = 'CLIENT'
     account_status = estadoInicial('CLIENT')   // ACTIVE
     google_sub = sub
     password_hash = NULL
     email_verified_at = now()
     email_verification_required = false
     first_name / last_name = nombreDe(payload)
     phone = NULL
     terms_accepted_at = now(), terms_version = termsVersion
     ```
   - **Existe, rol `CLIENT`, `email_verified_at IS NOT NULL`** → `UPDATE
     google_sub = sub`. Queda con contraseña y Google; cualquiera de las dos
     entra.
   - **Existe, rol `CLIENT`, `email_verification_required AND email_verified_at
     IS NULL`** (alguien registró ese correo y nunca lo verificó) → **Google
     acaba de demostrar que el buzón es de esta persona, así que se toma la
     cuenta**, en la misma transacción:
     ```
     google_sub = sub
     password_hash = NULL                -- la contraseña del intruso muere
     email_verified_at = now()
     token_version = token_version + 1
     DELETE FROM refresh_tokens, email_verifications, password_resets
      WHERE user_id = <id>
     first_name / last_name = nombreDe(payload)   -- los que puso el intruso
     ```
     Bloquearla con un 409, como decía la versión anterior de este plan, deja
     a la víctima sin salida: no tiene contraseña que usar y la fila vive 7 días
     hasta que la limpie el barrido. Anular la credencial del intruso es lo que
     realmente cierra el ataque del ciclo 76.
   - **Existe con rol distinto de `CLIENT`**, o un `CLIENT` que no cae en los
     dos casos de arriba → `409 cuenta_no_compatible`. No se enlaza.
3. Con el índice `users_email_lower_unico` no puede haber dos filas con el mismo
   correo, así que el caso "dos filas" desaparece. Si el índice no existiera
   todavía, la migración falla antes y no se llega aquí.

Después del INSERT/UPDATE se relee la fila y se usa **`payloadDeSesion()`**, la
misma función del login. Ni una copia del payload.

### 6.4 Casos que ya resuelve la sesión

- `refresh_tokens`: `payloadDeSesion` ya emite; la app guarda en SecureStore.
- `public_key` E2EE: `abrirSesion()` en la app llama `publishPublicKey()`.
- Push: `abrirSesion()` llama `notificationService.registerCurrentToken()`.
- Términos: una cuenta nueva **nunca** nace sin ellos (ver 428 en §6.1). La
  `CompuertaTerminos` sigue cubriendo el caso de una versión nueva de los
  términos para cuentas ya existentes.
- Cierres forzados: ver §7.3, `limpiarSesion()`.
- Suspensión: se comprueba igual que en el login (fecha de fin incluida).

### 6.5 Contraseña y reseteo

- Una cuenta solo-Google no puede entrar por `/auth/login`: hash `NULL` →
  `bcrypt.compare` contra `DUMMY_HASH` → `401`. El tiempo de respuesta no
  cambia (ya es así en `auth.ts:214`; una prueba lo fija).
- `/auth/forgot-password` sigue funcionando. Si esa persona resetea, se le
  asigna contraseña y desde entonces puede entrar por los dos caminos. Es
  deseable: le da una salida si pierde la cuenta de Google.
- `services/resetPassword.ts` solo escribe `password_hash`: no lee el anterior,
  así que `NULL` no lo rompe. Una prueba lo cubre.
- `DELETE /users/me` no pide contraseña, así que una cuenta solo-Google puede
  borrarse (requisito de Play). Se confirma leyendo `accountDeletion.ts` en la
  implementación; si pidiera la contraseña, habría que ajustarlo.

### 6.6 Pruebas (`backend/test/googleAuth.test.ts`)

Con la base local y el verificador mockeado, igual que Mercado Pago:

| Caso | Esperado |
|---|---|
| Token válido, correo nuevo, con `termsVersion` | crea CLIENT, `email_verified_at` no nulo, `password_hash` nulo, términos guardados, 200 `isNewUser` |
| Correo nuevo **sin** `termsVersion` | 428 `terms_required`, **no se crea fila** |
| Mismo `sub` otra vez | no duplica, 200 |
| Dos llamadas simultáneas, mismo `sub` y correo nuevo | una fila, ninguna responde 500 |
| Correo CLIENT verificado | enlaza `google_sub`, conserva contraseña |
| Correo CLIENT sin verificar (registro del intruso) | toma la cuenta: `password_hash` nulo, `token_version` +1, sin `refresh_tokens`; la contraseña del intruso ya no entra |
| Correo de DRIVER/MERCHANT/ADMIN | 409 `cuenta_no_compatible`, no enlaza |
| `email_verified: false` | 401 |
| `aud` que no está en `GOOGLE_CLIENT_IDS` | 401 |
| Nonce ausente, vencido o alterado | 401 |
| Cuenta suspendida (con y sin fecha de fin) | 403 con el mismo mensaje que el login |
| Quien borró su cuenta vuelve con el mismo `sub` | 200 `isNewUser`, cuenta nueva; la lápida tiene `google_sub` nulo |
| `given_name` ausente / de 300 caracteres | nombre de respaldo / recortado a 100, sin error |
| Login por contraseña de cuenta solo-Google | 401 y el mismo tiempo que una cuenta inexistente |
| Reset de contraseña de cuenta solo-Google | escribe el hash y entra por las dos vías |
| Reaplicar `82_login_google.sql` | sin errores |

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
| Backend | `GOOGLE_CLIENT_IDS` | **Solo el Web Client ID** (más el de iOS si algún día se pide el token sin `serverClientId`). El ID de Android no va |

Sin `GOOGLE_CLIENT_IDS` el endpoint responde `503 google_no_configurado`; no
arranca con un valor inventado.

### 7.3 Código

| Archivo | Cambio |
|---|---|
| `services/googleSignIn.ts` | `configure({ webClientId })`, pide el nonce (`GET /auth/google/nonce`), `presentExplicitSignIn({ nonce })`, `signOut()`, normaliza errores a `GoogleSignInError` |
| `services/authService.ts` | `getGoogleNonce()`, `loginWithGoogle(idToken, termsVersion?)` |
| `store/authStore.ts` | `loginWithGoogle(...)` → `abrirSesion(...)`. **`signOut()` de Google va dentro de `limpiarSesion()`**, el único punto por el que pasan logout, 401 sin refresh, suspensión y borrado de cuenta |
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
- `409 cuenta_no_compatible` → aviso ámbar con el mensaje del servidor.
- `428 terms_required` → se abre `TermsModal`; al aceptar se reintenta
  `POST /auth/google` con el **mismo** `idToken` y la `termsVersion`. Si el
  `idToken` venció mientras leía (401), se vuelve a abrir el selector una vez.

#### Un solo flujo: el selector explícito

La app usa **únicamente** `presentExplicitSignIn()`, siempre disparado por un
toque del usuario. No hay One Tap automático al montar el login, ni
`signIn()` de restauración, ni chip “Continuar como…”. Razones:

- El pedido es que el usuario **seleccione** la cuenta.
- Distinguir “cerró sesión” de “venció la sesión” exigiría un flag persistente,
  y el chip necesitaría guardar el correo en el teléfono **después** del logout.
  Eso contradice el motivo de limpiar la sesión: en un teléfono compartido el
  siguiente vería la cuenta del anterior.
- La comodidad de “un toque” ya existe: el selector lista las cuentas del
  teléfono.

`signOut()` de la librería limpia la sesión local de Google y desactiva el
auto sign-in en Android. Se llama en **todo** cierre de sesión, no solo en el
botón: sesión revocada (`token_version`), cuenta suspendida, cuenta eliminada.
Para eso vive dentro de `limpiarSesion()` y no en `logout()`.

### 7.4 Teléfono

Google no lo entrega. `users.phone` es nullable y `POST /orders` recibe
`sender_phone` por pedido, así que no bloquea. Aun así, al primer ingreso de un
CLIENT sin teléfono se muestra una tarjeta discreta en el perfil: “Agrega tu
teléfono para que el repartidor te ubique”. No es una compuerta.

### 7.5 Términos

- Registro: la casilla sigue siendo obligatoria; el botón Google está
  deshabilitado hasta marcarla y manda `termsVersion`.
- Login: no se pide casilla de antemano, porque quien ya tiene cuenta no los
  necesita. Pero **el servidor no crea una cuenta sin términos**: si el correo
  no existe responde `428 terms_required` y la app muestra `TermsModal` antes de
  reintentar (§6.1). Así no puede existir una cuenta con datos personales y sin
  consentimiento por cerrar la app a medias.
- `CompuertaTerminos` se mantiene para cuando cambie la versión de los términos.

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

### 8.2 Los client IDs

**Credenciales → Crear credenciales → ID de cliente de OAuth.**

| Tipo | Datos | Para qué |
|---|---|---|
| **Aplicación web** | Nombre `Mandaditos backend`. Sin redirect URI para el flujo nativo | `webClientId` del SDK y audiencia del idToken |
| **Android** | Package `pe.mandaditos.app` + SHA-1 | Credential Manager en Android. Solo registra las huellas: **su ID no va en el backend** |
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
  `.env` con `GOOGLE_CLIENT_IDS` (el Web Client ID).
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

La migración va **antes** del backend nuevo: el `INSERT` de Google usa
`google_sub` y `password_hash NULL`, y `accountDeletion` escribe `google_sub`.

1. **Local:** aplicar `82_login_google.sql` a `mandaditos-pg-local`, aplicarlo
   una segunda vez (tiene que pasar sin errores) y correr
   `backend/scripts/replay_schema.sh`. El replay tiene que dar 0 fallos.
   Antes, el chequeo de duplicados del script.
2. **Producción, migración:** aplicarla con el procedimiento de
   `infra/postgres/README.md` (proxy TCP temporal, `psql -f`, borrar el proxy),
   **después de un dump**. Se borraron los datos de las cuentas a propósito, pero
   pueden aparecer cuentas nuevas de la beta (el 2026-10-27 había 2 usuarios, el
   admin y un CLIENT verificado); se corre el `SELECT lower(email) … HAVING
   count(*) > 1` y no se da por sentado el resultado. Comprobado ese día: cero
   duplicados y ningún CLIENT con `required = false` y sin verificar, que es el
   caso que el plan ya no contempla.
3. **Backend:** agregar `GOOGLE_CLIENT_IDS` y desplegar. El endpoint responde
   `503 google_no_configurado` hasta que la variable exista; eso es a propósito.
4. **App:** regenerar `google-services.json`, rebuild del dev-client,
   `eas build` con las variables, probar en pista interna.
5. **Producción:** subir a Play, verificar el login con la build firmada por
   Play App Signing (no con el APK de desarrollo).

## 11. Matriz de pruebas manuales

| Escenario | Resultado |
|---|---|
| Cuenta Google nueva | crea CLIENT, entra, pide términos, publica E2EE, registra push |
| Cerrar sesión y volver con la misma cuenta | mismo `id` de usuario, sin duplicar |
| Cuenta de correo ya verificada (registro normal) | enlaza; después entran las dos formas |
| Correo registrado por otra persona y sin verificar | Google toma la cuenta; la contraseña del intruso deja de entrar |
| Cuenta de repartidor / comercio / admin | 409 “usa tu contraseña”, no enlaza |
| Cancelar el selector | no pasa nada |
| Sin Google Play Services | aviso, no crash |
| Cuenta suspendida | mensaje de suspensión igual al login |
| Cuenta eliminada y vuelve con Google | cuenta nueva, pide términos |
| Cuenta nueva desde Login, cerrar la app en los términos | no queda ninguna cuenta creada |
| Sin red | aviso de conexión, sin cola offline |
| Token vencido o `aud` de otra app | 401 |
| Login por contraseña de una cuenta solo-Google | 401, tiempo igual al de una cuenta inexistente |
| Reset de contraseña de una cuenta solo-Google | permite crear contraseña y entrar por las dos |
| Cierre de sesión forzado (suspensión, sesión revocada) | siguiente intento muestra el selector, sin entrar solo |

## 12. Riesgos y decisiones abiertas

- **Librería joven.** `react-native-nitro-google-signin` nació en 2026. Si se
  rompe, el plan B es `@react-native-google-signin` y el backend no cambia.
- **Vinculación.** Solo se enlaza o se toma una cuenta CLIENT, y solo con un
  buzón demostrado (verificado antes, o demostrado ahora por Google). Los roles
  operativos nunca entran por Google. Un enlace manual desde el perfil
  (`POST /auth/google/link`) queda para una fase 2 si algún día hace falta.
- **Nonce no es de un solo uso.** Reduce la ventana de un `idToken` robado de
  ~1 h a 5 min. Hacerlo de un solo uso exige una tabla o caché compartida.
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
- [ ] Escribir `82_login_google.sql` (idempotente) y probar dos aplicaciones + replay local.
- [ ] Aplicar la migración a producción con backup previo.
- [ ] Implementar `services/googleTokens.ts` y `POST /auth/google`.
- [ ] Pasar `DbUser.password_hash` a nullable y añadir `google_sub` a `db.ts`.
- [ ] `accountDeletion.ts`: anular `google_sub` en la lápida.
- [ ] Spike: confirmar que la librería acepta `nonce`; si no, plan B o riesgo escrito.
- [ ] `GET /auth/google/nonce`.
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
| `backend/src/routes/auth.ts` | `GET /auth/google/nonce`, `POST /auth/google` |
| `backend/src/services/accountDeletion.ts` | `google_sub = NULL` en la lápida |
| `backend/src/types/db.ts` | `password_hash: string \| null`, `google_sub` |
| `backend/.env.example` | `GOOGLE_CLIENT_IDS` |
| `backend/test/googleAuth.test.ts` | nuevo |
| `mobile/package.json` | dos dependencias nativas |
| `mobile/app.json` | plugin y `googleServicesFile` |
| `mobile/src/services/googleSignIn.ts` | nuevo |
| `mobile/src/services/authService.ts` | `loginWithGoogle` |
| `mobile/src/store/authStore.ts` | `loginWithGoogle` reutilizando `abrirSesion`; `signOut` de Google en `limpiarSesion` |
| `mobile/src/screens/auth/LoginScreen.tsx` | botón |
| `mobile/src/screens/auth/RegisterScreen.tsx` | botón + términos |
| `mobile/src/screens/auth/authUi.tsx` | `GoogleButton` |
| `mobile/assets/google-g.png` | logo oficial |
| `backend/src/views/privacidad.ts` | Google como origen de datos |
| `plan/_index.md` | enlace a este plan |
