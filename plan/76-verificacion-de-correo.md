# Ciclo 76 — Verificación de correo por código, y un correo que salga de verdad

**Estado: plan para aprobar. No hay nada implementado.**

Tres fases que dependen una de la otra en este orden: sin correo que salga no hay código que
mandar, y sin correos verificados el login con Google abre un agujero (ver C2).

| Fase | Qué | Depende de |
|---|---|---|
| **A** | El correo sale: ZeptoMail en vez de Resend | Tu cuenta de Zoho (pasos fuera del repo) |
| **B** | Verificación por código de 6 dígitos en el registro | A |
| **C** | Inicio de sesión con Google | B, y lo que ya lista `65-login-google.md` |

---

## Punto de partida

Lo que se encontró al revisar el código, y que cambia lo que hay que hacer:

- **El registro no verifica el correo.** `POST /auth/register` crea la cuenta y devuelve la sesión
  en la misma respuesta. Cualquiera puede registrarse con un correo que no es suyo.
- **No sale ningún correo en producción.** `RESEND_API_KEY` está vacía, así que `mailer.ts` cae al
  modo consola: **la recuperación de contraseña tampoco funciona hoy**, solo imprime el código en
  el log del servidor. Esto ya bloquea la publicación, con o sin verificación.
- **La app nunca usó Supabase Auth.** `auth.users` tiene 0 filas y no hay un solo `supabase.auth`
  en la historia del repo. El login siempre fue propio (tabla `users` y JWT). No hay nada que
  "replicar" de Supabase: hay que construirlo.
- **El registro revela qué correos tienen cuenta.** Un correo nuevo recibe 201 y uno existente,
  400. La fase B lo cierra de paso (ver B5).
- **Solo dos caminos crean usuarios:** el registro público (`auth.ts`, la app solo da de alta
  clientes) y el alta de comercios por el admin (`adminMerchants.ts`).

## Decisiones tomadas

| Decisión | Valor |
|---|---|
| Duración del código | 10 minutos |
| Reenvío | Uno cada **2 minutos** |
| Cuentas que ya existen | **No se verifican.** Son datos de prueba; solo las cuentas nuevas pasan por el código |
| Proveedor de correo | Zoho. Por la restricción de SMTP de Railway, vía ZeptoMail (ver A) |

---

## Fase A — Que el correo salga

### Por qué ZeptoMail y no el Zoho Mail que ya se paga

- **Railway bloquea el SMTP** en los planes Free, Trial y Hobby: *"SMTP is only available on the
  Pro plan and above"*. Zoho Mail solo envía por SMTP.
- **ZeptoMail** es el servicio de Zoho para correo transaccional. Envía por **API HTTPS**, que
  Railway no bloquea en ningún plan: el mismo mecanismo que hoy usa el código con Resend.
- Precio según su página: **10,000 correos por crédito**, el **primer crédito es gratis** y los
  créditos vencen a los 6 meses. Resend gratis tiene tope de **100 por día**; cada registro gasta
  uno.

### Cambios en el código

`services/mailer.ts` ya tiene un solo punto de envío. Se reemplaza el transporte:

```
POST {ZEPTOMAIL_URL}
Authorization: Zoho-enczapikey {ZEPTOMAIL_TOKEN}
{ from: { address, name }, to: [{ email_address: { address } }], subject, textbody }
```

- **Resend sale.** Nunca se configuró, y dos proveedores son dos lugares donde mirar cuando un
  correo no llega. Se desinstala la dependencia `resend`.
- Sin `ZEPTOMAIL_TOKEN` se mantiene el modo consola para desarrollo.
- **Aviso al arrancar** si `NODE_ENV=production` y no hay proveedor. Hoy la recuperación de
  contraseña está rota en silencio; esto es lo que habría avisado.
- Se mantiene el contrato actual: el envío **nunca lanza**. Si falla, se registra y el usuario pide
  otro código.

Variables nuevas:

```env
ZEPTOMAIL_TOKEN=            # el "Send Mail Token" de la consola de ZeptoMail
ZEPTOMAIL_URL=https://cpaas.zoho.com/v1.1/email   # cambia según el data center de la cuenta
MAIL_FROM=no-reply@<dominio verificado>
MAIL_FROM_NAME=Mandaditos
```

