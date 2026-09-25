# Ciclo 75 — Sonidos propios: notificación y cobro

Dos sonidos de la marca: uno para las notificaciones push y otro para el momento en que un cobro se
confirma en courier. Los dos llegaron como `.mp3`; solo uno se quedó así, y el motivo importa.

| Sonido | Formato | Quién lo reproduce | Archivo |
|---|---|---|---|
| Notificación | `.wav` | El sistema operativo | `mobile/assets/sounds/notificacion_mandaditos.wav` |
| Cobro confirmado | `.mp3` | La app, con `expo-audio` | `mobile/src/assets/PagosMandaditos.mp3` |

## Por qué el de notificación se convirtió a wav

Porque no lo reproduce la app: lo reproduce el sistema, y ahí el formato no se negocia.

- **iOS** no acepta mp3 en `UNNotificationSound`. No falla con un error: ignora el archivo y suena el
  tono de sistema, que es la peor forma de enterarse.
- Los docs de Expo 56 lo dicen para el plugin: `"(.wav recommended)"`.

La conversión, para poder repetirla:

```bash
ffmpeg -i assets/sounds/notificacion_mandaditos.mp3 \
  -acodec pcm_s16le -ar 44100 -ac 1 \
  assets/sounds/notificacion_mandaditos.wav
```

Mono a propósito: el parlante del teléfono es mono, y estéreo duplicaba el peso (433 KB contra 216 KB)
sin diferencia audible. El mp3 original queda al lado como fuente.

El nombre es minúsculas con guión bajo porque el plugin lo copia a `res/raw` de Android, donde un
nombre con mayúsculas rompe la compilación.

## El canal de Android tuvo que cambiar de id

Android **no deja ponerle sonido a un canal que ya existe**: *"after a channel has been created, you
can modify only its name and description"*. Borrarlo y recrearlo con el mismo id tampoco sirve —el
sistema le devuelve la configuración vieja—. La única salida es un id nuevo.

Así que el canal pasó de `default` a **`mandaditos`**, y el viejo se borra al crear el nuevo: si
queda, el usuario ve dos entradas en los ajustes de notificaciones del sistema y una ya no recibe
nada.

### El orden de despliegue no es opcional

> Un push con un `channelId` que el dispositivo no tiene **no se muestra en absoluto**. No suena
> distinto: no aparece.

O sea: **primero la build de la app que crea el canal, después el backend**. Al revés, todas las
notificaciones desaparecen sin un solo error en los logs.

Por eso el backend lee los dos valores del entorno, y se puede retroceder sin recompilar:

```env
PUSH_SOUND=notificacion_mandaditos.wav
PUSH_CHANNEL_ID=mandaditos   # "default" para volver al comportamiento anterior
```

### El canal ya no depende del token

Antes el canal se creaba dentro del `try` que pide el token de push, después de
`getExpoPushTokenAsync`. Con el canal `default` eso era tolerable: si el token fallaba, el canal no
existía y Android usaba el suyo. Ahora un canal ausente significa **silencio total**, así que la
creación se movió a `asegurarCanal()`, que corre antes de pedir el token y traga sus propios errores.

## El sonido del cobro

Suena en `OrderSuccessScreen`, no en el checkout: `navigation.replace` desmonta el checkout en el
mismo instante y `useAudioPlayer` libera el reproductor con la pantalla —el sonido se cortaba a la
mitad—.

Las dos rutas terminan en esa pantalla, y solo una es un cobro:

| Camino | `pagado` | Suena |
|---|---|---|
| Culqi confirma el cargo | `true` | sí |
| El pedido ya venía pagado | `true` | sí |
| El usuario cierra la pasarela sin pagar | `false` | no |

`playsInSilentMode: true`, con el mismo criterio con el que las notificaciones de mandado van con
prioridad alta: la confirmación de que el dinero salió tiene que llegar. El volumen del sistema sigue
mandando.

**Sin el config plugin de `expo-audio` a propósito.** Su `recordAudioAndroid` viene en `true` y
agregaría `RECORD_AUDIO`: un permiso de micrófono que no usamos, que habría que declarar en el
formulario de Seguridad de los Datos y que Play mira con lupa. Para reproducir no hace falta; el
manifest del módulo solo pide `MODIFY_AUDIO_SETTINGS`.

## Verificación

Hecha con `expo prebuild` en las dos plataformas:

```bash
cd mobile && npx expo prebuild --platform android --no-install
ls android/app/src/main/res/raw/
#   notificacion_mandaditos.wav
grep default_notification_channel_id android/app/src/main/AndroidManifest.xml
#   android:value="mandaditos"

npx expo prebuild --platform ios --no-install
find ios -name "*.wav"
#   ios/Mandaditos/notificacion_mandaditos.wav
```

`RECORD_AUDIO` aparece en el manifest generado, pero **ya estaba**: lo agrega el plugin de
`expo-image-picker` para la captura de video. No lo trajo `expo-audio`.

`npx tsc --noEmit` limpio en `mobile` y `backend`.

## Pendiente de probar en dispositivo

Nada de esto se puede verificar en un emulador sin salir a un push real:

- Que el sonido suene en un push de verdad, con la app cerrada.
- Que el canal viejo desaparezca de los ajustes del sistema tras actualizar.
- Que el cobro suene con el teléfono en silencio.

## De paso

Los textos de permiso de `expo-image-picker` en `app.json` todavía dicen **"Tu Encargo Ya"**, que es
un nombre anterior del producto. Es lo que lee el usuario en el diálogo de permisos del sistema. No
se tocó en este ciclo.
