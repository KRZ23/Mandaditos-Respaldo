# Ciclo 05 — Screens de Cliente

**Depende de:** Ciclo 04 (auth funcional)
**Habilita:** Ciclo 07 (tracking), Ciclo 09 (pagos)

**Ref:** RF-02, RF-03, RF-04, RF-05

## Tareas

### 5.1 ClientHomeScreen
- Lista de órdenes activas del cliente
- Estado visual de cada orden (PENDING, IN_TRANSIT, DELIVERED, etc.)
- Pull-to-refresh
- Botón flotante "Nuevo Mandado" → navega a CreateErrand
- Card con resumen: destino, repartidor asignado, estado, monto

### 5.2 CreateErrandScreen
- Formulario:
  - Descripción del producto a comprar
  - Dirección de compra (pickup) con autocompletado de Google Places
  - Dirección de entrega (delivery) con autocompletado
  - Presupuesto estimado (input numérico, máximo 100 PEN)
- Preview en mapa de las 2 ubicaciones
- Botón "Solicitar Mandado" → llama a `orderStore.createOrder()`
- Confirmación y redirección a TrackingScreen

### 5.3 TrackingScreen
- Mapa con:
  - Pin de pickup (ámbar #FFB020)
  - Pin de delivery (teal #00BFA6)
  - Pin del repartidor en tiempo real (coral #FF6B40)
  - Ruta calculada entre origen y destino
- Barra de estado del pedido (PENDING → ASSIGNED → IN_TRANSIT → DELIVERED)
- Info del repartidor (nombre, foto, vehículo)
- Botón "Confirmar Recibido" cuando el estado es DELIVERED
  - Al confirmar → gatilla captura de Stripe (RF-04)

### 5.4 ClientProfileScreen
- Datos personales (nombre, email, teléfono)
- Historial de mandados completados
- Calificaciones dadas a repartidores
- Botón de cerrar sesión

### 5.5 Componentes compartidos
- **OrderStatusBadge** — badge con color según estado
- **MapPreview** — mapa embebido con 2 puntos
- **AutocompleteInput** — input con Google Places autocomplete
- **DriverInfoCard** — card con info del repartidor
- **EmptyState** — estado vacío para listas

### Criterio de aceptación
- Flujo completo: crear mandado → ver en mapa → tracking → confirmar entrega
- Autocompletado de direcciones funcional
- Mapa muestra pines con colores de la paleta
- Pull-to-refresh en home

**[SKILL]:** react-native-expert, ui-design-system
