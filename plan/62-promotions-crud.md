# Ciclo 62 — CRUD de Promociones

## Contexto

Las tablas `menu_promotions` y `promo_redemptions` existen (ciclo 44), el motor de precios
(`menuPricing.ts`) aplica descuentos al menú y al checkout, y el frontend ya muestra precios
promocionados y un carrusel de promos. **Pero no hay forma de crear, editar o borrar promociones
desde la app o el panel web** — solo se pueden poblar con `INSERT` directo en SQL.

El comercio necesita un CRUD completo en el panel web para gestionar sus promociones sin tocar
la base de datos.

## Alcance

| Componente | Qué se hace |
|---|---|
| Backend routes | `POST/PUT/DELETE/GET` para `menu_promotions` dentro de `routes/menu.ts` |
| Web dashboard | `promotions-section.tsx` + `lib/promotions.ts` (hook) + tipos en `lib/types.ts` |
| Mobile | **Nada** — ya lee y muestra promos correctamente |

## 1. Backend — CRUD en `routes/menu.ts`

### Endpoints

Todos dentro del bloque `router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)`
que ya existe en `menu.ts` (línea 188). Sin nuevo archivo.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/merchant/:merchantId/promotions` | Listar promos del comercio (todas, incluyendo inactivas) |
| `POST` | `/merchant/:merchantId/promotions` | Crear promo |
| `PUT` | `/merchant/:merchantId/promotions/:promoId` | Editar promo (parcial) |
| `DELETE` | `/merchant/:merchantId/promotions/:promoId` | Borrar promo |
| `PATCH` | `/merchant/:merchantId/promotions/:promoId/toggle` | Activar/desactivar |

### Validación (Zod)

```typescript
const promoSchema = z.object({
  name: z.string().min(2).max(100),
  kind: z.enum(['PORCENTAJE', 'MONTO', 'PRECIO_FIJO', 'CANTIDAD']),
  value: z.number().positive(),
  buyQty: z.number().int().positive().optional(),   // solo CANTIDAD
  payQty: z.number().int().positive().optional(),    // solo CANTIDAD
  scope: z.enum(['ITEM', 'CATEGORIA', 'PEDIDO']),
  targetId: z.string().uuid().optional(),            // requerido para ITEM y CATEGORIA
  minOrder: z.number().min(0).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  maxRedemptions: z.number().int().positive().optional(),
  conditionsText: z.string().min(10).max(500),       // obligatorio
  bannerUrl: z.string().url().optional(),
})
```

### Validaciones de negocio (en el handler, no en Zod)

1. **CANTIDAD** requiere `buyQty` y `payQty` (buyQty > payQty).
2. **ITEM/CATEGORIA** requiere `targetId` que exista y pertenezca al comercio.
3. **PORCENTAJE** value ≤ 100.
4. **MONTO** value ≤ 999.99.
5. **PRECIO_FIJO** value ≥ 0.10 (mínimo cobrable).

### SQL base (patrón existente)

```sql
-- GET: todas las promos del comercio
SELECT * FROM menu_promotions WHERE merchant_id = $1 ORDER BY created_at DESC;

-- POST: insertar
INSERT INTO menu_promotions (merchant_id, name, kind, value, buy_qty, pay_qty,
  scope, target_id, min_order, weekdays, starts_at, ends_at,
  max_redemptions, conditions_text, banner_url)
VALUES ($1, $2, ...) RETURNING *;

-- PUT: update parcial (patrón dinámico de menu.ts líneas 419-438)
UPDATE menu_promotions SET <dynamic> WHERE id = $1 AND merchant_id = $2 RETURNING *;

