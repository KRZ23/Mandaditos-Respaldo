# Ciclo 07 — Tiempo Real (WebSocket + GPS Tracking)

**Depende de:** Ciclo 05 + Ciclo 06
**Ref:** RF-03 (seguimiento en mapa)

## Tareas

### 7.1 WebSocket Service (`src/services/websocket.ts`)
- Conexión vía `socket.io-client` o WebSocket nativo
- Reconexión automática con backoff exponencial
- Eventos a gestionar:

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
