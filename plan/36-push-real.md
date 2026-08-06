# Ciclo 36 — Que la notificación suene con la pantalla apagada

**Depende de:** Ciclo 12 (push), Ciclo 32 (avisos in-app), Ciclo 35 (código de entrega)

> **ESTADO: código listo, infraestructura PENDIENTE.** Lo que falta no se resuelve programando: hay
> que crear el proyecto en EAS y en Firebase, y volver a compilar el dev-client. Los pasos están
> en §3.

## 1. Por qué hoy no llega ninguna notificación

No es que lleguen tarde: **no llegan nunca**, ni con la app abierta. El código está bien escrito
desde el ciclo 12, pero le falta debajo toda la infraestructura.

La cadena se corta en el primer eslabón, en `services/notifications.ts:55`:

```ts
const projectId =
  Constants?.expoConfig?.extra?.eas?.projectId ??
  Constants?.easConfig?.projectId

if (!projectId) {
  console.warn('[Push] No projectId found in expo-constants')
  return null          // ← siempre sale por acá
}
```

Comprobado en `app.json`: **`extra.eas.projectId` no existe**. Sin él, `getExpoPushTokenAsync` no
se llega a llamar, no hay token, no se registra nada en `push_tokens`, y el servidor manda las push
a una lista vacía — por eso tampoco hay errores en el log del servidor.

Y aunque hubiera token, faltaban dos cosas más:

| Faltaba | Consecuencia |
|---|---|
| `extra.eas.projectId` en `app.json` | Nunca se genera el token. **Es el corte principal** |
| `google-services.json` y credenciales FCM en EAS | Android no recibe nada en un build real, aunque haya token |
| `eas.json` | No hay proyecto EAS ni forma de compilar |

Lo que sí funciona hoy son los **avisos in-app del ciclo 32**, que van por socket y se ven como
franja. Pero eso exige la app abierta y en primer plano: con la pantalla apagada no hay socket que
valga.

## 2. Lo que sí se arregló en código

**Prioridad alta en todos los envíos.** Los mensajes salían sin `priority`, y Android agrupa y
retrasa los de prioridad normal cuando el teléfono está en Doze —pantalla apagada y quieto—, que es
exactamente cuando importa. Ahora todo va con `priority: 'high'`, más `interruptionLevel:
'time-sensitive'` para que iOS no lo silencie con Focus activo, y `ttl` de 30 minutos: un mandado de
hace una hora ya no sirve, mejor que caduque a que suene tarde.

Todo lo que manda esta app es accionable y perecedero —un mandado disponible, una oferta que vence
en dos minutos, un código que hay que dictar—, así que no hay caso de prioridad normal.

**Se leen los tickets de respuesta.** Expo devuelve un ticket por mensaje y hasta ahora se tiraban.
Ahí está la única señal de que algo no llegó: credenciales mal puestas, mensaje rechazado, o un
token de un teléfono que desinstaló la app. Ahora los errores se registran y **los tokens
`DeviceNotRegistered` se borran solos** de `push_tokens`, que si no se acumulan y ensucian cada
envío.

**Configuración de Android en `app.json`.** Canal por defecto, icono monocromo —se reutiliza
`android-icon-monochrome.png`, que ya cumple el requisito de Android—, color de marca y los permisos
`POST_NOTIFICATIONS`, `WAKE_LOCK`, `VIBRATE` y `RECEIVE_BOOT_COMPLETED`.

**`eas.json`** con tres perfiles: `development` (dev-client, APK), `preview` (APK para repartidores
del piloto) y `production` (AAB). Las URL del servidor están como marcadores para reemplazar.

## 3. Configurar FCM, paso a paso

Requiere tus cuentas, así que van los comandos exactos y cómo comprobar cada paso.

**Por qué Firebase si el proyecto usa Supabase:** son cosas distintas. Supabase sigue siendo la base
de datos, la autenticación y el almacenamiento. De Firebase se usa **solo Cloud Messaging (FCM)**,
que es el único canal por el que Google permite entregar notificaciones a un Android — con la
pantalla apagada la app está congelada por Doze y el único proceso despierto es Google Play
Services. Ni Firestore, ni Firebase Auth, ni Storage: nada se migra ni se duplica, y no cuesta nada.

### Paso 1 — Proyecto en Firebase

En <https://console.firebase.google.com>: **Crear proyecto**, nombre libre (por ejemplo
`tu-encargo-ya`). Google Analytics se puede desactivar, no hace falta para esto.

### Paso 2 — Registrar la app Android

Dentro del proyecto, icono de Android. El campo que importa es el **nombre del paquete**, y tiene
que coincidir **exactamente** con el de `app.json`:

```
com.anonymous.mandaditos
```