### Pasos tuyos, fuera del repo

ZeptoMail ahora se llama **Zoho CPaaS** en la documentación. Con una cuenta de Zoho existente se
entra con *Access CPaaS*, sin crear otra.

1. **Formulario de validación de cliente, primero.** Zoho revisa cada cuenta nueva: *"it will take
   2 business days for our executives to review your details"*, y hasta entonces no se compran
   créditos. Es el paso que más tarda, así que conviene arrancarlo antes que los demás.
2. *Configuration → Email → Add domain*, y asociarle un *Agent* (uno para los correos de la app).
3. Verificar el dominio en el DNS con los dos registros que da la consola: **DKIM** (TXT) y el
   **CNAME** del return-path, que captura los rebotes. Si además pidiera SPF, hay que **agregarlo
   al registro SPF que ya existe** para Zoho Mail, no crear otro: dos registros SPF en el mismo
   dominio invalidan los dos, y dejaría de funcionar también el correo normal.
4. Generar el *Send Mail Token*. **Va directo a las variables del backend** (`.env` y Railway),
   nunca en un chat ni en el repositorio: con ese token cualquiera manda correo como Mandaditos.
5. Anotar la URL de la consola (`cpaas.zoho.com`, `.eu`, `.in`…): define el data center y, con él,
   `ZEPTOMAIL_URL`.

Si la suscripción anual de Zoho Mail incluye créditos de CPaaS o se cobran aparte, la
documentación no lo aclara. Con el primer crédito gratis (10,000 correos) no hace falta resolverlo
para el piloto.

---

## Fase B — Verificación por código

### B1. Esquema (`71_verificacion_de_correo.sql`)

```sql
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN email_verification_required boolean NOT NULL DEFAULT false;

CREATE TABLE email_verifications (
  user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash    text        NOT NULL,
  expires_at   timestamptz NOT NULL,
  attempts     int         NOT NULL DEFAULT 0,
  last_sent_at timestamptz NOT NULL
);
ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;  -- deny-all, patrón del 57
```

**Por qué dos columnas y no solo `email_verified_at`:** tu decisión es que las cuentas existentes
no se verifiquen. Marcarlas con `email_verified_at = created_at` diría que se verificaron, y no es
cierto. `email_verification_required` dice lo que de verdad pasa: esta cuenta **tiene que**
verificar. Con `DEFAULT false`, todas las filas existentes quedan exentas sin tocarlas, y solo el
registro público la pone en `true`.

Una fila por usuario (`PRIMARY KEY user_id`): pedir un código nuevo **reemplaza** al anterior, que
deja de servir.

### B2. El código

| Regla | Valor | Por qué |
|---|---|---|
| Formato | 6 dígitos, `crypto.randomInt` | Se tipea en el teléfono |
| Guardado | **HMAC-SHA256** con un secreto del servidor, nunca en claro | Con un hash simple, un millón de combinaciones se recorren en milisegundos si la tabla se filtra. Sin el secreto, el HMAC no se puede recorrer |
| Vida | 10 minutos | Decisión tomada |
| Intentos | **5 por código**; al quinto fallo el código muere | Sin tope, un millón de combinaciones se prueban dentro de los 10 minutos |
| Reenvío | 1 cada **2 minutos** | Decisión tomada. También limita el spam a un buzón ajeno |
| Comparación | `timingSafeEqual` | Que el tiempo de respuesta no filtre dígitos |
| Contador | Se incrementa **antes** de comparar, en un `UPDATE … WHERE attempts < 5` | Si se compara primero, dos peticiones simultáneas pueden probar más de 5 |

Con 5 intentos por código y un código nuevo cada 2 minutos como mucho, adivinar tiene una
probabilidad de 5 en un millón por código, y el limitador de IP corta mucho antes.

### B3. Endpoints

