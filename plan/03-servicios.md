# Ciclo 03 — Servicios Base

**Depende de:** Ciclo 01
**Habilita:** Ciclos 04, 05, 06, 07

## Tareas

### 3.1 API Service (`src/services/api.ts`)
- Cliente HTTP base (fetch o axios)
- Configurable: baseURL, headers
- Interceptor para JWT token
- Métodos: `get`, `post`, `put`, `delete` genéricos
- Manejo de errores unificado

```typescript
interface ApiConfig {
  baseURL: string
  token?: string
}

class ApiService {
  constructor(config: ApiConfig) { ... }
  async get<T>(path: string): Promise<T> { ... }
  async post<T>(path: string, body: unknown): Promise<T> { ... }
  // ...
}
```

### 3.2 Maps Service — Capa de Abstracción (`src/services/maps.ts`)

```typescript
// Interfaz IMapsService (desacoplada de Google)
interface IMapsService {
  geocode(address: string): Promise<Coordinates>
  reverseGeocode(coords: Coordinates): Promise<string>
  calculateRoute(origin: Coordinates, dest: Coordinates): Promise<Route>
  calculateDistance(points: Coordinates[]): Promise<number>
  autocomplete(query: string): Promise<Address[]>
}

// Implementación con Google Maps
class GoogleMapsService implements IMapsService { ... }

// Exportar instancia (fácil de cambiar provider)
export const mapsService: IMapsService = new GoogleMapsService()
```

Ver `AGENTS.md` → "Estrategia de Mapas" para los métodos exactos.

### 3.3 Zustand Stores Base

**authStore** (`src/store/authStore.ts`):
```typescript
interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  restoreSession: () => Promise<void>
}
```

**orderStore** (`src/store/orderStore.ts`):
```typescript
interface OrderState {
  orders: Order[]
  activeOrder: Order | null
  createOrder: (data: CreateOrderInput) => Promise<void>
  fetchOrders: () => Promise<void>
}
```

### Criterio de aceptación
- `ApiService` funciona con mock de backend
- `GoogleMapsService` implementa todos los métodos de `IMapsService`
- `mapsService` se puede reemplazar por otra implementación sin tocar consumidores
- Zustand stores compilan y son accesibles desde componentes

**[SKILL]:** react-native-expert
