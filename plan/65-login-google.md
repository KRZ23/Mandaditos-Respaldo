# Ciclo 65 — Inicio de sesión con Google: qué hace falta antes de escribir código

Investigación, no plan cerrado. Lo que sigue es lo que hay que tener resuelto —fuera del
repositorio— para que el botón funcione y para que Play Console no rechace la app.

## 1. La decisión de librería

El SDK viejo de Google para Android (`com.google.android.gms:play-services-auth`, el
`GoogleSignInClient` de toda la vida) **está deprecado**. Google empuja a Credential Manager.
Eso condiciona la elección:

| Opción | Credential Manager | Notas |
|---|---|---|
| `react-native-nitro-google-signin` | Sí, gratis | Lo que recomienda hoy la guía de Expo. Nuevo (primera versión 06/2026, v2.3.0 al 19/09/2026). Pide `react-native-nitro-modules` y RN ≥ 0.76 — tenemos 0.85 |
| `@react-native-google-signin/google-signin` | Solo en el plan de pago | v16.1.5, MIT, años de uso. La API gratuita usa el SDK deprecado |
| `expo-auth-session` | No aplica | Flujo web en el navegador del sistema. Sin código nativo, pero la experiencia es un navegador que se abre, no el selector de cuentas del teléfono |

Ninguna de las dos primeras corre en Expo Go: hace falta *development build*, que ya es como se
compila este proyecto.

**Recomendación:** `react-native-nitro-google-signin`. Es la única ruta gratuita a Credential
Manager, y atarse hoy a un SDK deprecado es firmar una migración para dentro de un año. El riesgo
es su edad: si algo se rompe, la salida es `@react-native-google-signin` con la API clásica,
que tiene la misma forma (`configure` → `signIn` → `idToken`).

## 2. Google Cloud Console

Hay que crear **tres** credenciales OAuth en el mismo proyecto:

| Client ID | Para qué |
|---|---|
| **Web** | Es el que emite el `idToken` que verifica nuestro backend. Se pasa como `webClientId` aunque no haya web |
| **Android** | Necesita el *package name* (`pe.mandaditos.app`) y huellas SHA-1 |
| **iOS** | Solo si se publica en App Store. Da el `iosUrlScheme` del plugin |

### Las huellas SHA-1 son tres, no una

Este es el paso donde falla todo el mundo:

1. La del **keystore de debug** de la máquina o del build de desarrollo de EAS — para probar.
2. La de la **clave de subida** (upload key) de EAS.
3. La de **Play App Signing**, que se saca de Play Console → *Integridad de la app*. Google
   vuelve a firmar el APK que descarga el usuario, así que **esta es la que importa en
   producción**. Sin ella, el login funciona en las pruebas y falla en la tienda.

### Pantalla de consentimiento

- Con los alcances `openid`, `email` y `profile` —los únicos que hacen falta— **no se necesita la
  verificación de OAuth**: son alcances no sensibles.
- Si se quiere que la pantalla muestre el nombre y el logo de Mandaditos, hay que pasar la
  *brand verification*, que es el trámite ligero: dominio verificado, enlace a la política de
  privacidad y a los términos.
- Mientras el proyecto esté en *Testing* solo entran las cuentas de prueba que se listen. Hay que
  publicarlo a *Production* antes de la release.

## 3. Backend: verificar el token, no confiar en él

El teléfono manda un `idToken`. **Nunca** se debe confiar en el `email` que venga del cliente sin
verificar la firma. Con `google-auth-library` (v11.1.0):

```ts
const cliente = new OAuth2Client()
const ticket = await cliente.verifyIdToken({
  idToken,
  // Las tres: el token lo firma Google para el client que lo pidió.
  audience: [GOOGLE_WEB_CLIENT_ID, GOOGLE_ANDROID_CLIENT_ID, GOOGLE_IOS_CLIENT_ID],
})
const payload = ticket.getPayload()
```

Y además comprobar a mano:

- `payload.iss` es `accounts.google.com` o `https://accounts.google.com`.
- `payload.email_verified === true`. Sin esto, cualquiera con un dominio propio de Workspace
  podría reclamar un correo que no controla.
- La identidad estable es **`payload.sub`**, no el correo: el correo se puede cambiar.

