# Auditoría — el comercio dado de alta desde el panel no puede entrar a "comercios"

**Ramas:** `fix/acceso-comercio-alta-admin` (Mandaditos-SAC) y `fix/enlace-invitacion-comercio`
(Restaurante-mandaditos)
**Fecha:** 2026-10-30
**Reemplaza** a la versión anterior de este archivo (commit `292b6e5`), cuya causa raíz era
falsa. Ver la sección 5.

---

## 1. Síntoma

El admin da de alta un comercio desde la app de Play Store (pestaña Comercios). El alta
responde bien, pero el dueño no puede entrar a `https://comercios.mandaditos.codigma.pe`.

## 2. Lo que pasó en producción (logs HTTP de Railway, 2026-10-30, UTC)

| Hora | Origen | Petición | Respuesta |
|---|---|---|---|
| 04:10:51 | App del admin (okhttp) | `POST /admin/merchants/create-with-user` | **201** — comercio `6ee2fd73-…` |
| 04:14:16 | Panel, Chrome Android (`38.255.107.109`) | `POST /auth/refresh` | 400 (sin sesión previa, normal) |
| 04:14:40 | Panel | `POST /auth/login` | **401** + log `[Auth] login fallido` |
| 04:15:52 | Panel | `POST /auth/login` | **401** + log `[Auth] login fallido` |
| 04:21:07 | Misma IP, app (okhttp) | `POST /auth/register` | 201 — intentó registrarse por su cuenta |

El panel **nunca llegó a pedir `/my-merchants`**. El login se cae antes, con
`401 Invalid credentials`: el correo o la contraseña que tecleó el dueño no son los que
quedaron guardados.

## 3. Causa raíz

**La contraseña del comercio la elegía el admin, a ciegas, en un campo que el teclado
podía alterar.** En `mobile/src/screens/admin/MerchantsScreen.tsx`:

```tsx
<TextInput value={form.password} secureTextEntry … />   // sin autoCapitalize="none",
                                                         // sin autoCorrect={false},
                                                         // sin botón para verla, sin repetirla
```

- `autoCapitalize` por defecto es `"sentences"`: en varios teclados de Android la primera
  letra sale en mayúscula aunque el campo sea de contraseña.
- Con `secureTextEntry` y sin el ojo que sí tiene `authUi.tsx` (el login), el admin no puede
  ver lo que quedó escrito. Un error de tipeo pasa igual.
- Luego esa contraseña tiene que viajar al dueño por otro canal (WhatsApp, voz) y él la
  vuelve a teclear. Tres puntos de fallo y ninguno se puede comprobar.

Bastó con uno: el backend guardó una contraseña distinta de la que el dueño escribió.

> Lo que **no** se puede saber sin la base de producción es cuál de los tres falló en este
> caso. La corrección no depende de eso: el dueño ya no usa la contraseña del admin.

## 4. Descartado, con evidencia

