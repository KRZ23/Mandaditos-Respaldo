# Ciclo 85 — Alta de repartidores desde el panel

> **Estado: implementado en la rama `claude/alta-repartidores`, sin desplegar.**
> Toca backend y app; la app necesita build (EAS) para que el admin vea el
> formulario. Falta aplicar `82_alta_repartidores.sql` en producción (§10).

## Por qué

Los comercios se crean desde el panel con su usuario
(`POST /admin/merchants/create-with-user`). Los repartidores no tienen nada: ni
ruta, ni pantalla. `AGENTS.md` dice que "las cuentas de repartidor y comercio las
crea el panel y nunca pasan por el registro", y para los repartidores no es
cierto. Hoy la única forma de crear uno es justamente el registro público:

- `POST /auth/register` acepta `role: 'DRIVER'` (`routes/auth.ts`). La app solo
  manda `CLIENT`, pero cualquiera que llame a la API se crea una cuenta de
  repartidor.
- Con `DRIVER_REQUIRES_REVIEW` apagada esa cuenta nace `ACTIVE`: puede ponerse en
  línea (si tiene turno) sin haber presentado un papel ni haber sido aceptada por
  nadie.

Dos decisiones del dueño (2026-10-29):

1. El registro público queda **solo para clientes**.
2. El repartidor **no recibe una contraseña elegida por el admin**: recibe un
   enlace para crearla. El enlace va por correo **y** se muestra en el panel para
   mandarlo por otro medio (WhatsApp, SMS).

## Alcance

| Componente | Qué se hace |
|---|---|
| Esquema | `82_alta_repartidores.sql`: `users.invited_by`, `invited_at`, `activated_at` |
| Backend — registro | `/auth/register` rechaza todo rol que no sea `CLIENT` |
| Backend — admin | `POST /admin/drivers` (alta) y `POST /admin/drivers/:id/invitation` (enlace nuevo) |
| Backend — web | `GET`/`POST /activar-cuenta`: página pública para crear la contraseña |
| Backend — correo | Correo de invitación, en archivo propio |
| Mobile | "Nuevo repartidor" en Personas, hoja con el enlace (compartir / copiar), chip "Invitación pendiente" y "Nuevo enlace" |
| Pruebas | `test/altaRepartidor.test.ts` contra la base local |

Fuera de alcance, a propósito:

- **Subir documentos por el repartidor.** Los sube él desde su app
  (`DocumentosScreen`) y el admin los aprueba en la bandeja, como hoy. Que el
  admin suba fotos de un DNI ajeno abre una vía de suplantación que hoy no
  existe.
- **Asignar turno en el alta.** Turnos ya tiene su pantalla y su lógica de
  precios y vigencia; duplicarla en el alta es un segundo lugar donde se
  equivoca. La hoja de éxito recuerda que hay que asignarle uno.
- **Convertir un cliente en repartidor.** Un correo, una cuenta, un rol. Si el
  correo ya existe se responde 409 y el admin usa otro correo. Ver §8.

## 1. Esquema — `82_alta_repartidores.sql`

```sql
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS invited_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS invited_at   TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
```

- `invited_at IS NOT NULL` = la cuenta la creó el panel.
- `activated_at IS NULL` con `invited_at` puesto = **invitación pendiente**: la
  persona todavía no creó su contraseña.
- `activated_at` lo escribe `resetPassword()` en la misma transacción que cambia
  la contraseña, solo si `invited_at` está puesto y `activated_at` vacío.
  Cualquier vía cuenta: el enlace de invitación, el de "olvidé mi contraseña" o
  la pantalla de la app. Las tres prueban lo mismo — que llegó al enlace.

**Por qué hace falta la columna y no basta con `password_resets`.** El panel solo
puede pedir un enlace nuevo **mientras la invitación está pendiente**. Si pudiera
pedirlo siempre, un admin podría generar en cualquier momento un enlace que fija
la contraseña de un repartidor activo y entrar como él. Después de activarse, el
repartidor que olvida su contraseña usa "olvidé mi contraseña", que va a SU
correo y no pasa por el panel.

No hay que tocar `password_resets`: el plazo de cada token ya vive en su
`expires_at`.

## 2. Registro solo para clientes

`registerSchema.role` pasa de `z.enum(['CLIENT','DRIVER'])` a
`z.literal('CLIENT', { errorMap: … })` con el mensaje *"Las cuentas de repartidor
las crea Mandaditos. Escríbenos para sumarte."*. La app ya manda `CLIENT`, así que
no cambia nada para ella. Los dos `INSERT`/`UPDATE` del registro siguen recibiendo
`data.role`, que ya solo puede ser `CLIENT`.

Las cuentas `DRIVER` que ya existen por esa vía no se tocan.

## 3. `POST /admin/drivers`

En `routes/adminActions.ts`, junto a `/admin/drivers/:id/incidents` (hereda el
`router.use('/admin', requireAuth, requireRole('PLATFORM_ADMIN'))`; no hace falta
montar nada en `index.ts`).

