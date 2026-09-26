# Mandaditos

> El repositorio se llama `Mandaditos-SAC` por el nombre que se le puso al empezar. La sociedad no
> existe todavía: hoy el proveedor es una persona natural con negocio (RUC 10754611915) y la marca
> es **Mandaditos**. Ver `plan/74-razon-social.md`.

Mandados y delivery en moto para Paita, Piura. Un solo binario con **tres aplicaciones** dentro,
según el rol de quien inicia sesión:

| Rol | Qué hace |
|---|---|
| **Cliente** | Pide un mandado o compra en un comercio (módulo *Courier*), recibe ofertas de repartidores y elige |
| **Repartidor** | Ve los mandados disponibles, oferta su precio, lleva el encargo |
| **Comercio** | Recibe los pedidos de Courier y avisa cuándo están listos |
| **Administración** | Panel de operación: cuentas, documentos, turnos, comercios, reclamos |

El precio del reparto **se negocia**: el cliente publica lo que ofrece, los repartidores cerca
contraofertan y el cliente elige entre las ofertas vivas. No hay tarifa impuesta.

## Stack

| | |
|---|---|
| **Móvil** | Expo SDK 56 · React Native 0.85 · React Navigation 7 · Zustand · MapLibre |
| **Backend** | Express 5 · Socket.IO 4 · PostgreSQL (Supabase) · TypeScript |
| **Pagos** | Culqi (tarjeta, Yape, Plin) |
| **Tiempo real** | Socket.IO para ubicación, ofertas y chat |
| **Chat** | Cifrado de punta a punta (X25519 + XChaCha20-Poly1305). El servidor guarda bytes que no puede leer |

## Correr el proyecto

Requisitos: Node 20+, `backend/.env` con `DATABASE_URL`, y una *development build* — hay código
nativo (MapLibre, ubicación en segundo plano), así que **no corre en Expo Go**.

```bash
# Backend  (http://localhost:3000 + Socket.IO en /tracking)
cd backend && npm install && npm run dev

# Backend + túnel ngrok, que es como lo consume el teléfono
cd backend && npm run dev:tunnel

# App
cd mobile && npm install && npx expo run:android
```

`mobile/.env` necesita `EXPO_PUBLIC_API_URL` apuntando al backend.

## Dónde está la documentación

| Archivo | Qué contiene |
|---|---|
| [`AGENTS.md`](AGENTS.md) | **El documento vivo.** Arquitectura, esquema de base de datos, API REST, eventos de socket, stores y las decisiones de cada funcionalidad |
| [`plan/_index.md`](plan/_index.md) | Un documento por ciclo de trabajo: qué se hizo, por qué, y qué se decidió no hacer |
| [`DEBUG_SOCKET_IO.md`](DEBUG_SOCKET_IO.md) | Diagnóstico de Socket.IO en React Native |
| [`legal/`](legal/) | Términos, SLA y documentos de la operación |
| [`mobile/AGENTS.md`](mobile/AGENTS.md) | Regla corta: Expo 56 cambió, leer los docs de esa versión antes de escribir código |

Los planes se leen mejor de atrás para adelante: los últimos son el estado actual.

## Antes de publicar

[`plan/46-antes-de-publicar.md`](plan/46-antes-de-publicar.md) lleva la cuenta de lo que falta
para subir a Play Console. Lo que sigue abierto hoy:

- Desplegar y declarar en la consola las URLs públicas de
  [política de privacidad](plan/67-privacidad-y-retencion.md) y
  [borrado de cuenta](plan/66-borrado-cuenta.md), con el formulario de Seguridad de los Datos.
- Revisión legal de la política y de los términos ([`plan/33-legal-peru.md`](plan/33-legal-peru.md)).
- Llaves de producción de Culqi y respaldo del keystore de firma.
- [Inicio de sesión con Google](plan/65-login-google.md), si se decide incluirlo.
