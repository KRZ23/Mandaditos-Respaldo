# Ciclo 36 — Que la notificación suene con la pantalla apagada

**Depende de:** Ciclo 12 (push), Ciclo 32 (avisos in-app), Ciclo 35 (código de entrega)

> **ESTADO: FUNCIONANDO.** Verificado el 6 de agosto de 2026 con la app cerrada y la pantalla
> apagada: la notificación llega al teléfono.
>
> La cadena completa es `backend → Expo Push Service → FCM → Android`, y los recibos de Expo
> confirman `ENTREGADO a FCM`. Queda cerrado el corte que venía desde el ciclo 12.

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

## 3. Configuración — hecha

**Por qué Firebase si el proyecto usa Supabase:** son cosas distintas y no se solapan. Supabase
sigue siendo la base de datos, la autenticación y el almacenamiento. De Firebase se usa **solo Cloud
Messaging (FCM)**, que es el único canal por el que Google entrega notificaciones a un Android — con
la pantalla apagada la app está congelada por Doze y el único proceso despierto es Google Play
Services. Ni Firestore, ni Firebase Auth, ni Storage.

Se descartó explícitamente migrar a Firebase como backend: habría reemplazado Express, Supabase y el
modelo estrella del informe, y obligado a rehacer ofertas, geocerca, código de entrega y chat E2EE.

### Lo que quedó configurado

> **Cambió en el ciclo 47.** Al pasar el identificador a `pe.mandaditos.app` se
> registró la app en un proyecto nuevo:
>
> | Pieza | Valor vigente |
> |---|---|
> | Proyecto Firebase | `mandaditos-pe` (302642669269) |
> | App Android | `1:302642669269:android:8ed9e08ea27d76eb0de45c`, package `pe.mandaditos.app` |
> | Credencial de envío | Service Account `firebase-adminsdk-fbsvc@mandaditos-pe.iam.gserviceaccount.com`, asignada como FCM V1 a `pe.mandaditos.app` **y** a `com.anonymous.mandaditos` |
>
> **EAS guarda las credenciales por identificador de aplicación.** Subir la
> clave crea la entrada del identificador con el que se sube; la del otro hay
> que crearla aparte reutilizando la misma Service Account. Olvidarlo da el
> fallo más difícil de diagnosticar: `/push/register` responde 200, el token se
> guarda y no llega ninguna notificación.
>
> La tabla de abajo es el estado anterior, se conserva por el histórico.

| Pieza | Valor |
|---|---|
| Proyecto Firebase | `tuencargoya` (número 37459208076) |
| App Android | `1:37459208076:android:3dcb4a75a5d406154dd8a9`, package `com.anonymous.mandaditos` |
| `google-services.json` | En `mobile/`, ignorado por git, copiado a `android/app/` por el prebuild |
| Proyecto EAS | `@krz23/mandaditos`, `projectId` `302e2516-c8a7-449f-a95f-641852acb590` |
| Credencial de envío | Google Service Account Key para **FCM V1**, cuenta `firebase-adminsdk-fbsvc@tuencargoya.iam.gserviceaccount.com` |

### Cómo se hizo, por si hay que repetirlo

```bash
# 1. Registrar la app Android en el proyecto de Firebase que ya existía
firebase apps:create android "Tu Encargo Ya" \
  --package-name com.anonymous.mandaditos --project tuencargoya

# 2. Bajar la configuración del cliente
firebase apps:sdkconfig ANDROID <appId> --project tuencargoya --out google-services.json

# 3. Regenerar el proyecto nativo (android/ está en .gitignore y sale de app.json)
npx expo prebuild --clean --platform android

# 4. Crear el proyecto en EAS y obtener el projectId
EXPO_TOKEN=$(cat ~/.expo-token) npx eas-cli init --non-interactive --force

# 5. Subir la clave de servicio (interactivo)
EXPO_TOKEN=$(cat ~/.expo-token) npx eas-cli credentials
#   Android → development → Google Service Account
#   → Manage your Google Service Account Key for Push Notifications (FCM V1)
#   → Set up a Google Service Account Key
```

### Cuatro tropiezos que costaron tiempo

1. **`firebase-tools` no genera claves de cuenta de servicio.** Eso es de Google Cloud IAM. Se hace
   en la consola (*Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada*)
   o con `gcloud iam service-accounts keys create`, que exige instalar el SDK de Google Cloud.

2. **`google-services.json` NO es la clave de servicio.** Son dos archivos distintos y el menú los
   pide en momentos parecidos. El bueno empieza con `"type": "service_account"` y trae
   `"private_key"`; el otro empieza con `"project_info"`. Expo rechaza el equivocado con un mensaje
   claro, por suerte.

3. **"Push Notifications (Legacy)" no sirve.** Google apagó la API antigua de FCM en 2024. La opción
   correcta del menú es **Google Service Account → FCM V1**.