```ts
{
  firstName: string 1..100,
  lastName:  string 1..100,
  email:     correo normalizado (trim + lowercase),
  phone:     string 6..20,
  vehiclePlate?: string ≤20,
  reason:    10..500   // como toda escritura del panel
}
```

1. 409 `email_taken` si existe una cuenta no borrada con ese correo (sin importar
   el rol). Al admin no hay nada que ocultarle: no es enumeración.
2. Transacción:
   - `INSERT INTO users` con `role = 'DRIVER'`, `account_status =
     estadoInicial('DRIVER')` (`PENDING_REVIEW` con la revisión encendida),
     `password_hash = bcrypt(32 bytes aleatorios)` —una contraseña que nadie
     conoce—, `invited_by`, `invited_at = now()`. `email_verification_required`
     queda en `false` (su valor por defecto): el enlace del correo es la
     verificación.
   - `terms_version` vacío: la `CompuertaTerminos` (ciclo 72) le pide aceptar sus
     términos de repartidor al primer ingreso.
   - Token de invitación con `createResetToken(userId, INVITE_TTL_MS)`.
   - `auditarAdmin` `DRIVER_CREATED`, `targetType: 'USER'`, snapshot sin el
     enlace (el token es una credencial: no va a la auditoría).
3. Fuera de la transacción, el correo (`enviarCorreo` no lanza).
4. Respuesta `201`:

```ts
{
  userId, accountStatus,
  invitation: { link, expiresAt, emailSent }
}
```

`emailSent` es lo que devuelve `enviarCorreo`. En desarrollo (sin
`RESEND_API_KEY`) sale `false` y el panel dice "el correo no salió, compártelo tú".

**Plazo: 72 horas** (`INVITE_TTL_MS`). Los 30 minutos del reset sirven para quien
lo pidió y está mirando el correo; una invitación la manda otra persona por
WhatsApp y se abre cuando se abre.

`createResetToken` gana un segundo parámetro opcional `ttlMs` (por defecto los
30 minutos de siempre). Sigue borrando los tokens sin usar del usuario: pedir un
enlace nuevo mata el anterior.

## 4. `POST /admin/drivers/:id/invitation`

`{ reason }` → enlace nuevo, mismo formato de respuesta que el alta.

- 404 si no existe o está borrada.
- 409 `not_invited` si la cuenta no la creó el panel, y 409 `already_active` si ya
  creó su contraseña (ver §1, por qué).
- Audita `DRIVER_INVITE_RENEWED`. Vuelve a mandar el correo.

`GET /admin/users` devuelve además `invited_at` y `activated_at` para que la
lista sepa qué tarjetas marcar.

## 5. El enlace: `GET /activar-cuenta?token=…`

**Por qué una página web y no `mandaditos://reset?token=…`.** El enlace de la app
funciona tocándolo desde el correo en el teléfono. Pegado en WhatsApp **no se
puede tocar**: WhatsApp solo vuelve enlace lo que empieza con `http(s)`. Y quien
abre el correo en la computadora no tiene la app ahí.

La página vive en el backend como `/borrar-cuenta` y `/privacidad` (mismo
`envolverPagina`, sin dependencias):

- `GET` busca el token por su hash. Válido → *"Hola, Carlos. Crea tu contraseña
  para entrar a Mandaditos como repartidor"*, con el correo de la cuenta, el
  formulario (contraseña + repetirla) y un botón secundario **"Abrir en la app"**
  (`mandaditos://reset?token=…`) para quien ya la tiene instalada. Vencido o
  usado → *"Este enlace ya no sirve. Pídele a Mandaditos uno nuevo"*, sin datos
  de la cuenta.
- La página sirve **cualquier** token de `password_resets`, no solo invitaciones:
  con una invitación pendiente da la bienvenida; con un reset normal dice
  "Cambia tu contraseña". Así el correo de recuperación también puede apuntar
  acá (plan 87) y quien lo abre en la computadora tiene dónde hacerlo.
- `GET` **no consume nada**. WhatsApp y los clientes de correo piden la URL para
  armar la vista previa; si el GET gastara el token, el enlace llegaría muerto.
- `POST /activar-cuenta` (`urlencoded`, `resetPasswordLimiter`): mismas reglas que
  `/auth/reset-password` —8 caracteres y la lista de fáciles— y luego
  `resetPassword()`. Éxito → *"Listo. Abre la app de Mandaditos e inicia sesión
  con tu correo …"*.
- `Cache-Control: no-store`. Helmet ya manda `Referrer-Policy: no-referrer`: el
  token no se filtra a ningún enlace que salga de la página.

El enlace se arma con `APP_URL` (ya existe: `https://api.mandaditos.codigma.pe`).
Sin `APP_URL` se usa el host por el que entró la petición del admin, el mismo
criterio que los enlaces de imágenes y de pago.

## 6. Correo de invitación

