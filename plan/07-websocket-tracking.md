# Ciclo 07 — Tiempo Real (WebSocket + GPS Tracking)

**Depende de:** Ciclo 05 + Ciclo 06
**Ref:** RF-03 (seguimiento en mapa)

## Tareas

### 7.1 WebSocket Service (`src/services/websocket.ts`)
- Conexión vía `socket.io-client` o WebSocket nativo
- Reconexión automática con backoff exponencial
- Eventos a gestionar:

> Los nombres de eventos de este boceto no son los que se implementaron.
> Ver la sección "Implementación real" al final para el contrato vigente.

```typescript
// Driver → Backend (envía)
'gps:update' { driverId, latitude, longitude, timestamp }
'status:change' { deliveryId, newStatus }

// Backend → Cliente (recibe)
'driver:location' { driverId, latitude, longitude }
'delivery:status' { orderId, newStatus }
'driver:assigned' { orderId, driverId, driverInfo }
```

### 7.2 GPS Tracking en Driver (RF-08)
- En segundo plano mientras delivery está activo
- Enviar ubicación cada 5-10 segundos (no 1s — ahorra batería y datos)
- Al llegar a destino, seguir enviando hasta marcar entregado

### 7.3 Consumo del Cliente (RF-03)
- Cliente se suscribe a `driver:location` para su orden activa
- Actualizar pin del driver en el mapa en tiempo real
- Mostrar indicador de "conectado" vs "última ubicación conocida"

### 7.4 Reconexión y Estado
- Si el cliente se desconecta → al reconectar, recibe última ubicación
- Si el driver se desconecta → el cliente ve "Última actualización: X min"
- Timeout: si driver no envía GPS por >2 min, marcar como desconectado

### Criterio de aceptación
- Cliente ve movimiento del driver en mapa en tiempo real
- Driver envía GPS automáticamente durante delivery activo
- Reconexión automática sin perder el hilo
- Indicador de conexión visible

**[SKILL]:** react-native-expert

---

## Implementación real

Socket.IO 4.8.3 (`backend/src/ws/tracking.ts`), autenticado con el mismo JWT del
backend Express vía `socket.handshake.auth.token`. Un room por pedido
(`order:<orderId>`).

Ver también [`DEBUG_SOCKET_IO.md`](../DEBUG_SOCKET_IO.md) — la conexión desde
React Native requiere `react-native-url-polyfill` importado antes que cualquier
otro módulo en `App.tsx`, o `engine.io-client` falla al construir la URL y el
servidor no registra ningún intento.

### Contrato de eventos vigente

| Evento | Dirección | Payload |
|---|---|---|
| `client:subscribe` | cliente → server | `{ orderId }` — hace `socket.join('order:<id>')` |
| `driver:gps` | driver → server | `{ latitude, longitude, orderId? }` |
| `driver:status` | driver → server | `{ orderId, status }` — status es **DeliveryStatus** |
| `driver:location` | server → room | `{ driverId, latitude, longitude, orderId, timestamp }` |
| `order:status` | server → room | `{ orderId, status, timestamp }` |

Sin `orderId`, `driver:gps` hace broadcast en vez de emitir al room.

### Mapeo DeliveryStatus → OrderStatus

El repartidor emite su `DeliveryStatus`, pero el pedido se persiste con
`OrderStatus`. El cliente aplica el mismo mapeo que
`PUT /orders/:id/delivery-status`:

| DeliveryStatus (socket) | OrderStatus (pedido) |
|---|---|
| `ASSIGNED` | `ASSIGNED` |
| `ARRIVED_TO_STORE` | `PURCHASING` |
| `IN_TRANSIT` | `IN_TRANSIT` |
| `DELIVERED` | `DELIVERED` |

Está en `DELIVERY_TO_ORDER_STATUS` (`mobile/src/hooks/useClientTracking.ts`). Sin
ese mapeo `STATUS_ORDER['ARRIVED_TO_STORE']` da `undefined` y la barra de
progreso se rompe.

El evento actualiza el store con `applyRemoteStatus(orderId, status)` — muta solo
el estado local, sin repetir la llamada HTTP, y así el cambio también se ve en
"Mis Mandados".

### Última posición conocida (7.4)

El socket solo transporta posiciones nuevas, así que al abrir el seguimiento el
cliente siembra el pin con `GET /gps/track/:driverId` y calcula el
`lastUpdateAgo` real desde `updatedAt`. Si ya llegó algo por socket, no lo pisa.
Si el repartidor no tiene registro previo, el mapa espera al socket.

### Volumen de escrituras de GPS

`watchPositionAsync` dispara por tiempo (7s) **o por distancia (10 m)**, lo que
ocurra primero — en moto eso puede ser más de una vez por segundo. La versión
inicial escribía en la DB en cada tick:

| Escritura | Antes | Ahora |
|---|---|---|
| `driver_gps_track` (UPDATE) | ~50/min · `POST /gps/online` por tick | 4/min · en el socket, throttle 15 s |
| `driver_gps_history` (INSERT) | ~50/min | 2/min · throttle 30 s |
| Requests HTTP por tick | 2 | 0–1 |

Por qué importaba: cada UPDATE sobre la misma fila crea una versión nueva (MVCC),
así que ~50/min por repartidor inflaba tabla y WAL y presionaba un pool de 10
conexiones (default de `pg`, sin `max`) contra el session pooler de Supabase.

La persistencia se movió al handler del socket (la conexión ya está abierta, sin
handshake HTTP por tick) con un `Map<driverId, timestamp>` en memoria que se
limpia en `disconnect`. El `DO UPDATE` no toca `is_online`: ese flag lo controla
solo el toggle explícito de `POST /gps/online`.

El tiempo real no pasa por la DB — 15 s de desactualización solo afectan a quien
abre el seguimiento justo en ese momento, y la semilla cubre ese caso.

### Pendiente conocido

`driver/HomeScreen.tsx` llama `POST /gps/online` con coordenadas hardcodeadas de
Piura (`-5.1941, -80.6327`) al togglear disponible. No rompe nada funcional
(`/orders/available` y la notificación a repartidores solo miran `is_online`, y
el socket sobreescribe la posición real en cuanto hay entrega activa), pero deja
un dato falso mientras el repartidor está disponible sin pedido asignado.
Arreglarlo implica pedir la posición con `expo-location` al togglear.
