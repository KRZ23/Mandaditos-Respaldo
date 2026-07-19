# Ciclo 01 — Fundación del Proyecto

**Depende de:** Nada
**Habilita:** Ciclos 02, 03

## Tareas

### 1.1 Limpiar estructura de directorios

```
src/
├── components/     # Componentes compartidos (vacío por ahora)
├── screens/
│   ├── auth/       # LoginScreen existe, crear RegisterScreen placeholder
│   ├── client/     # Crear placeholder screens
│   └── driver/     # Crear placeholder screens
├── services/       # Crear archivos base
│   ├── api.ts
│   └── maps.ts
├── store/          # Crear stores base
│   ├── authStore.ts
│   └── orderStore.ts
├── navigation/     # RootNavigator existe
│   └── RootNavigator.tsx
├── theme/
│   └── colors.ts   # Ya completo
├── types/          # Crear
│   └── index.ts
└── utils/          # Crear
    └── index.ts
```

### 1.2 Definir tipos globales (`src/types/index.ts`)

```typescript
// Roles
type UserRole = 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN'

// Usuario
interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string
  role: UserRole
}

// Orden / Mandado
type OrderStatus =
  | 'PENDING_ASSIGNMENT'
  | 'ASSIGNED'
  | 'PURCHASING'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED_CONFIRMED'
  | 'CANCELLED'

interface Order {
  id: string
  clientId: string
  status: OrderStatus
  itemDescription: string
  pickupAddress: string
  deliveryAddress: string
  estimatedBudget: number
  actualProductCost?: number
  deliveryFee: number
  createdAt: string
}

// Delivery
type DeliveryStatus =
  | 'ASSIGNED'
  | 'ARRIVED_TO_STORE'
  | 'IN_TRANSIT'
  | 'DELIVERED'

interface Delivery {
  id: string
  orderId: string
  driverId: string
  status: DeliveryStatus
  assignedAt: string
  pickedUpAt?: string
  deliveredAt?: string
}

// Pago (Stripe)
type PaymentStatus = 'AUTHORIZED' | 'CAPTURED' | 'REFUNDED' | 'FAILED'

interface Payment {
  id: string
  orderId: string
  stripePaymentIntentId: string
  status: PaymentStatus
  totalAmount: number
  platformCommission: number
  driverEarnings: number
}

// Coordenadas
interface Coordinates {
  latitude: number
  longitude: number
}
```

### 1.3 Crear utilidades base (`src/utils/index.ts`)
- Formatos de moneda (PEN)
- Formatos de fecha
- Validadores básicos (email, teléfono Perú)

### 1.4 Verificar dependencias en package.json

Asegurar que están instalados:
- zustand
- @react-navigation/native
- @react-navigation/native-stack
- @react-navigation/bottom-tabs
- react-native-maps

### Criterio de aceptación
- `src/types/`, `src/utils/`, `src/services/` existen con archivos base
- `package.json` tiene todas las dependencias necesarias
- El proyecto compila sin errores de tipo

**[SKILL]:** react-native-expert
