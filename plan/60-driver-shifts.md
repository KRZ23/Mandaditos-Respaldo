# Ciclo 60 — Suscripción de Turnos para Repartidores

## Modelo de Negocio

El repartidor **paga una suscripción** para tener acceso a órdenes durante un turno específico:

| Turno | Horario | Precio |
|-------|---------|--------|
| `MORNING` | 06:00 – 18:00 | S/20 |
| `NIGHT` | 18:00 – 06:00 | S/20 |
| `BOTH` | 06:00 – 06:00 | S/30 (descuento) |

**Flujo (externo por ahora):**
1. El repartidor paga **fuera de la app** (efectivo, transferencia, etc.)
2. El admin asigna el turno desde el panel de administración
3. El driver abre la app → ve si tiene suscripción activa para el turno actual
4. Si no tiene → se le bloquea el botón de "En línea" y ve banner para activar turno
5. Si tiene → puede ponerse en línea normalmente

**Protección legal:** El sistema no fuerza horarios — el driver **elige** comprar acceso a un turno. Es una tarifa de plataforma (S/20-30), no una jornada laboral. Sin turno activo, no puede ponerse en línea. La empresa cobra por dar acceso a la infraestructura, no por dirigir el trabajo.

**Estado de implementación:**
- ✅ Backend completo (CRUD admin + verificación driver)
- ✅ Frontend admin (asignar turnos, ver suscripciones)
- ✅ Frontend driver (ver estado, bloqueo sin turno)
- ⏸️ Compra desde app DESACTIVADA (se maneja externamente)

---

## Base de Datos (Migración `60_driver_shifts.sql`)

### Tabla: `driver_shift_subscriptions`

```sql
CREATE TABLE driver_shift_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id),
    shift_type VARCHAR(10) NOT NULL CHECK (shift_type IN ('MORNING','NIGHT','BOTH')),
    status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE','EXPIRED','CANCELLED')),
    paid_amount DECIMAL(10,2) NOT NULL,
    payment_method VARCHAR(20),           -- TARJETA|YAPE|PLIN
    provider_payment_id VARCHAR(255),     -- chr_... de Culqi
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES users(id),
    cancel_reason TEXT
);

-- Una suscripción activa por turno por driver
CREATE UNIQUE INDEX driver_shift_unique_active
    ON driver_shift_subscriptions (driver_id, shift_type)
    WHERE status = 'ACTIVE';

-- Index para buscar suscripciones por driver
CREATE INDEX driver_shift_subscriptions_driver_idx
    ON driver_shift_subscriptions (driver_id, status, starts_at, ends_at);
```

### Configuración de precios (nuevo archivo `backend/src/config/shifts.ts`)

```typescript
export const SHIFT_CONFIG = {
  MORNING: {
    label: 'Turno Diurno',
    hours: '06:00 – 18:00',
    price: 20.00,  // S/20 por turno
  },
  NIGHT: {
    label: 'Turno Nocturno', 
    hours: '18:00 – 06:00',
    price: 20.00,  // S/20 por turno
  },
  BOTH: {
    label: 'Ambos Turnos',
    hours: '06:00 – 06:00',
    price: 30.00,  // S/30 ambos (descuento vs separately)
  },
} as const;

export type ShiftType = keyof typeof SHIFT_CONFIG;

/** DESACTIVADO: compra externa por ahora */
export const SHIFT_PURCHASE_ENABLED = false;
```

### Determinar turno actual

```typescript
// backend/src/utils/shifts.ts
export function getCurrentShift(): ShiftType {
  const hour = new Date().getHours(); // UTC
  // Peru = UTC-5
  const hourPeru = (hour - 5 + 24) % 24;
  return hourPeru >= 6 && hourPeru < 18 ? 'MORNING' : 'NIGHT';
}

export function shiftCoversCurrent(shiftType: ShiftType): boolean {
  const current = getCurrentShift();
  return shiftType === 'BOTH' || shiftType === current;
}
```

---

## Backend (Rutas)

### Nuevas rutas admin (`backend/src/routes/adminShifts.ts`)

| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| GET | `/admin/driver-shifts` | ADMIN | Lista suscripciones (filtro por driver, estado, turno) |
| POST | `/admin/driver-shifts` | ADMIN | Asignar turno gratuito a driver |
| DELETE | `/admin/driver-shifts/:id` | ADMIN | Cancelar suscripción |

### Nuevas rutas driver (`backend/src/routes/driverShifts.ts`)

| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| GET | `/driver/shifts/config` | DRIVER | Precios y horarios de turnos |
| GET | `/driver/shifts/active` | DRIVER | Mi suscripción activa (si existe) |
| POST | `/driver/shifts/purchase` | DRIVER | Comprar turno via Culqi |
| GET | `/driver/shifts/history` | DRIVER | Historial de mis suscripciones |

### POST /driver/shifts/purchase — Flujo

```
1. Recibe { shiftType, paymentMethod, token? }
2. Valida que no tenga suscripción activa para ese turno
3. Calcula monto según SHIFT_CONFIG[shiftType].price
4. Si TARJETA: crear charge en Culqi con el token
5. Si YAPE/PLIN: crear order QR
6. Registrar en driver_shift_subscriptions
7. Retornar { subscription, qrCode? }
```

### Modificación a POST /gps/online

```typescript
// ANTES de permitir que el driver se ponga en línea:
const currentShift = getCurrentShift();
const hasSubscription = await checkActiveSubscription(driverId, currentShift);

if (!hasSubscription) {
  return res.status(403).json({
    error: 'shift_required',
    message: 'Necesitas una suscripción activa para este turno',
    currentShift,
    shiftConfig: SHIFT_CONFIG[currentShift],
  });
}
```

---

## Frontend — Admin

### Nueva pantalla: `DriverShiftsScreen.tsx`

**Ubicación:** `mobile/src/screens/admin/DriverShiftsScreen.tsx`

**Contenido:**
- Lista de repartidores con su estado de suscripción
- Filtros: por turno (MORNING/NIGHT/BOTH), por estado (ACTIVE/EXPIRED)
- Acciones: asignar turno gratuito, ver historial
- Estadísticas: total suscripciones activas, ingresos por turno

**Integración:** Se agrega como quinta pestaña en `AdminTabs`:

```typescript
// mobile/src/navigation/AdminTabs.tsx
<Tab.Screen name="Turnos" component={DriverShiftsScreen} />
```

### Modificación a `AdminTabs.tsx`

```typescript
// Agregar ícono y pantalla
<Tab.Screen
  name="Turnos"
  component={DriverShiftsScreen}
  options={{
    tabBarIcon: ({ color, size }) => (
      <Ionicons name="time-outline" size={size} color={color} />
    ),
  }}
/>
```

---

## Frontend — Driver

### Nueva pantalla: `ShiftSubscriptionScreen.tsx`

**Ubicación:** `mobile/src/screens/driver/ShiftSubscriptionScreen.tsx`

**Contenido:**
- Cards para cada turno (MORNING, NIGHT, BOTH)
- Precio, horario, estado (disponible/comprado/vencido)
- Botón de comprar → abre `CulqiPayment`
- Si ya tiene turno activo → muestra fecha de expiración

**Flujo de compra:**
1. Driver selecciona turno
2. Elige método de pago (TARJETA, YAPE, PLIN)
3. Se reutiliza `CulqiPayment` component existente
4. Al confirmar → `POST /driver/shifts/purchase`
5. Exito → vuelve a HomeScreen con turno activo

### Modificación a `OnlineToggle.tsx`

```typescript
// ANTES de mostrar el toggle:
useEffect(() => {
  checkActiveShift().then(hasShift => {
    setHasActiveShift(hasShift);
  });
}, []);

// Si no tiene turno activo:
if (!hasActiveShift) {
  return (
    <TouchableOpacity onPress={() => navigation.navigate('ShiftSubscription')}>
      <Text>Activa tu turno para comenzar</Text>
    </TouchableOpacity>
  );
}
```

### Modificación a `HomeScreen.tsx` (driver)

Mostrar banner si no tiene turno activo:
```typescript
{!hasActiveShift && (
  <View style={styles.shiftBanner}>
    <Ionicons name="time-outline" size={20} color={Colors.warning} />
    <Text>No tienes un turno activo</Text>
    <TouchableOpacity onPress={() => navigation.navigate('ShiftSubscription')}>
      <Text>Comprar turno</Text>
    </TouchableOpacity>
  </View>
)}
```

---

## Navegación

### Agregar a `DriverTabParamList`:

```typescript
// mobile/src/types/navigation.ts
export type DriverTabParamList = {
  Home: undefined
  ActiveDelivery: undefined
  Earnings: undefined
  Profile: undefined
  MisDocumentos: undefined
  ShiftSubscription: undefined  // NUEVO
}
```

