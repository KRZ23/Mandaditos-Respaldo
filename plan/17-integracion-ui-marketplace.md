# Plan: Módulo Courier Integrado en Mandaditos-SAC

**Fecha:** 2026-08-22
**Objetivo:** Integrar Mandaditos Courier (marketplace de comida) como módulo dentro de Mandaditos-SAC

## Arquitectura: Dos módulos, una app

```
┌─────────────────────────────────────────────────────────────────┐
│                      Mandaditos-SAC                             │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │              Selector de Módulo                          │   │
│  │  ┌─────────────────┐    ┌─────────────────┐             │   │
│  │  │  🛵 Mandados    │    │  🛒 Courier     │             │   │
│  │  │  Genéricos      │    │  Comida/Tiendas │             │   │
│  │  └─────────────────┘    └─────────────────┘             │   │
│  └─────────────────────────────────────────────────────────┘   │
│                              │                                  │
│              ┌───────────────┴───────────────┐                 │
│              ▼                               ▼                 │
│  ┌───────────────────────┐    ┌───────────────────────┐       │
│  │    MÓDULO MANDADOS    │    │   MÓDULO COURIER      │       │
│  │                       │    │                       │       │
│  │  • HomeScreen (mapa)  │    │  • HomeScreen (grid)  │       │
│  │  • Wizard de pedido   │    │  • Categorías         │       │
│  │  • Búsqueda repartidor│    │  • Comercios          │       │
│  │  • Tracking en vivo   │    │  • Productos          │       │
│  │  • Chat E2EE          │    │  • Carrito            │       │
│  │  • Relevo/custodia    │    │  • Checkout           │       │
│  │                       │    │  • Tracking           │       │
│  └───────────────────────┘    └───────────────────────┘       │
│              │                               │                 │
│              └───────────────┬───────────────┘                 │
│                              ▼                                  │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                 INFRAESTRUCTURA COMPARTIDA               │   │
│  │                                                          │   │
│  │  Auth (login/register/JWT)                               │   │
│  │  Pagos (Culqi: tarjeta, Yape, Plin)                     │   │
│  │  Notificaciones (push, in-app)                           │   │
│  │  Chat (E2EE, sockets)                                    │   │
│  │  Perfil de usuario                                       │   │
│  │  Repartidor (GPS, ofertas, entregas)                     │   │
│  │  Admin panel                                             │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Flujo del Usuario

### Opción 1: Selector al inicio

```
App opens
    │
    ▼
┌─────────────────────────┐
│  ¿Qué necesitas hoy?   │
│                         │
│  ┌───────────────────┐  │
│  │  🛵 Mandado       │  │  → Wizard de pedido
│  │  Recojo y entrego │  │     (flujo actual)
│  └───────────────────┘  │
│                         │
│  ┌───────────────────┐  │
│  │  🛒 Pedir comida  │  │  → Categorías → Comercio
│  │  Restaurantes,    │  │     → Producto → Carrito
│  │  tiendas, etc.    │  │     → Checkout → Pago
│  └───────────────────┘  │
│                         │
│  ┌───────────────────┐  │
│  │  📦 Courier       │  │  → Envío de paquetes
│  │  Envío urgente    │  │     (similar a mandado
│  └───────────────────┘  │      pero simplificado)
└─────────────────────────┘
```

### Opción 2: Tabs en el HomeScreen

```
┌─────────────────────────────────────────────────────────┐
│  HomeScreen                                              │
│                                                         │
│  ┌───────────────────────────────────────────────────┐ │
│  │  [Mandados]  [Courier]  [Mis Pedidos]  [Perfil]  │ │  ← Tabs
│  └───────────────────────────────────────────────────┘ │
│                                                         │
│  ┌───────────────────────────────────────────────────┐ │
│  │                                                   │ │
│  │  Contenido del tab seleccionado:                  │ │
│  │                                                   │ │
│  │  Mandados → Mapa + Wizard                         │ │
│  │  Courier  → Grid de categorías + comercios        │ │
│  │  Pedidos  → Lista de pedidos activos              │ │
│  │  Perfil   → Datos del usuario                     │ │
│  │                                                   │ │
│  └───────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

## Decisiones de Implementación

### Recomendación: Opción 1 (Selector)

**Por qué:**
- Más claro para el usuario
- No sobrecarga el HomeScreen
- Permite flujos completamente distintos
- Más fácil de mantener

### Estructura de Navegación Propuesta

```
RootNavigator
├── AuthStack (login, register, forgot/reset)
├── ModuleSelector (nueva pantalla)
│   ├── MandadosModule
│   │   ├── HomeScreen (mapa + wizard)
│   │   ├── TrackingScreen
│   │   └── MyErrandsScreen
│   └── CourierModule
│       ├── HomeScreen (grid categorías)
│       ├── CategoryScreen
│       ├── MerchantScreen
│       ├── ProductScreen
│       ├── CartScreen
│       └── CheckoutScreen
├── ProfileScreen (compartido)
├── ChatScreen (compartido)
└── AdminTabs (compartido)
```

## Pantallas a Crear