| Endpoint | Entrada | Respuesta |
|---|---|---|
| `POST /auth/register` *(cambia)* | igual que hoy | `201 { requiresVerification: true, email, retryAfter }`. **Ya no devuelve sesión** |
| `POST /auth/verify-email` *(nuevo)* | `{ email, code }` | Éxito: **el mismo payload que `/auth/login`** (user, token, refreshToken), así la app no distingue. Fallo: `400` genérico |
| `POST /auth/resend-verification` *(nuevo)* | `{ email }` | Siempre `200 { retryAfter }` |
| `POST /auth/login` *(cambia)* | igual que hoy | Si la contraseña es correcta y la cuenta no está verificada: `403 { code: 'email_not_verified', email, retryAfter }`, y se manda un código si el reenvío lo permite |

Limitador nuevo `verifyEmailLimiter` para verificar y reenviar, en la línea de los que ya existen
(`authLimiter` 10 cada 15 min, `registerLimiter` 5 por hora).

En login, el `403` va **después** de comprobar la contraseña, igual que la suspensión (ciclo 39).
Responder antes convertiría el login en una forma de saber qué cuentas están sin verificar.

### B4. Casos borde

- **Registrarse de nuevo con un correo sin verificar.** Se reusa la misma fila: nombre, teléfono,
  contraseña y términos nuevos, y se manda un código. Es seguro porque una cuenta sin verificar
  nunca tuvo sesión, así que no tiene nada que robar, y solo quien lee el buzón termina el
  registro. Sin esto, un correo mal tipeado por otra persona quedaría tomado para siempre.
- **Recuperar contraseña con una cuenta sin verificar.** Si el reset se completa, el correo quedó
  probado: se marca como verificada en la misma transacción.
- **Cuentas sin verificar abandonadas.** Propuesta: borrarlas a los 7 días con un barrido, como
  `bidSweep` y los demás. Nunca tuvieron sesión, así que no hay pedidos ni pagos colgando. Libera
  el correo y no guarda datos personales sin propósito (Ley 29733). *Pendiente de decisión.*
- **Alta de comercios por el admin.** Queda exenta con el `DEFAULT false`: el admin da fe de la
  cuenta. *Pendiente de confirmar.*

### B5. Enumeración de cuentas

El auth actual cuida esto con esmero (hash de relleno, piso de tiempo, mismo mensaje en los dos
casos), y la verificación no puede abrir otra puerta:

