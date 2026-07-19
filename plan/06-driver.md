# Ciclo 06 — Screens de Repartidor

**Depende de:** Ciclo 04 (auth funcional)
**Habilita:** Ciclo 07 (tracking), Ciclo 08 (offline), Ciclo 09 (pagos)

**Ref:** RF-06, RF-07, RF-08

## Tareas

### 6.1 DriverHomeScreen
- Dos modos de ver:
  - **Órdenes disponibles** (bolsa abierta, RF-07)
  - **Órdenes asignadas** (activas)
- Cada card muestra: dirección de compra, estimado, distancia desde el driver
- Botón "Aceptar" en órdenes disponibles
- Las órdenes asignadas tienen prioridad visual
- Estado online/offline toggle (RF-06)

### 6.2 ActiveDeliveryScreen (flujo completo RF-08)
- Steps con progreso visual:

```
[ASIGNADA] → [EN TIENDA] → [COMPRADO] → [EN TRANSITO] → [ENTREGADO]
```

- **Paso 1 — Asignada:**
  - Mapa con ruta a la tienda (pickup)
  - Botón "Llegué a la tienda"

- **Paso 2 — En tienda:**
  - Input para costo real del producto
  - Cámara para foto del ticket (receipt)
  - Botón "Producto comprado"

- **Paso 3 — En tránsito:**
  - Mapa con ruta al delivery
  - GPS tracking enviando coordenadas (vía WebSocket)
  - Botón "Entregado"

- **Paso 4 — Entregado:**
  - Resumen del mandado
  - Ganancias del viaje

### 6.3 EarningsScreen
- Ganancias del día / semana / mes
- Desglose: delivery fees, incentivos, comisiones
- Historial de viajes completados
- Botón "Retirar saldo" (Stripe payout)

### 6.4 DriverProfileScreen
- Datos personales
- Documentos de validación (upload placeholder)
- Calificaciones recibidas
- Estadísticas: viajes completados, rating promedio
- Toggle online/offline

### 6.5 Componentes compartidos
- **DeliveryStepIndicator** — progreso visual de pasos
- **OrderCard** — card de orden disponible/asignada
- **ReceiptCamera** — captura de foto de ticket
- **EarningsSummary** — resumen de ganancias
- **OnlineToggle** — switch online/offline con indicador visual

### Criterio de aceptación
- Ver órdenes disponibles cercanas
- Aceptar orden y seguir el flujo completo
- Subir foto de ticket
- Ver resumen de ganancias
- Toggle online/offline funcional

**[SKILL]:** react-native-expert, ui-design-system