### Nuevas (Courier)

| # | Pantalla | Ruta | Descripción |
|---|----------|------|-------------|
| 1 | `ModuleSelectorScreen` | `/` (después de login) | Elige módulo: Mandados o Courier |
| 2 | `CourierHomeScreen` | `/courier` | Grid de categorías + destacados + cercanos |
| 3 | `CategoryScreen` | `/courier/categorias/:type` | Lista de comercios por categoría |
| 4 | `MerchantScreen` | `/courier/merchants/:id` | Detalle del comercio + catálogo |
| 5 | `ProductScreen` | `/courier/products/:id` | Detalle de producto + opciones |
| 6 | `CartScreen` | `/courier/cart` | Carrito de compras |
| 7 | `CheckoutScreen` | `/courier/checkout` | Checkout: dirección, método y cobro con Culqi (ciclo 45) |
| 8 | `OrderSuccessScreen` | `/courier/orders/success` | Confirmación de pedido |

### Compartidas (ya existen)

| Pantalla | Uso |
|----------|-----|
| `ProfileScreen` | Perfil del usuario |
| `ChatScreen` | Chat con repartidor/comercio |
| `TrackingScreen` | Seguimiento de pedido |

> El cobro **no** es una pantalla compartida: vive dentro de `CheckoutScreen`,
> con el componente `CulqiPayment`. La antigua `PaymentScreen` del módulo de
> mandados se eliminó en el ciclo 45 — los mandados se pagan fuera de la app.

## Componentes Courier (reutilizados de MandaditosGo)

| Componente | Descripción | Claymorphism |
|-----------|-------------|--------------|
| `CategoryGrid` | Grid 2x2 de categorías | ✅ Adaptar |
| `PromoCarousel` | Carrusel de promos | ✅ Adaptar |
| `FeaturedCommerceList` | Lista horizontal destacados | ✅ Adaptar |
| `NearbyCommerceList` | Lista vertical cercanos | ✅ Adaptar |
| `MerchantCard` | Card de comercio | ✅ Adaptar |
| `ProductCard` | Fila horizontal producto | ✅ Adaptar |
| `FilterChips` | Chips de filtro | ✅ Adaptar |
| `StatusBadge` | Badge Abierto/Cerrado | ✅ Adaptar |
| `ContextualCartBar` | Barra flotante carrito | ✅ Adaptar |
| `CartStepper` | Stepper de cantidad | ✅ Adaptar |

## Adaptación de Diseño

### MandaditosGo → Mandaditos-SAC

| MandaditosGo (Material 3) | Mandaditos-SAC (Claymorphism) |
|--------------------------|------------------------------|
| `#ff6b00` naranja | `#FF6B40` coral |
| `#0b1c30` navy | `#2D1B4E` purple |
| `#f1f5f9` grey | `#F0E6F6` lavender |
| Plus Jakarta Sans | NunitoSans |
| NativeWind classes | StyleSheet |
| Material 3 tokens | Claymorphism tokens |

### Ejemplo de adaptación

```tsx
// MandaditosGo (NativeWind)
<View className="rounded-xl bg-primary-container p-4 shadow-md">
  <Text className="font-headline text-base font-bold text-on-primary">Pagar</Text>
</View>

// Mandaditos-SAC (Claymorphism)
<View style={[clay.buttonPrimary, { paddingHorizontal: 16 }]}>
  <Text style={clay.buttonPrimaryText}>Pagar</Text>
</View>
```

## Backend (Ciclo 44)

El backend de comercios ya está implementado en el ciclo 44:

| Endpoint | Descripción |
|----------|-------------|
| `GET /merchants` | Lista de comercios |
| `GET /merchants/:id` | Detalle del comercio |
| `GET /merchants/:id/menu` | Menú del comercio |
| `POST /merchant-orders` | Crear pedido de comercio |
| `GET /merchant-orders/:id` | Estado del pedido |
| `POST /merchant-orders/:id/cancel` | Cancelar pedido |

## Estimación Actualizada

| Fase | Días |
|------|------|
| Selector de módulo | 1 |
| Componentes Courier (adaptar) | 2-3 |
| Pantallas Courier | 3-4 |
| Integración con backend | 2 |
| Navegación + routing | 1 |
| Polish | 1-2 |
| **Total** | **10-13 días** |

## Diagramas

| Archivo | Contenido |
|---------|-----------|
| `flujo_marketplace.mmd` | Flujo de secuencia: categoría → comercio → producto → carrito → checkout |
| `componentes_marketplace.mmd` | Arquitectura de componentes |
| `navegacion_marketplace.mmd` | Estructura de navegación |
| `modulo_selector.mmd` | Diagrama del selector de módulo (nuevo) |

## Próximos Pasos

1. **Definir**: ¿Selector al inicio o tabs en HomeScreen?
2. **Crear**: `ModuleSelectorScreen`
3. **Adaptar**: Componentes de MandaditosGo a Claymorphism
4. **Implementar**: Pantallas Courier una por una
5. **Integrar**: Conectar con backend ciclo 44
6. **Navegación**: Agregar rutas al RootNavigator
