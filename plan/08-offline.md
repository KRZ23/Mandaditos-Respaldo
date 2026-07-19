# Ciclo 08 — Modo Offline (Hive)

**Depende de:** Ciclo 06 (driver funcional)
**Ref:** RF-09 — Funcionamiento offline

## Tareas

### 8.1 Detección de conectividad
- `@react-native-community/netinfo` listener global
- Estado disponible desde cualquier screen vía hook/context
- Indicador visual en header cuando está offline

### 8.2 Buffer local con Hive
- Inicializar Hive al arrancar la app
- Tipos de datos a cachear:

```typescript
interface OfflineEvent {
  id: string
  type: 'GPS_COORDINATE' | 'STATUS_CHANGE' | 'RECEIPT_UPLOAD'
  payload: Record<string, unknown>
  createdAt: string
  synced: boolean
}
```

- Cola FIFO de eventos pendientes de sincronizar
- Capacidad: mantener últimos 1000 eventos como máximo

### 8.3 Sincronización al reconectar
- Listener de `NetInfo` detecta cambio a online
- 1. Enviar coordenadas GPS históricas en batch vía WebSocket
- 2. Enviar cambios de estado pendientes vía HTTP
- 3. Reintentos exponenciales: 1s → 2s → 4s → 8s → max 30s
- 4. Control de idempotencia (cada evento tiene `id` único)
- 5. Marcar eventos como `synced: true` al confirmar

### 8.4 UI de estado offline
- Banner "Sin conexión — los datos se sincronizarán automáticamente"
- Indicador en DeliveryStepIndicator cuando está offline
- Los botones de cambio de estado funcionan igual (van a cola local)

### Criterio de aceptación
- Sin internet → cambios de estado se guardan localmente
- Al recuperar conexión → datos se sincronizan automáticamente
- Sin pérdida de datos en la sincronización
- Banner offline visible para el driver

**[SKILL]:** react-native-expert