En `services/correoInvitacion.ts`, **no** en `mailer.ts`, para no chocar con la
rama de correos ([`87-correos-con-diseno.md`](87-correos-con-diseno.md)), que
reescribe ese archivo. Usa `enviarCorreo` tal como existe hoy (texto plano).
Cuando las dos ramas estén en `main`, la invitación pasa a la plantilla nueva:
un cambio de pocas líneas, anotado en el plan 87.

Contenido: quién lo invita (Mandaditos, no el nombre del admin), el enlace, que
vence en 72 horas, y los tres pasos que siguen: crear la contraseña, instalar la
app e iniciar sesión, subir sus documentos.

## 7. App — Personas

- **Botón "Nuevo repartidor"** sobre la lista (visible con el filtro
  Repartidores o Todos).
- **Formulario** en `Modal` (mismo patrón que el alta de comercio en
  `MerchantsScreen`): nombres, apellidos, correo, teléfono, placa (opcional) y
  motivo. Validación local de lo obvio; el resto lo dice el servidor (sus 4xx se
  muestran tal cual, regla del ciclo 29).
- **Hoja de invitación** al terminar, y también al pedir un enlace nuevo:
  - el enlace y cuándo vence;
  - si el correo salió o no;
  - **Compartir** (`Share.share` de React Native: abre WhatsApp, SMS, lo que
    haya) y **Copiar** (`expo-clipboard`, ya instalado);
  - recordatorio: *"Asígnale un turno en Turnos para que pueda ponerse en
    línea"*, y si nace en revisión, que tiene que subir sus documentos.
- **En la tarjeta del repartidor**: chip ámbar "Invitación pendiente" y acción
  "Nuevo enlace" (pide motivo con el `ReasonSheet` que ya existe) mientras
  `invited_at` esté puesto y `activated_at` vacío.

Nada de `Alert.alert` (ciclo 29 y 81): avisos con `notify.*`.

## 8. Casos que hay que cubrir

| Caso | Qué pasa |
|---|---|
| Correo ya usado por un cliente | 409 `email_taken`. Un correo es una cuenta con un rol |
| Correo de una cuenta borrada | No choca: la lápida tiene `borrado_<id>@cuenta.invalid` |
| Correo de un cliente sin verificar (registro a medias) | 409 igual. El barrido de 7 días lo libera, o el admin usa otro correo |
| El repartidor intenta entrar antes de activar | Login falla con el error genérico (su contraseña no la conoce nadie) |
| El enlace venció o se perdió | "Nuevo enlace" en Personas: mata el anterior y manda otro |
| Pedir "Nuevo enlace" a una cuenta ya activa | 409 `already_active` |
| Pide "olvidé mi contraseña" antes de activar | Funciona y cuenta como activación (es su correo) |
| Dos admins crean el mismo correo a la vez | El `UNIQUE` del correo hace fallar al segundo → 409 |
| Revisión encendida | Nace `PENDING_REVIEW`: entra, sube papeles, no puede ponerse en línea hasta que se aprueben |
| Revisión apagada | Nace `ACTIVE`; igual necesita turno vigente para ponerse en línea |
| Términos | Al primer ingreso, la compuerta del ciclo 72 |
| Vista previa de WhatsApp | El GET de la página no consume el token |
| Alguien prueba tokens al azar | 256 bits por token; el POST tiene el límite del reset |
| Registro público con `role: 'DRIVER'` | 400 con el mensaje de §2 |

## 9. Pruebas

`test/altaRepartidor.test.ts` (node:test, base local, mismo patrón que las demás):

- el registro rechaza `DRIVER`;
- el alta crea la cuenta con el estado correcto, sin `terms_version`, auditada,
  y devuelve un enlace;
- correo repetido → 409;
- el token del enlace activa la cuenta y escribe `activated_at`;
- el GET de la página no gasta el token;
- "Nuevo enlace" funciona pendiente y da 409 ya activa;
- un no-admin recibe 403.

Además: `tsc --noEmit` en backend y app.

## 10. Despliegue

1. Aplicar `82_alta_repartidores.sql` en producción **antes** de desplegar el
   backend (el alta y `/admin/users` leen las columnas nuevas). Procedimiento de
   `infra/postgres/README.md`.
2. Desplegar el backend.
3. Build de la app para que el admin vea el formulario. Hasta entonces la ruta
   existe pero no hay botón.

## 11. Hallazgo al pasar, fuera de este plan

`admin_audit.target_type` tiene `CHECK (target_type IN ('ORDER','USER','DOCUMENT'))`
(`33_cuentas_y_documentos.sql`) y ningún archivo lo amplía, pero
`adminMerchants.ts` audita con `targetType: 'MERCHANT'`. Reconstruyendo la base
desde los archivos, **toda auditoría con objetivo `MERCHANT` falla** —crear,
editar, aprobar, suspender y restaurar un comercio; los documentos auditan como
`DOCUMENT` y no—, y como se audita después de escribir, la acción ocurre y la
respuesta es 500. Hay que mirar en producción si el CHECK se cambió a mano. Si
no, es una migración de una línea; va aparte de este plan.
