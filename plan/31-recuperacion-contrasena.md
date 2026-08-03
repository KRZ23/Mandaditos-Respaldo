# Ciclo 31 — Recuperación de contraseña

**Depende de:** Ciclo 28 (límites de intentos y anti-enumeración) y de **una pieza que hoy no existe: envío de email**.

> **ESTADO: IMPLEMENTADO.** Pruebas E2E contra la base real: registro → forgot → reset → reuso del token da 400 → login con contraseña nueva vale → token emitido antes del reset queda 401.

## El problema

Si el usuario olvida su contraseña, no hay forma de recuperarla: el registro no manda correos y la única salida es crear una cuenta nueva. El ciclo 28 dejó además dos reglas que este ciclo tiene que respetar:

- No se puede revelar qué correos tienen cuenta (`/auth/login` devuelve lo mismo exista o no el usuario).
- Los límites de intentos y el piso de tiempo anti-enumeración existen para no volver a abrir esa puerta.

## La decisión que hay que tomar primero: cómo llega el correo

La app **no envía emails hoy** (el propio registro avisa de esto). Recuperar contraseña sin correo obliga a inventar otro canal y no hay ninguno: SMS necesita un gateway, push no sirve porque el usuario deslogueado no tiene app abierta y FCM está en standby.

| Opción | Coste | Nota |
|---|---|---|
| **Resend por HTTPS API** | Una dependencia + 2 env vars | **La elegida.** Railway —donde vive el backend— **bloquea SMTP saliente en Free/Trial/Hobby** (solo Pro y superiores), así que Nodemailer por SMTP ni siquiera funcionaría en el plan actual. Resend usa HTTPS (puerto 443, nunca bloqueado) y es la opción que Railway recomienda |
| SMTP vía Nodemailer | 4 env vars | Descartado: requiere plan Pro de Railway |
| Supabase Auth (native reset email) | Cero código de email, pero **dos sistemas de auth** | El backend usa su propio JWT en `users`, no el auth de Supabase; `auth.users` está vacío. Migrar todo es un ciclo aparte |

**Resend:** 3,000 emails/mes gratis, SDK de Node, sin config SMTP. En desarrollo, si `RESEND_API_KEY` no está seteado, el servidor imprime el enlace/token en consola (para poder probar el flujo local sin abrir Resend).

## Contrato

| Método | Ruta | Auth | Límite | Descripción |
|---|---|---|---|---|
| POST | `/auth/forgot-password` | No | 5 / 15 min por IP | Pide `{ email }`. Respuesta **siempre** `200 { ok: true }`, exista o no: no se enumera cuentas |
| POST | `/auth/reset-password` | No | 10 / 15 min por IP | Pide `{ token, newPassword }`. `token` de un solo uso, `newPassword` mín. 6 |

Ambos con el mismo piso de tiempo anti-enumeración de login (`MIN_FAILED_LOGIN_MS`): responder al instante un "correo no existe" abriría la fuga que el ciclo 28 cerró.

## Seguridad del token

- `token` = 32 bytes de `crypto.randomBytes`, en hex. No es un código numérico: uno de 6 dígitos se fuerza a 10⁶ intentos y el límite por IP solo lo retrasa.
- En DB va **solo su hash** (SHA-256), nunca el token en claro: el respaldo de la tabla no es una fábrica de sesiones.
- TTL 30 minutos. **Un solo uso**: `used_at` al consumirlo, y un segundo intento con el mismo token es 400.
- Reutilizable con la migración: expirar tokens viejos al abrir la app no cuesta nada (borrado de `used_at IS NOT NULL` y vencidos en el barrido de `bidSweep` o `presence`).

## Tabla nueva

```sql
CREATE TABLE password_resets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);
```

## Invalidar las sesiones viejas (pendiente que ya tocaba)

El reset cambia la contraseña, pero los JWT viejos de 7 días siguen valiendo. Los "pendientes para producción" del AGENTS.md ya marcan *tokens de 7 días sin revocación* como prioridad media. Esto lo fuerza:

- `users.token_version INT NOT NULL DEFAULT 0`.
- El JWT lleva `token_version`; `middleware/auth.ts` lo compara contra la base en cada request (una sola consulta, ya hay una por petición).
- Reset de contraseña → `token_version = token_version + 1` → todas las sesiones mueren. Ojo con la suya: el cliente que resetea se vuelve a loguear con la contraseña nueva.

## Flujo en el móvil

1. `ForgotPasswordScreen` (en `AuthStack`, link desde Login): email → "Te enviamos un enlace para recuperar tu contraseña. Revisa tu bandeja." El texto es igual siempre, por diseño.
2. `ResetPasswordScreen`: dos campos (contraseña nueva + confirmar) y un campo de token. El usuario lo copia del correo. Con el scheme `mandaditos` ya registrado en `app.json`, el enlace del correo puede ser `mandaditos://reset?token=…` y autocompletar el campo; el tecleado manual es el camino base.
3. Errores por el canal único del ciclo 29 (`notify`/`FeedbackOverlay`), sin `Alert.alert`. El texto de 4xx lo manda el servidor; el 400 de token inválido/vencido → "El enlace no es válido o ya expiró. Solicita uno nuevo."

## Errores que el usuario sí ve

Este ciclo se cruza con el bug que se arregló en paralelo: `authStore.login` togglaba `isLoading`, el `RootNavigator` montaba el Splash, `LoginScreen` se desmontaba y el error de "contraseña inválida" moría con ella. Al quitar el toggle, la pantalla queda montada durante el intento y el error llega. Revisar con `git diff` que `register` no tenga el mismo patrón.