## 4. Lo que hay que tocar en nuestro esquema

`\d users` hoy:

| Obstáculo | Qué implica |
|---|---|
| `password_hash NOT NULL` | Una cuenta creada con Google no tiene contraseña. O la columna pasa a nullable, o se guarda un hash imposible de acertar. Nullable es más honesto; lo que **no** se puede es dejar que `/auth/login` acepte una cuenta sin contraseña |
| `phone` | El registro actual lo pide y Google no lo da. Hace falta un paso de "completá tu perfil" después del primer ingreso — obligatorio para repartidores, que es como se los llama |
| `users_email_key` es `UNIQUE (email)` a secas | El login ya busca por `lower(email)`. Google devuelve el correo normalizado: si existe `Ana@x.com` y Google manda `ana@x.com`, el `INSERT` pasa y quedan dos cuentas. Antes de esto conviene el índice único sobre `lower(email)` |
| Falta `google_sub` | Columna nueva, `UNIQUE`, para enlazar por `sub` y no por correo |
| `token_version` | Ya existe: la revocación de sesiones sigue funcionando igual |
| `public_key` (E2EE) | El par X25519 se genera y publica al entrar; el camino de Google tiene que llamar a `publishPublicKey()` igual que el login normal, o el chat cifrado queda mudo |

### Enlazar cuentas: la decisión que hay que tomar antes

Alguien que se registró con correo y contraseña entra después con Google y el mismo correo.
Dos opciones:

1. **Enlazar automáticamente** si `email_verified` es cierto. Cómodo, y es lo que hace casi
   todo el mundo. Apoya que Google ya verificó ese correo.
2. **Pedir la contraseña una vez** para confirmar que es la misma persona. Más seguro, un paso
   más.

Para el rol `CLIENT` la 1 es razonable. Para `DRIVER`, `MERCHANT` y sobre todo `PLATFORM_ADMIN`,
donde la cuenta mueve dinero, conviene la 2 — o directamente no habilitar Google.

## 5. Play Console: lo que hace que te rechacen

| Requisito | Detalle |
|---|---|
| **Borrado de cuenta** | Desde que la app permite crear cuentas, Play exige un camino **en la app** para borrarla y además una **URL pública** donde se pueda pedir el borrado sin reinstalar. Hay que declararlo en el formulario de *Seguridad de los datos*. No cumplirlo bloquea actualizaciones y puede sacar la app de la tienda. **Hoy la app no tiene ninguna de las dos cosas** |
| **Seguridad de los datos** | Declarar que se recogen correo, nombre y foto de perfil; si se cifran en tránsito; y las preguntas de borrado |
| **Política de privacidad** | URL viva, enlazada desde la ficha y desde la pantalla de consentimiento de Google. Tiene que nombrar a Google como origen de los datos |
| **Marca "Sign in with Google"** | El botón debe seguir las pautas gráficas de Google: logo, colores y textos permitidos. Un botón inventado es motivo de rechazo |
| **Sign in with Apple** | Si alguna vez hay build de iOS con Google, App Store exige ofrecer también Sign in with Apple. No afecta a Android |
| **Datos de menores / cuentas de prueba** | Play pide credenciales de prueba para revisar la app. Con solo Google, hay que dejar una cuenta de correo y contraseña para el revisor, o una cuenta de Google de prueba |

El borrado de cuenta es lo más grande de esta lista y es independiente de Google: **ya hace falta
para publicar**, con o sin login social. Conviene resolverlo en su propio ciclo y no dentro de
este.

## 6. Orden sugerido

1. Borrado de cuenta (en la app + URL) y política de privacidad. Sin esto no se publica nada.
2. Proyecto en Google Cloud, los tres client IDs, las tres SHA-1, consentimiento en producción.
3. Esquema: `google_sub`, `password_hash` nullable, único sobre `lower(email)`.
4. Backend: `POST /auth/google` que verifica el `idToken`, enlaza o crea, y devuelve exactamente
   el mismo payload que `/auth/login` —token, refresh, `user`— para que la app no distinga.
5. Mobile: el botón en las tres pantallas de `authUi`, el paso de "completá tu teléfono", y
   `publishPublicKey()` + registro del token push como en el login normal.
6. Prueba en un build firmado con la clave de Play App Signing, no solo en desarrollo.
