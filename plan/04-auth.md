# Ciclo 04 — Flujo de Autenticación

**Depende de:** Ciclo 02 (navegación) + Ciclo 03 (apiService, authStore)
**Habilita:** Ciclos 05, 06

**Ref:** RF-01 — Registro, login y perfil (JWT + OAuth2)

## Tareas

### 4.1 LoginScreen
- Email + Password inputs con validación
- Botón "Iniciar sesión" — llama a `authStore.login()`
- Manejo de errores (credenciales inválidas, red)
- Loading state mientras se autentica
- Link a RegisterScreen

### 4.2 RegisterScreen
- Formulario: nombres, email, teléfono, contraseña, role (CLIENT/DRIVER)
- Validación de campos (email formato, teléfono Perú, password mínimo 8)
- Selector de rol con toggle visual
- Botón "Crear cuenta" — llama a `authStore.register()`
- Al registrarse → login automático y redirección

### 4.3 Token persistence
- Guardar JWT en SecureStore / AsyncStorage
- `authStore.restoreSession()` → leer token al iniciar app
- Si token expirado → logout automático

### 4.4 ProfileScreen (base para ambos roles)
- Mostrar datos del usuario
- Botón "Cerrar sesión"
- (placeholder para editar perfil)

### Criterio de aceptación
- Login y Register funcionales
- Token persiste entre sesiones
- Al cerrar sesión → vuelve a Login
- Errores se muestran al usuario

**[SKILL]:** react-native-expert