## Piezas

| Pieza | Dónde |
|---|---|
| `password_resets` + `users.token_version` | `backend/src/schema/26_recuperacion_contrasena.sql` |
| `services/resetPassword.ts` (crear/consumir token, con `withTransaction`) | `backend/src/services/` |
| `services/mailer.ts` (Resend; consola si no hay `RESEND_API_KEY`) | `backend/src/services/` |
| Rutas `forgot-password` / `reset-password` con sus limiters | `backend/src/routes/auth.ts` |
| `token_version` en `generateToken` y verificación | `backend/src/middleware/auth.ts` |
| `ForgotPasswordScreen` + `ResetPasswordScreen` | `mobile/src/screens/auth/` |
| `forgotPassword` / `resetPassword` en `authService` | `mobile/src/services/authService.ts` |
| Env vars `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APP_URL` | `backend/.env.example` |

## Pendiente explícito

- El correo ya manda el enlace `mandaditos://reset?token=…` como vía principal y el código en texto como respaldo para la web. Cuando exista una página web de reset, su base iría en `APP_URL` (quedó fuera del `.env.example` por ahora, a propósito: no hay página web).
- Plantilla HTML en español con botón clicable; el texto plano actual funciona en todos los clientes de correo.
- Resend restringe el envío al correo propio de la cuenta hasta que se verifica un dominio (`RESEND_FROM_EMAIL` con dominio verificado); para pruebas iniciales vale `onboarding@resend.dev`.

## Producción

### Cómo se abre la app desde el enlace

1. `mobile/app.json` declara `"scheme": "mandaditos"` → al compilar, ese scheme queda en el binario (iOS `CFBundleURLTypes`, Android `<intent-filter>`). No hay que configurar nada más del lado de la app.
2. El correo manda `mandaditos://reset?token=<64 hex>`. Un toque en el teléfono le dice al sistema operativo "abre esto con la app que registre `mandaditos://`".
3. La app abre, `AuthStack` lee el enlace (`Linking.getInitialURL` en arranque en frío, `Linking.addEventListener('url', …)` si ya estaba abierta) y navega a `ResetPassword` con el token ya puesto. Detalle: `getInitialURL` no se "consume"; el listener se monta al salir el splash y alcanza a leerlo.

### Requisitos

| Pieza | Dónde | Estado |
|---|---|---|
| `scheme: mandaditos` | `mobile/app.json` | ✅ |
| Deep link → `ResetPassword` | `mobile/src/navigation/AuthStack.tsx` + `utils/deepLink.ts` | ✅ |
| Correo con enlace + código | `backend/src/services/mailer.ts` | ✅ |
| `RESEND_API_KEY` | `backend/.env` | ⬜ configurar |
| `RESEND_FROM_EMAIL` con dominio verificado | Resend | ⬜ (con `onboarding@resend.dev` funciona sin verificar, límite de envíos) |

### Limitaciones y decisiones

- **Funciona en build de producción y en dev-client; NO en Expo Go.** Expo Go registra su propio scheme (`exp+mandaditos`), no el de tu app. Para probar el deep link en desarrollo hace falta abrir con `expo-dev-client`.
- **Custom scheme, no universal/App Link.** Si la app no está instalada, el toque no hace nada (no abre una tienda). Para una tienda real, migrar a universal links (iOS) + App Links (Android) con el mismo path `/reset?token=…`; el manejo en la app no cambia.
- **En Android 11+ no hace falta nada extra del lado del cliente de correo**: los schemes propios que la app declara los resuelve el sistema.
- **Usuario con sesión iniciada que toca el enlace**: el flujo ignora el enlace (el listener vive en `AuthStack`, que no está montado con sesión). Sale de la app y vuelve a tocar el enlace desde Login. Caso borde aceptado; documentar si molesta.

### Barrido de seguridad (después de implementar)

- **`resetPassword` corría fuera de su transacción**: `queryOne` usa el pool, no el cliente de `withTransaction`. El `SELECT`/`UPDATE` de la contraseña no se revertían con un ROLLBACK. Fix: todo con `client.query` (mismo patrón que `bids.ts`). Además el gasto del token ahora es `UPDATE ... WHERE used_at IS NULL` con `rowCount === 1`: dos resets concurrentes con el mismo token dejan solo al ganador.
- **RLS apagada en tablas nuevas**: `password_resets`, `order_bids` y `dim_categorias_encargo` estaban sin `ROW LEVEL SECURITY`; con la anon key en el móvil, cualquiera podía leer sus filas por PostgREST. Las demás tablas ya la tenían encendida sin políticas (= denegar todo). Se activó en las tres y se dejó en los scripts `24`, `21` y `26`.
- **Enumeración por timing en `forgot-password`**: en dev sin `RESEND_API_KEY` el envío es instantáneo, así que el correo existente respondía en ~15 ms y el inexistente en 1500 ms. El piso de tiempo ahora es común a los dos caminos.
- `npm audit` backend: 0 vulnerabilidades. Mobile: 16 (12 moderate, 4 high) todas en tooling de build de Expo (CLI, metro, postcss); no entran al bundle y arreglarlas exige bajar `expo-splash-screen` (rompe SDK 56).
- Pendientes de DB no tocados: vistas DW con `SECURITY DEFINER` y funciones con `search_path` mutable — solo las lee el rol de servicio, impacto bajo. RLS del resto de tablas en deny-all por ausencia de políticas.