### Agregar a `AdminTabParamList`:

```typescript
export type AdminTabParamList = {
  Resumen: undefined
  Mandados: undefined
  Personas: undefined
  Documentos: undefined
  Turnos: undefined  // NUEVO
}
```

---

## Archivos a Crear

| Archivo | Descripción |
|---------|-------------|
| `backend/src/schema/60_driver_shifts.sql` | Tabla + índices |
| `backend/src/config/shifts.ts` | Configuración de turnos y precios |
| `backend/src/utils/shifts.ts` | Utilidades (getCurrentShift, shiftCoversCurrent) |
| `backend/src/routes/adminShifts.ts` | Rutas admin para gestionar turnos |
| `backend/src/routes/driverShifts.ts` | Rutas driver para comprar/ver turnos |
| `mobile/src/screens/admin/DriverShiftsScreen.tsx` | Panel admin de turnos |
| `mobile/src/screens/driver/ShiftSubscriptionScreen.tsx` | Compra de turnos driver |

## Archivos a Modificar

| Archivo | Cambio |
|---------|--------|
| `backend/src/index.ts` | Registrar rutas adminShifts y driverShifts |
| `backend/src/routes/gps.ts` | Verificar suscripción antes de permitir online |
| `mobile/src/types/navigation.ts` | Agregar ShiftSubscription a DriverTabParamList, Turnos a AdminTabParamList |
| `mobile/src/navigation/AdminTabs.tsx` | Agregar pestaña Turnos |
| `mobile/src/navigation/DriverTabs.tsx` | Agregar pantalla ShiftSubscription |
| `mobile/src/components/OnlineToggle.tsx` | Verificar turno antes de toggle |
| `mobile/src/screens/driver/HomeScreen.tsx` | Banner si no tiene turno |
| `mobile/src/store/shiftStore.ts` | Store para estado de suscripciones |

---

## Resumen de Cambios

| Componente | Cambio |
|------------|--------|
| **DB** | Tabla `driver_shift_subscriptions` + 2 índices |
| **Backend** | 2 archivos nuevos (routes), 2 archivos nuevos (config/utils), modificación a gps.ts |
| **Frontend Admin** | 1 pantalla nueva (DriverShiftsScreen), mod AdminTabs |
| **Frontend Driver** | 1 pantalla nueva (ShiftSubscriptionScreen), mod OnlineToggle, mod HomeScreen, 1 store nuevo |
| **Navegación** | 2 tipos actualizados, 2 navegadores modificados |

**Total:** ~12 archivos (7 nuevos + 5 modificados)

---

## Implementación Real (commits `2b7b17d` → `930b077`)

### Estado actual

| Componente | Estado | Nota |
|------------|--------|------|
| **DB** | ✅ Producción | Tabla `driver_shift_subscriptions` + 3 índices (unique active, driver lookup, expiry) |
| **Backend** | ✅ Completo | Config, utils, adminShifts, driverShifts, gps.ts mod |
| **Frontend Admin** | ✅ `DriverShiftsScreen` | Pestaña "Turnos" en AdminTabs |
| **Frontend Driver** | ✅ `ShiftSubscriptionScreen` | Pantalla oculta en DriverTabs (accesible vía OnlineToggle) |
| **Compra desde app** | ⏸️ Deshabilitada | `SHIFT_PURCHASE_ENABLED = false` en `config/shifts.ts` |
| **E2E Tests** | ✅ 17/17 | `verificar-ciclo-60.sh` time-aware |
| **Commit principal** | `2b7b17d` | "feat(cycle-60): driver shift subscription system" |
| **Commit fix** | `930b077` | "fix(cycle-60): E2E tests pass + admin reassign cancels all active shifts" |

### Desviaciones del plan

1. **Reasignar turno cancela TODAS las activas** (no solo del mismo tipo). Antes, `POST /admin/driver-shifts` solo cancelaba la del mismo `shift_type`, permitiendo que un driver tuviera una MORNING y una NIGHT activas a la vez. Fix: `UPDATE driver_shift_subscriptions SET status='CANCELLED' WHERE driver_id=$1 AND status='ACTIVE'`.

2. **`driver_gps_track` FK** — el limpiador incluye cleanup de `driver_gps_track` antes de borrar users (foreign key constraint).

3. **Índice de expiración** — se agregó `driver_shift_subscriptions_expiry_idx` para el barrido futuro de suscripciones vencidas (no implementado todavía).

### Archivos creados