- **Registro con un correo que ya tiene cuenta verificada:** la misma respuesta `201` que un
  registro nuevo, con el mismo piso de tiempo. Así el registro deja de revelar qué correos existen,
  cosa que hoy sí hace. Al dueño real le llega un aviso ("ya tienes una cuenta; inicia sesión o
  recupera tu contraseña"), no un código. *Pendiente de decisión: el aviso gasta un correo por
  intento.*
- **`verify-email` con un correo inexistente:** el mismo `400` que un código equivocado.
- **`resend-verification`:** siempre `200`. Filtración residual aceptada: una cuenta sin verificar
  en período de espera devuelve el tiempo real que le queda y no 120 segundos. Lo único que revela
  es que existe una cuenta *sin verificar*, que no sirve para nada sin el buzón.

### B6. La app

| Archivo | Cambio |
|---|---|
| `screens/auth/VerifyEmailScreen.tsx` *(nueva)* | 6 dígitos, teclado numérico, se envía sola al completar el sexto; cuenta regresiva de 2 minutos para reenviar; "cambiar correo" vuelve al registro. Estilo de `authUi.tsx` |
| `types/navigation.ts` | `VerifyEmail: { email: string; retryAfter: number }` en `AuthStackParamList` |
| `screens/auth/RegisterScreen.tsx` | Al registrarse, navega a `VerifyEmail` en vez de `completeRegistration` |
| `screens/auth/LoginScreen.tsx` | `403 email_not_verified` → navega a `VerifyEmail` |
| `store/authStore.ts` | `register` ya no guarda tokens. Acción nueva `verifyEmail`, que abre la sesión exactamente como el login: tokens, `publishPublicKey()`, socket y token push. Se extrae ese bloque para que login y verificación no lo dupliquen |
| `services/authService.ts` | `verifyEmail`, `resendVerification`, y el tipo nuevo de la respuesta de `register` |

Mensaje de error del código, genérico a propósito (B5): *"Código incorrecto o vencido. Si fallaste
varias veces, pide uno nuevo."*

---

## Fase C — Inicio de sesión con Google

Sigue vigente todo `65-login-google.md`. Lo que cambia con la fase B:

### C1. Las cuentas de Google no pasan por el código

Google ya verificó el correo (`email_verified === true` en el `idToken`, comprobado en el
backend). La cuenta nace con `email_verified_at = now()`: ingreso directo.

### C2. Enlazar cuentas: el agujero que la fase B cierra

Hoy alguien puede registrar `victima@gmail.com` con una contraseña suya. Si después la víctima
entra con Google y el sistema enlaza automáticamente, **la contraseña del atacante sigue abriendo
la cuenta de la víctima** (*pre-account takeover*). Reglas:

| La cuenta con ese correo… | Qué hace Google |
|---|---|
| No existe | Crea la cuenta, verificada |
| Existe **sin verificar** | Google demuestra el buzón: toma la fila, **borra la contraseña** y la marca verificada |
| Existe verificada o exenta | Enlaza por `google_sub`. Según el rol: *pendiente de decisión* |

### C3. Esquema adicional (del plan 65)

`google_sub UNIQUE`, `password_hash` nullable (el login tiene que rechazar un hash nulo con el mismo
tiempo que un fallo, usando `DUMMY_HASH`) e índice único sobre `lower(email)`, comprobando antes que
no haya duplicados que solo difieran en mayúsculas.

### C4. Lo que sigue bloqueando, fuera del código

Los 3 client IDs de Google Cloud y las 3 huellas SHA-1. La de *Play App Signing* solo existe
después de subir el primer AAB a Play Console, así que Google no se puede probar con la firma de
producción antes de eso.

---

## Qué no cambia

- Las cuentas existentes siguen entrando igual (decisión tomada).
- Suspensión, revisión de repartidores, términos, refresh tokens: todo igual. Una cuenta sin
  verificar nunca recibe token, así que `checkSession` no se toca.
- **Revisión de Play:** hay que dejarle al revisor una cuenta que ya esté verificada, o se queda
  esperando un código que llega a un buzón que no es suyo.

## Cómo se prueba

Script `backend/scripts/verificar-ciclo-76.sh`, como los de ciclos anteriores, contra un backend
local en modo consola (el código se lee del log):

1. Registro, código y verificación: devuelve la sesión.
2. Login sin verificar: `403`. Tras verificar: `200`.
3. Seis intentos equivocados: el quinto mata el código y el correcto ya no sirve.
4. Código vencido, forzando `expires_at` al pasado: rechazado.
5. Reenvío antes de 2 minutos: `retryAfter` > 0 y el código anterior sigue vigente.
6. Registro con un correo existente: misma respuesta y tiempo parecido a uno nuevo.
7. Cuenta existente de prueba: entra sin código.

Y en dispositivo, con ZeptoMail real: que el correo llegue, que no caiga en spam, y la cuenta
regresiva.

## Pendiente de tu decisión

| # | Pregunta | Recomendación |
|---|---|---|
| 1 | ¿Borrar las cuentas sin verificar a los 7 días? | Sí |
| 2 | ¿Las cuentas de comercio creadas por el admin quedan exentas? | Sí: el admin da fe |
| 3 | Registro con correo existente: ¿aviso al dueño real o silencio? | Aviso |
| 4 | Dirección del remitente (`MAIL_FROM`) | `no-reply@` de un dominio verificado en ZeptoMail |
| 5 | Google: ¿para qué roles se enlaza automáticamente? | Solo `CLIENT`. Repartidores, comercios y admin, con contraseña o sin Google (plan 65) |

## Orden

1. **A** en cuanto la cuenta de CPaaS esté aprobada (unos 2 días hábiles) y el dominio verificado. Por sí sola arregla la recuperación de contraseña,
   que hoy no funciona.
2. **B** apenas A esté probada con un correo real.
3. **C** cuando estén los pasos de Google Cloud y el primer AAB subido.
