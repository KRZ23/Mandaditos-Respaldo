# Ciclo 10 — Push Notifications (FCM)

**Depende de:** Ciclo 07 (WebSocket funcional)
**Ref:** AGENTS.md — Firebase Cloud Messaging

## Tareas

### 10.1 Configurar FCM en Expo
- Instalar `expo-notifications` y `expo-device`
- Solicitar permiso de notificaciones al usuario
- Obtener token de dispositivo push

### 10.2 Registrar token en backend
- Al iniciar sesión, enviar `pushToken` al backend
- Backend asocia token al usuario para enviar notificaciones dirigidas

### 10.3 Tipos de notificaciones

**Para Cliente:**
- "Tu repartidor está en camino"
- "Tu pedido ha sido entregado — confírmalo"
- "El repartidor no pudo completar el pedido"

**Para Driver:**
- "Nuevo pedido disponible cerca de ti" (con datos rápidos)
- "El cliente ha cancelado el pedido"
- "Pago recibido — $XX acreditados a tu cuenta"

### 10.4 Manejo de notificaciones en app
- Al tocar notificación → navegar a la screen correspondiente
- Si la app está en foreground → mostrar banner in-app
- Si la app está en background → notification tray standard

### 10.5 Local notifications
- Cuando el driver está offline y vuelve a conexión (via Hive sync)
- Notificación local: "Tus datos se han sincronizado correctamente"

### Criterio de aceptación
- Notificaciones push llegan al dispositivo
- Al tocar notificación, navega a la screen correcta
- Permisos solicitados correctamente
- Token se registra al iniciar sesión

**[SKILL]:** react-native-expert
