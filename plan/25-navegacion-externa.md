# Ciclo 25 — Navegar en Google Maps sin que el cliente pierda de vista al repartidor

**Depende de:** Ciclo 20 (frescura del GPS), Ciclo 24 (barrido de presencia)

> **ESTADO: FASES 1 Y 3 IMPLEMENTADAS.** La fase 2 espera al próximo build del dev-client.

## Motivo

El mapa de la entrega dibuja el recorrido, pero no da indicaciones paso a paso. El repartidor
terminaba copiando la dirección a mano en Google Maps.

El botón es la parte fácil. Lo que había que resolver es qué pasa con el seguimiento **mientras** el
repartidor está en el navegador:

- El socket **no** es el problema: `socket.io-client` reconecta solo (backoff 1s→10s, intentos
  infinitos), y quien difunde la posición al cliente es el servidor — al repartidor solo le hace
  falta que el dato llegue de alguna forma.
- El GPS **sí**: `watchPositionAsync` es de primer plano. App en segundo plano, cero posiciones
  nuevas, y a los cinco minutos el barrido de presencia lo saca de línea.

O sea, el cliente veía el punto congelado justo en el tramo en que más mira el mapa.

---

## Fase 1 — El botón *(hecho)*

`utils/externalNavigation.ts`. El destino sale de `headingToPickup`: al encargo si todavía no lo
recogió, al destino una vez que salió con él.

```ts
// Android: entra directo al modo navegación, sin pantalla intermedia
const turnByTurn = `google.navigation:q=${latitude},${longitude}&mode=d`
// Universal: iOS, o Android sin Google Maps instalado
const universal = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`
```

Se oculta con la entrega terminada.

## Fase 3 — Que el reporte HTTP sirva de algo *(hecho)*

`POST /orders/:id/driver-location` solo insertaba en `driver_gps_history`. Una posición mandada por
HTTP no llegaba al cliente **ni contaba como reporte**, así que ni siquiera evitaba que el barrido lo
apagara. Ahora hace lo mismo que `driver:gps` por socket: historial, upsert en `driver_gps_track` y
`driver:location` a la room del pedido.

Con eso pasa a exigir **ser el repartidor asignado**. Antes bastaba `requireAuth` porque solo escribía
el historial propio; al emitir a la room del pedido, sin comprobarlo cualquiera podría mandarle al
cliente la posición que se le antoje sobre un mandado ajeno.

Además, `useDriverGps` reporta al instante al volver la app a primer plano, en vez de esperar a
recorrer otros `GPS_DISTANCE_M`.

Esto ya reduce el hueco: el cliente ve un salto en cuanto el repartidor vuelve a la app.

---

## Fase 2 — GPS en segundo plano *(pendiente del build)*

Lo que falta para que no haya hueco ninguno.

- `expo-task-manager` + `Location.startLocationUpdatesAsync(TASK, { accuracy, distanceInterval,
  foregroundService: { notificationTitle, notificationBody } })`, arrancado al aceptar la entrega y
  parado al completarla.
- El task corre en un contexto headless: **no comparte el socket de React**, así que reporta por HTTP
  contra el endpoint de la fase 3. Por eso esa fase iba primero.
- `app.json`: `["expo-location", { ..., isAndroidForegroundServiceEnabled: true }]`.

**Por qué no hace falta `ACCESS_BACKGROUND_LOCATION`:** en Android, un foreground service de tipo
location iniciado **con la app en pantalla** sigue recibiendo ubicaciones al pasar a segundo plano con
el permiso normal de "mientras se usa la app". El repartidor abre Maps desde la pantalla de entrega,
que es exactamente ese caso. Pedir "Permitir siempre" dispararía el formulario de declaración de
Google Play con vídeo de demostración, y no lo necesitamos.

El precio es una notificación persistente mientras dura la entrega — que en una app de reparto no
está de más: le recuerda que está trabajando y le da un camino de vuelta.

**En iOS hay que comprobarlo en dispositivo.** El comportamiento con "When In Use" más modo background
depende del indicador azul activo, y no está verificado.

### Bloqueo

Dependencia nueva y cambios en `app.json` ⇒ **rebuild del dev-client**. Añadir `expo-task-manager` sin
recompilar rompe la app: el módulo nativo no existe en el binario actual. Va junto con los ciclos 11,
14 y 16, que esperan por lo mismo.