| Archivo | Rol |
|---------|-----|
| `backend/src/schema/60_driver_shifts.sql` | DDL: tabla + 3 índices |
| `backend/src/config/shifts.ts` | Precios S/20/S/20/S/30, `SHIFT_PURCHASE_ENABLED=false` |
| `backend/src/utils/shifts.ts` | `getCurrentShift()` (UTC→Peru), `shiftCoversCurrent()` |
| `backend/src/routes/adminShifts.ts` | GET/POST/DELETE `/admin/driver-shifts` |
| `backend/src/routes/driverShifts.ts` | GET `/driver/shifts/{config,active,history}` |
| `backend/scripts/verificar-ciclo-60.sh` | 17 checks E2E (time-aware) |
| `backend/scripts/verificar-ciclo-60-limpiar.sh` | Cleanup datos @v60.test (incluye driver_gps_track) |
| `mobile/src/store/shiftStore.ts` | Zustand store |
| `mobile/src/screens/admin/DriverShiftsScreen.tsx` | Panel admin turnos |
| `mobile/src/screens/driver/ShiftSubscriptionScreen.tsx` | Ver estado (compra deshabilitada) |

### Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `backend/src/routes/gps.ts` | Verificar turno antes de `POST /gps/online` |
| `backend/src/index.ts` | Registrar rutas adminShifts + driverShifts |
| `mobile/src/navigation/AdminTabs.tsx` | Pestaña "Turnos" agregada |
| `mobile/src/navigation/DriverTabs.tsx` | Pantalla ShiftSubscription (oculta) |
| `mobile/src/components/OnlineToggle.tsx` | Prop `shiftRequired` + navegación |
| `mobile/src/screens/driver/HomeScreen.tsx` | Fetch turno activo |
| `mobile/src/types/navigation.ts` | `ShiftSubscription` en DriverTabParamList, `Turnos` en AdminTabParamList |

### Cómo probar

```bash
# 1. Backend arrancado (puerto 3000)
# 2. Correr verificación:
bash backend/scripts/verificar-ciclo-60.sh

# 3. Limpiar datos de prueba:
bash backend/scripts/verificar-ciclo-60-limpiar.sh
```

El script es **time-aware**: detecta si estás en MORNING (06-18 Perú) o NIGHT (18-06 Perú) y prueba con el turno correcto. Los datos viven bajo `@v60.test`.

### Pendiente (ciclo 61+)

- **Habilitar compra en app**: poner `SHIFT_PURCHASE_ENABLED = true` en `config/shifts.ts` y completar `POST /driver/shifts/purchase` en `driverShifts.ts` (hoy solo lee, no compra)
- **Culqi para turnos**: adaptar el flujo de checkout existente (Culqi → charge → webhook) para montos de S/20/S/30

---

## Ciclo 61 — Turnos PENDING (no cancelar lo pagado)

**Problema:** al asignar un turno que no se superpone con el actual (ej: MORNING cuando ya tiene NIGHT activo), se cancelaba el activo — desperdiciando tiempo pagado.

**Solución:** nuevo estado `PENDING`. La suscripción se排队 y se activa sola cuando el turno actual expira.

### Estados de suscripción

| Estado | Significado |
|--------|-------------|
| `ACTIVE` | Turno vigente, driver puede ponerse en línea |
| `PENDING` | Programado para después, no bloquea ni desbloquea |
| `EXPIRED` | Venció naturalmente (`ends_at` pasó) |
| `CANCELLED` | Cancelado por admin |

### Lógica de asignación (adminShifts.ts)

```
¿Hay un ACTIVE existente?
  NO → nueva es ACTIVE
  SÍ → ¿La nueva cubre el turno actual O se superpone con la ACTIVE?
    SÍ → cancelar ACTIVE, nueva es ACTIVE (reemplazo)
    NO → nueva es PENDING (se activa después)
```

`overlapsShift('BOTH', x)` = true siempre. `overlapsShift('MORNING', 'NIGHT')` = false.

### Auto-activación (shiftSweep.ts)

Corre cada 60s:
1. `PENDING` con `starts_at <= now()` → `ACTIVE`
2. `ACTIVE` con `ends_at <= now()` → `EXPIRED`

Índice parcial `driver_shift_subscriptions_pending_idx` acelera la búsqueda.

### Commits
- `930b077`: fix(cycle-60): E2E tests + admin reassign fix
- `d90bb80`: feat(cycle-61): PENDING shift — 22/22 checks
