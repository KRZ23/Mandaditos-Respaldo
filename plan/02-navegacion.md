# Ciclo 02 — Navegación Role-Based

**Depende de:** Ciclo 01
**Habilita:** Ciclos 04, 05, 06

## Estructura final

```
RootNavigator (NativeStack)
 ├── AuthStack (NativeStack)
 │    ├── Login
 │    └── Register
 ├── ClientTabs (BottomTabs)
 │    ├── Home
 │    ├── CreateErrand
 │    ├── Tracking
 │    └── Profile
 └── DriverTabs (BottomTabs)
      ├── Home
      ├── ActiveDelivery
      ├── Earnings
      └── Profile
```

## Tareas

### 2.1 Refactorizar RootNavigator
- Separar en `AuthStack`, `ClientTabs`, `DriverTabs`
- El root stack decide qué mostrar según `user.role`
- Usar Zustand `authStore` para el estado de sesión
- Pantalla de carga (splash) mientras authStore resuelve

### 2.2 Crear AuthStack
- LoginScreen (ya existe, refinar)
- RegisterScreen (nuevo placeholder)

### 2.3 Crear ClientTabs
- Bottom tab navigator con íconos
- 4 tabs: Inicio, Pedir, Seguimiento, Perfil
- Placeholder screens que muestren nombre del tab

### 2.4 Crear DriverTabs
- Bottom tab navigator con íconos
- 4 tabs: Inicio, Entrega, Ganancias, Perfil
- Placeholder screens que muestren nombre del tab

### 2.5 Tipos de navegación
- Definir `RootStackParamList`, `ClientTabParamList`, `DriverTabParamList`

### Criterio de aceptación
- Sin login → muestra AuthStack
- Cliente logueado → muestra ClientTabs
- Driver logueado → muestra DriverTabs
- Admin logueado → muestra ClientTabs (por ahora)
- Navegación entre tabs funciona

**[SKILL]:** react-native-expert
