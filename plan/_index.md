# Plan de Implementación — Mandaditos

## Stack Real (NO NestJS, es Express)

| Componente | Tecnología | Estado |
|---|---|---|
| Backend | **Express 5 + TypeScript** (no NestJS) | ✅ |
| DB | PostgreSQL 18.4 local | ✅ |
| Frontend | React Native + Expo SDK 56 | ✅ |

---

## Ciclos de Trabajo

| Ciclo | Fase | Estado |
|---|---|---|
| 01 | Fundación del proyecto | ✅ |
| 02 | Navegación role-based | ✅ |
| 03 | Servicios base (apiService + stores) | ✅ |
| 04 | Flujo de autenticación | ✅ |
| 05 | Screens de Cliente | ✅ |
| 06 | Screens de Repartidor | ✅ |
| 07 | Backend Express (auth + orders) | ✅ |
| 08 | Backend Express (delivery + gps + pagos + offline) | ✅ |
| 09 | DB PostgreSQL (tablas + seed) | ✅ |
| 10 | Claymorphism UI + Socket.IO + Cola Offline | ✅ |
| 11 | Build expo-dev-client + instalación en dispositivo | ⏳ Pendiente |
| 12 | Push notifications (FCM) | ✅ |
| 13 | Deploy y configuración de entornos (env vars, sin URLs hardcodeadas) | ✅ |
| 14 | Migración de mapas: Google Maps → MapLibre + OpenFreeMap | ⏳ Pendiente (falta dev-client build) |

---

## Convenciones

- `proyecto/backend/` → código del servidor Express
- `proyecto/mobile/` → código del frontend React Native
- `Mandaditos-SAC/AGENTS.md` → contexto completo actualizado

---

## Referencia rápida

| Concepto | Dónde está |
|---|---|
| API endpoints | `backend/src/routes/` |
| Stores (auth + orders) | `mobile/src/store/` |
| Servicios (apiService) | `mobile/src/services/` |
| Esquema DB | `Mandaditos-SAC/AGENTS.md` (sección Base de Datos) |
| Navegación | `mobile/src/navigation/RootNavigator.tsx` |
| Login | `mobile/src/screens/auth/LoginScreen.tsx` |
| Register | `mobile/src/screens/auth/RegisterScreen.tsx` |
| Credenciales demo | `Mandaditos-SAC/AGENTS.md` (seed) |