4. **La sección de credenciales no aparece en la web** hasta que existe un *Application Identifier*
   en EAS, y eso solo se crea al compilar con EAS o al pasar por `eas credentials`. Con build local
   hay que ir por la CLI.

### Cómo probarlo sin tocar la app

```bash
npx tsx scripts/probar-push.ts <correo> ["Título"] ["Cuerpo"]
```

Manda por el mismo camino que la app en producción y consulta los **recibos**, no solo los tickets:
el ticket dice que Expo aceptó el mensaje, el recibo dice si FCM llegó a entregarlo — que es la
pregunta real cuando no llega nada. Traduce `MismatchSenderId` (el `google-services.json` y las
credenciales son de proyectos distintos), `DeviceNotRegistered` y `MessageRateExceeded`.

Si el recibo dice `ENTREGADO a FCM` y aun así no suena, el problema ya no es del código: es la
optimización de batería del fabricante (Xiaomi, Huawei y Samsung son los habituales) o el canal de
notificación silenciado en los ajustes del teléfono.

### Comprobar el registro del token

```sql
SELECT u.email, u.role, left(p.token, 30) AS token, p.created_at
  FROM push_tokens p JOIN users u ON u.id = p.user_id
 ORDER BY p.created_at DESC;
```

Si esa tabla sigue vacía, el problema está en la app o en el `projectId`, no en Firebase. Si tiene
token pero no suena, ahí sí mirar el log del servidor: los tickets de Expo se leen desde este ciclo
y aparece `[Push] rechazado (...)` con el código del error.

**El backend tiene que estar corriendo** y el teléfono tiene que alcanzar `EXPO_PUBLIC_API_URL` —
hoy apunta a una IP de la red local, así que el teléfono debe estar en la misma WiFi, o hay que usar
el túnel de ngrok y recompilar (ese valor queda horneado en el build).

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

---

## 7. iOS — no está hecho, y cuesta dinero

**Firebase no interviene en iOS.** Expo habla directo con APNs, el servicio de Apple, así que el
proyecto `tuencargoya` no se toca.

El requisito duro es el **Apple Developer Program: 99 USD al año**. Sin eso no hay notificaciones en
iPhone ni siquiera para pruebas — Apple no emite certificados de APNs a cuentas gratuitas, y no hay
forma de rodearlo.

Si algún día se hace:

1. Inscribirse en el Apple Developer Program.
2. Crear una **APNs Key** en *Certificates, Identifiers & Profiles → Keys*, marcando *Apple Push
   Notifications service*. Baja un `.p8` que **solo se puede descargar una vez**; anotar el Key ID y
   el Team ID.
3. `eas credentials` → iOS → *Push Notifications: Manage your Apple Push Notifications Key* → subir
   el `.p8`.
4. **Compilar para iOS exige macOS.** Desde Linux la única vía es EAS Build, que usa máquinas Mac en
   la nube. Para instalar: registrar el UDID de cada iPhone de prueba, o TestFlight.

El código no cambia: `expo-notifications` y `notifyUser()` sirven para las dos plataformas, y el
`interruptionLevel: 'time-sensitive'` que se añadió ya está pensado para iOS.

**Criterio:** para un piloto de un mes en Paita, los 99 USD/año compran una plataforma sin usuarios
todavía. Android alcanza para empezar.

---

## 8. Cambiar el package — qué arrastra

Hoy es `com.anonymous.mandaditos` en Android y en el `bundleIdentifier` de iOS, con el nombre
comercial ya en Tu Encargo Ya!. Cambiarlo son tres líneas de `app.json`, pero mueve cinco cosas:

| Qué | Por qué |
|---|---|
| Firebase | `google-services.json` está atado al package: hay que registrar **otra app Android** en el mismo proyecto y bajar el JSON nuevo. No hace falta proyecto nuevo |
| Credenciales de Expo | La clave FCM está asignada al identificador viejo. Aparece uno nuevo y hay que reasignarla — mismo archivo, solo volver a elegirlo |
| Proyecto nativo | `npx expo prebuild --clean` lo regenera |
| La app instalada | Android la trata como otra app: se instala al lado, hay que desinstalar la vieja a mano |
| Datos del teléfono | Se pierden sesión, borrador y preferencias locales. Todos vuelven a iniciar sesión |

Los tokens push viejos quedan huérfanos, pero se limpian solos con el borrado por
`DeviceNotRegistered`.

**El momento barato es antes de publicar en Play Store.** Después, el package queda congelado: Google
no permite cambiarlo, y hacerlo significaría una app nueva sin las reseñas ni los usuarios de la
anterior. Y `com.anonymous.*` no se puede publicar, así que el cambio tendrá que ocurrir igual antes
de la tienda.
