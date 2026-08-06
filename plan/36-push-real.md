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

## 3. Lo que falta hacer, y que no puedo hacer yo

Requiere tus cuentas. En orden:

**1. Crear el proyecto en EAS**

```bash
npm install -g eas-cli
cd mobile
eas login
eas init
```

`eas init` escribe `extra.eas.projectId` en `app.json`. **Ese es el paso que destraba todo lo
demás.**

**2. Crear el proyecto en Firebase y bajar el archivo**

- Consola de Firebase, proyecto nuevo.
- Agregar app Android con el package exacto: **`com.anonymous.mandaditos`** (está en `app.json`; si
  se cambia por el rebranding, tiene que cambiarse en los dos sitios a la vez).
- Descargar `google-services.json` y ponerlo en `mobile/google-services.json`.

**3. Subir las credenciales FCM V1 a EAS**

En la consola de Firebase, *Configuración del proyecto → Cuentas de servicio → Generar nueva clave
privada*. Eso baja un `.json`. Luego:

```bash
eas credentials
# Android → production/development → Google Service Account → FCM V1
```

Sin este paso, Expo tiene el token pero no puede entregarle a Android.

**4. Recompilar el dev-client**

```bash
eas build --profile development --platform android
```

Instalar el APK. **Las notificaciones no funcionan en Expo Go** ni en un dev-client compilado antes
de tener las credenciales.

**5. Probar**

Con la app cerrada del todo y la pantalla apagada, crear un mandado desde otra cuenta. Debe sonar.
Si no suena, el log del servidor ahora sí dice por qué.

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