-- DELETE
DELETE FROM menu_promotions WHERE id = $1 AND merchant_id = $2;
```

### Notas

- **No hay audit** — las promos las escribe el comercio, no un admin. `admin_audit` aplica solo
  a acciones de `PLATFORM_ADMIN`.
- **`emitMenuUpdated()`** se dispara después de cualquier mutación (POST/PUT/DELETE/PATCH) para
  que el menú se refresque en tiempo real en la app.
- El endpoint público `GET /merchants/:id/menu` ya aplica promos vía `promosVigentes()` + `aplicarPromo()`.
  No necesita cambios.

## 2. Web Dashboard — `promotions-section.tsx`

### Archivos a crear/modificar

| Archivo | Acción |
|---|---|
| `lib/types.ts` | Agregar `Promotion` interface |
| `lib/promotions.ts` | Crear hook `useMerchantPromotions(merchantId)` |
| `components/dashboard/promotions-section.tsx` | Crear componente CRUD |
| `components/dashboard/dashboard.tsx` | Agregar sección + import |

### Types (`lib/types.ts`)

```typescript
interface Promotion {
  id: string
  merchantId: string
  name: string
  kind: 'PORCENTAJE' | 'MONTO' | 'PRECIO_FIJO' | 'CANTIDAD'
  value: number
  buyQty: number | null
  payQty: number | null
  scope: 'ITEM' | 'CATEGORIA' | 'PEDIDO'
  targetId: string | null
  minOrder: number | null
  weekdays: number[]
  startsAt: string | null
  endsAt: string | null
  maxRedemptions: number | null
  conditionsText: string
  isActive: boolean
  bannerUrl: string | null
  createdAt: string
}
```

### Hook (`lib/promotions.ts`)

Siguiendo el patrón exacto de `lib/menu.ts`:

```typescript
export function useMerchantPromotions(merchantId: string | null) {
  // State: promotions[], isLoading, error
  // Fetch: GET /merchant/:id/promotions
  // Mutations: create, update, delete, toggle
  // Pattern: abortRef + mountedRef + refetch after mutation
}
```

### Componente (`promotions-section.tsx`)

Siguiendo el patrón de `menu-section.tsx`:

- **Draft upsert**: `type Draft = Omit<Promotion, 'id' | 'createdAt' | 'isActive'> & { id?: string }`
- **Vista lista**: Cards con nombre, tipo, valor, alcance, estado (activo/inactivo), días
- **Modal create/edit**: Formulario con:
  - Nombre
  - Tipo (select: Porcentaje/Monto/Precio fijo/2x1 etc.)
  - Valor (number input, label cambia según tipo)
  - Alcance (select: Producto/Categoría/Pedido completo)
  - Target (select condicional: categorías del menú o "todos los productos")
  - Días de la semana (chips toggle L-D)
  - Fechas de vigencia (opcionales)
  - Tope de canjes (opcional)
  - Texto de condiciones (obligatorio, textarea)
  - Pedido mínimo (opcional)
- **Toggle activo/inactivo**: Switch inline
- **Eliminar**: Confirmación con modal

### Primitivas UI reutilizadas

`Card`, `Badge`, `SectionHeader`, `Field`, `cn()` del dashboard existente.

## 3. Flujo de datos

```
Restaurante crea promo → POST /merchant/:id/promotions → menu_promotions row
                                                          ↓
App lee menú → GET /merchants/:id/menu → promosVigentes() lee menu_promotions
                                          → aplicarPromo() aplica descuento por item
                                          → orderPromos[] para carrusel PEDIDO-scope
                                                          ↓
Checkout → merchantOrders.ts → promosVigentesEnTx() re-verifica cupo en transacción
                                → bloquearYCanjearPromo() → advisory lock + INSERT promo_redemptions
                                → merchant_charges.discount_amount = descuento
```

## 4. Estructura de archivos resultante

```
backend/src/routes/menu.ts              # +5 endpoints CRUD (dentro del bloque existente)
backend/src/services/menuPricing.ts     # Sin cambios (ya funciona)

Restaurante-mandaditos/lib/types.ts     # +Promotion interface
Restaurante-mandaditos/lib/promotions.ts  # Nuevo hook CRUD
Restaurante-mandaditos/components/dashboard/promotions-section.tsx  # Nuevo componente
Restaurante-mandaditos/components/dashboard/dashboard.tsx           # +import y sección
```

## 5. Decisions

| Decisión | Elección | Razón |
|---|---|---|
| Nuevo archivo de routes? | No — dentro de `menu.ts` | Las promos son parte del menú, el bloque de auth merchant ya existe ahí |
| Audit admin? | No — el comercio escribe sus propias promos | `admin_audit` es solo para acciones de `PLATFORM_ADMIN` |
| Edición inline o modal? | Modal | Patrón consistente con `menu-section.tsx` |
| Preview de descuento? | Sí, en el modal | El comercio ve "Paga S/X" antes de guardar |
| Promos expiradas se borran? | No — se desactivan automáticamente por `endsAt` en `promosVigentes()` | Conservar historial |

## 6. Testing

- **Backend**: CRUD completo de promo (crear, listar, editar, toggle, borrar), validación de
  campos requeridos por tipo, intento de crear ITEM sin targetId → 400.
- **E2E**: Crear promo PORCENTAJE → verificar que `GET /merchants/:id/menu` devuelve items con
  precio descontado → checkout → verificar `merchant_charges.discount_amount`.
- **Edge cases**: Promo sin cupo → `promo_agotada`, promo fuera de horario → no aplicada,
  promo CANTIDAD → cálculo correcto de unidades pagas.