| Hipótesis | Por qué no |
|---|---|
| Falta la migración 79 (`merchant_groups`) y `/my-merchants` da 500 | La 79 está en producción desde el 2026-10-24 (memoria del proyecto, PR #18). Y `/my-merchants` ni siquiera se llamó: el login falló antes |
| Falta la migración 82 (`invited_at`) | Faltó entre el despliegue y las 18:33 UTC del 29-10 (`GET /admin/users` → 500). Desde las 18:55 responde 200/304. El 30-10 ya estaba aplicada |
| Correo no verificado | Daría 403 `email_not_verified`, no 401. `create-with-user` no marca `email_verification_required` |
| Cuenta suspendida | Daría 403 `account_suspended` |
| CORS / URL del panel | El preflight `OPTIONS /auth/login` dio 204 y el POST llegó al backend |
| Mayúsculas o espacios en el correo | El backend hace `trim().toLowerCase()` en el alta y en el login |

## 5. Qué estaba mal en la auditoría anterior

1. **La causa raíz.** Suponía que `/my-merchants` devolvía 500 por falta de la 79. Los logs
   muestran 401 en `/auth/login`; nunca hubo una petición a `/my-merchants` del panel.
2. **"La 79 no está aplicada".** Se aplicó el 2026-10-24 por proxy temporal.
3. **"La 82 no está aplicada" y "`GET /admin/users` lleva roto".** Ya estaba arreglado ~8 h
   antes de escribir la auditoría.
4. **"76, 77 y 78 probablemente faltan".** Se aplicaron el 2026-10-23 (ciclo 81).
5. La reproducción local salió bien porque en local el admin escribía la contraseña en `curl`,
   donde no hay teclado que la cambie.

## 6. Corrección

**Principio (el del ciclo 85 para repartidores): el dueño crea su propia contraseña; el admin
nunca la conoce.**

### Backend — sale con el despliegue, sin build

`POST /admin/merchants/create-with-user` (`backend/src/routes/adminMerchants.ts`):

- `password` pasa a **opcional**. La versión 4 de la app la sigue mandando y sigue sirviendo;
  sin ella, la cuenta nace con una contraseña al azar que nadie conoce.
- La cuenta nace con `invited_by` / `invited_at` (columnas de la 82); el reset escribe
  `activated_at`.
- Después del COMMIT se crea un enlace de un solo uso (72 h, `INVITE_TTL_MS`) y se manda
  **al dueño** el correo `sendMerchantInvitationEmail` (`services/correoInvitacion.ts`): botón
  a `MERCHANT_PANEL_URL/login?token=…` y el código en texto de respaldo.
- La respuesta trae `invitation: { link, code, expiresAt, emailSent }` para compartirlo si el
  correo no llega. El token no entra en `admin_audit`.
- La comprobación de correo repetido ignora las cuentas borradas (`deleted_at IS NULL`), igual
  que el login.

Así, **aunque el admin siga usando la versión 4 y teclee mal la contraseña, al dueño le llega
el enlace y entra con la suya.**

### Panel web — sale con el despliegue, sin build

`Restaurante-mandaditos/app/login/page.tsx`:

- Lee `?token=` al abrir: va directo a "Nueva contraseña" con el código puesto y lo borra de
  la barra de direcciones.
- "Olvidé mi contraseña" ofrece **"Ya tengo un código"**: sin ese botón, pegar el código del
  correo obligaba a pedir otro, y pedirlo invalida el anterior.
- `Invalid credentials` se muestra como "Correo o contraseña incorrectos".

### App — necesita build de Play

`mobile/src/screens/admin/MerchantsScreen.tsx`:

- Sin campo de contraseña.
- Al terminar el alta abre `DriverInvitationSheet` (variante `comercio`) con el enlace para
  copiar o compartir por WhatsApp.
- Correo con `autoCorrect={false}`.

## 7. El comercio de hoy (`6ee2fd73-c9a9-4f61-abe8-603f3fcdb2f6`)

No hace falta esperar a nada. El dueño entra al panel → **"Olvidé mi contraseña"** → su
correo → le llega un código → lo pega en "Nueva contraseña" y elige la suya. Funciona hoy
con el panel desplegado (el correo dice "en la app", pero el código vale en el panel).

Si a las 04:21 se registró desde la app **con el mismo correo**, no se creó nada: el registro
responde igual y solo le avisa que la cuenta ya existe. Si usó **otro** correo, tiene además
una cuenta de cliente suelta.

## 8. Fuera de alcance, visto en los mismos logs

- **Ráfaga de `POST /push/register`** desde la app del admin: ~150 peticiones en 13 s a las
  04:00:05 UTC, todas 200. Algo registra el token en bucle al abrir sesión. No rompe nada,
  pero gasta el `writeLimiter` (240/min por IP) y puede dejar sin escrituras al resto de la red.

## 9. Pruebas

En local (`mandaditos-pg-local`, `RESEND_API_KEY` vacía):

| Paso | Resultado |
|---|---|
| Alta sin contraseña | 201 con `invitation` |
| Login antes de usar el enlace | 401 |
| `POST /auth/reset-password` con el código | `{ ok: true }` |
| Login con la contraseña nueva | 200, rol `MERCHANT` |
| `GET /my-merchants` | 200 con el comercio, su grupo y `GROUP_OWNER` |
| `invited_at` / `activated_at` | los dos escritos |
| Alta **con** contraseña (app v4) + login | 201 / 200 |

`tsc --noEmit` limpio en backend, app y panel.

Para aplicar las pruebas hubo que correr `82_alta_repartidores.sql` en la base local, que no
la tenía. Datos de prueba que quedaron en local: `audit-comercio@mandaditos.pe` y los
`prueba-alta-*@example.invalid` / `prueba-v4-*@example.invalid`. En producción no se escribió
nada.