Un carácter distinto y las notificaciones no llegan, sin ningún mensaje de error útil.

Descargar `google-services.json` y guardarlo en:

```
mobile/google-services.json
```

Está en `.gitignore`: no lleva secretos —son identificadores del proyecto y del remitente— pero no
tiene por qué versionarse.

### Paso 3 — Clave de la cuenta de servicio

Es lo que autoriza a Expo a enviar mensajes **en tu nombre**. En la consola:

*Configuración del proyecto → Cuentas de servicio → Firebase Admin SDK → Generar nueva clave
privada.*

Baja un `.json`. **Ese sí es un secreto**: no va al repositorio ni al chat, y da acceso al proyecto
de Firebase.

> La API antigua de FCM (server key) está desactivada desde 2024. Lo que se usa hoy es **FCM V1**
> con esta cuenta de servicio.

### Paso 4 — Cuenta de Expo y projectId

Tener cuenta de Expo **no obliga a compilar en la nube**. Solo registra el proyecto para que pueda
emitir tokens de notificación; el build sigue siendo local.

```bash
cd mobile
npx expo login          # o crear la cuenta si no hay
npx eas init
```

**Comprobar que funcionó:**

```bash
grep -A2 '"eas"' app.json     # tiene que aparecer projectId
```

Sin este paso no hay token, y sin token no hay notificación — es el corte principal descrito en §1.

### Paso 5 — Subir la credencial a Expo

```bash
npx eas credentials
```

Elegir **Android** → perfil `development` → **Google Service Account** → **FCM V1** → subir el
`.json` del paso 3.

### Paso 6 — Regenerar el proyecto nativo y compilar en local

`android/` está en `.gitignore` y se regenera desde `app.json`, así que los permisos nuevos
—`POST_NOTIFICATIONS` entre ellos— solo entran al hacer prebuild. Sin ese permiso, **Android 13+ no
muestra ninguna notificación aunque llegue**.

```bash
npx expo prebuild --clean --platform android
npx expo run:android
```

**Comprobar antes de compilar:**

```bash
grep POST_NOTIFICATIONS android/app/src/main/AndroidManifest.xml
ls android/app/google-services.json
```

Los dos tienen que existir. Nada de esto sube a ningún servidor.

### Paso 7 — Verificar de punta a punta

1. Abrir la app e iniciar sesión. Aceptar el permiso de notificaciones cuando lo pida.
2. Comprobar que el token quedó registrado:
   ```sql
   SELECT u.email, u.role, left(p.token, 30) AS token, p.created_at
     FROM push_tokens p JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at DESC;
   ```
   Si esa tabla sigue vacía, el problema está en los pasos 4 o 6, no en Firebase.
3. **Cerrar la app del todo** y apagar la pantalla.
4. Crear un mandado desde la otra cuenta. Debe sonar.

Si no suena, ahora el log del servidor lo dice: los tickets de Expo se leen desde este ciclo y
aparece `[Push] rechazado (...)` con el código del error.

## 4. Lo que arrastra este problema

**El código de confirmación del ciclo 35 depende de esto.** Cuando el cliente genera el código, el
servidor manda `notifyUser(..., { type: 'delivery_code' })` para avisar al repartidor. Esa push hoy
no sale de la puerta, así que el repartidor no se entera de que hay un código esperándolo —
funciona igual porque lo ve en la pantalla de entrega al intentar marcar entregado, pero se entera
tarde y sin contexto.

Verificado en el servidor: el flujo del código **funciona entero** de punta a punta. Lo único que
falla es el aviso.

## 5. El package se queda como está — decisión tomada

`app.json` sigue con `name: "Mandaditos"`, `slug: "mandaditos"` y package
`com.anonymous.mandaditos`, mientras el nombre comercial ya es **Tu Encargo Ya!**. Se decidió no
tocarlo para no frenar el piloto.

Lo que eso implica, para que no sorprenda después:

- **`google-services.json` queda atado a `com.anonymous.mandaditos`.** El día que se cambie el
  package hay que crear la app de Android otra vez en Firebase, bajar el archivo nuevo, volver a
  subir las credenciales y recompilar. Es rehacer los pasos 2, 3 y 4 de §3.
- **Con `com.anonymous.*` no se puede publicar en Google Play.** Sirve para el piloto con APK
  interno, no para la tienda.

Cuando toque el rebranding, el orden correcto es: decidir el package, cambiarlo en `app.json`,
rehacer Firebase y recién entonces compilar.

## 6. GPS en segundo plano — fuera de este build

`expo-task-manager` no se instaló: este build es solo para las push. El seguimiento sigue
congelándose cuando el repartidor pasa a segundo plano o navega en Google Maps (ciclo 25, fase 2),
y eso espera otro rebuild.
