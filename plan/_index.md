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
| 15 | Contacto (teléfono) y chat E2EE cliente ↔ repartidor | 📋 Planificado |
| 16 | Pedido sobre el mapa (pin fijo estilo inDrive) | ⏳ Pendiente (falta dev-client build) |
| 17 | Pagos Yape/Plin con TAYPI (QR interoperable CCE) | 📜 Histórico — TAYPI no pasó el KYB; lo reemplazó Culqi (ciclos 09 y 45) |
| 18 | Historial solo completadas: cancelación audita y borra la orden | ✅ |
| 19 | Modelo de recojo: el repartidor ya no compra, solo traslada | ✅ (8 de 8) — la fase 7 la desbloqueó el ciclo 41 |
| 20 | Espera en el mapa estilo inDrive: ondas, repartidores cerca, sugerencia de tarifa | ✅ |
| 21 | Liquidación al repartidor — tarjeta en standby hasta que exista forma de pagarle | 🔒 Standby aplicado; ledger y retiros planificados |
| 22 | Coherencia del flujo de datos: lo que el código dice vs. lo que la base guarda | ✅ (6 de 6) |
| 23 | Detalles de la solicitud: modalidad, teléfonos, categoría y notas para el repartidor | ✅ (4 de 4) |
| 24 | Disponibilidad que se apaga sola y mandados que se pueden eliminar u ocultar | ✅ |
| 25 | Navegar en Google Maps sin perder el seguimiento | ⏳ Fases 1 y 3 ✅; la 2 (GPS en background) espera el build del dev-client |
| 26 | ¿El mandado es para ti o para otra persona? Destinatario explícito | ✅ (4 de 4) |
| 27 | Ofertas: el repartidor propone precio y el cliente elige entre varios | ✅ (5 de 5) |
| 28 | Endurecimiento: secreto obligatorio, límites de intentos, cabeceras y fugas por tiempo | ✅ |
| 29 | Que la app diga cuando algo falla: un solo canal de avisos | ✅ (4 de 4) |
| 30 | El repartidor ve a qué distancia está el mandado | ✅ (la distancia); ⏳ filtro por región, diferido hasta operar fuera de Paita |
| 31 | Recuperación de contraseña (email + token de un solo uso) | ✅ |
| 32 | Notificaciones in-app: toasts de estados, ofertas y chat | ✅ |
| 36 | Push reales con la pantalla apagada | ✅ verificado con la app cerrada |
| 37 | Qué se sabe de dónde está el repartidor: difuminado, autorización y retención | ✅ Purga a 30 días con pg_cron; opciones de endurecimiento anotadas |
| 34 | Calificaciones (estrellas + comentarios) y perfil público del repartidor; stats reales en su perfil | ✅ |
| 38 | Ningún mandado se queda en el aire: expiración, vuelta a la bolsa, percance del repartidor y motivos en el DW | ✅ (7 de 7) — falta la addenda legal de §9 |
| 39 | Panel de administración: métricas, acciones sobre pedidos y personas, y moderación de documentos | ✅ (7 de 7) — falta decidir si los repartidores nuevos nacen en revisión |
| 40 | Navegar con Waze además de Google Maps, recordando la preferida | ✅ |
| 41 | Fotos por el chat sin romper el cifrado de punta a punta | ✅ (6 de 6) |
| 42 | Refresh token rotativo: el acceso se renueva solo sin volver a pedir la contraseña | ✅ |
| 43 | Sanciones con plazo: cooldown al repartidor, suspensión temporal y push al admin | ✅ (8 de 8) |
| 44 | Mandaditos Courier: pedido a comercios, panel web y pago partido en dos | 🚧 En implementación — esquema 37-42 aplicado; rutas de comercios y catálogo en pie |
| 45 | El cliente compra en el comercio y paga en la app: catálogo real, carrito persistido, checkout y cobro con Culqi. Solo Courier cobra en la app | ✅ Implementado — falta la prueba de punta a punta contra Culqi y decidir cuándo avisar a la cocina |
| 46 | Antes de publicar: identificadores irreversibles, permisos de Play, llaves de producción y las deudas del cobro | 📋 Checklist — nada bloqueante hoy, todo bloqueante el día del lanzamiento |
| 47 | Saneamiento: un solo reloj (Postgres), un solo importe, un solo entorno por compilación, webhook idempotente | 🚧 Fases 0, 2.1 y 3.1 ✅; el resto espera decisiones (identificador, despliegue, Culqi) |
| — | Requisitos legales para operar en Perú (no es un ciclo de código) | 📋 Investigado |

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
| Carrito de Courier | `mobile/src/store/cartStore.ts` |
| Cobros (Culqi) | `backend/src/routes/payments.ts` + `mobile/src/components/CulqiPayment.tsx` |
| Login | `mobile/src/screens/auth/LoginScreen.tsx` |
| Register | `mobile/src/screens/auth/RegisterScreen.tsx` |
| Credenciales demo | `Mandaditos-SAC/AGENTS.md` (seed) |

> Los números de la tabla de ciclos son históricos y **no** coinciden con los
> nombres de archivo (`07` en la tabla es backend; `07-websocket-tracking.md` es
> tiempo real). Guiarse por esta tabla de temas:

| Tema | Doc |
|---|---|
| Contrato de eventos Socket.IO, mapeo de estados, throttling de GPS | [`07-websocket-tracking.md`](07-websocket-tracking.md) |
| Autocomplete de direcciones y preview de mapa en el alta de pedido | [`05-cliente.md`](05-cliente.md) |
| Elegir recojo y entrega arrastrando el mapa bajo un pin fijo | [`16-mapa-indrive.md`](16-mapa-indrive.md) |
| Pagos Stripe vía Supabase Edge Functions | [`09-pagos.md`](09-pagos.md) |
| Pagos Yape/Plin con TAYPI (QR interoperable) | [`17-pagos-yape-plin.md`](17-pagos-yape-plin.md) |
| Historial solo completadas, cancelación audita y borra, tarifa editable | [`18-historial-cancelacion.md`](18-historial-cancelacion.md) |
| Modelo de recojo: sin presupuesto de producto, solo la tarifa; rename de estados y DW | [`19-modelo-recojo.md`](19-modelo-recojo.md) |
| Espera en el mapa: ondas, repartidores cerca, precio sugerido | [`20-espera-indrive.md`](20-espera-indrive.md) |
| Ofertas de los repartidores y elección del cliente; cómo se resuelve la carrera por un pedido | [`27-ofertas.md`](27-ofertas.md) |
| Seguridad: JWT, fuerza bruta, enumeración por tiempo, cabeceras, límites y PII | [`28-endurecimiento.md`](28-endurecimiento.md) |
| Avisos de error en la app: feedbackStore, traducción de ApiError, franja y handler global | [`29-errores-visibles.md`](29-errores-visibles.md) |
| Distancia al mandado en la lista del repartidor, y el filtro por región que queda pendiente | [`30-distancia-y-region.md`](30-distancia-y-region.md) |
| Recuperación de contraseña: token de un solo uso, anti-enumeración e invalidación de sesiones | [`31-recuperacion-contrasena.md`](31-recuperacion-contrasena.md) |
| Notificaciones in-app: toasts de estados, ofertas y chat por el canal del ciclo 29 | [`32-notificaciones-in-app.md`](32-notificaciones-in-app.md) |
| Push que suenan con la app cerrada: projectId de EAS, credenciales FCM, prioridad alta | [`36-push-real.md`](36-push-real.md) |
| Privacidad de la ubicación: dónde se difumina, dónde protege la autorización, y el historial sin purgar | [`37-privacidad-ubicacion.md`](37-privacidad-ubicacion.md) |
| Calificaciones, comentarios, perfil público del repartidor y stats reales en su perfil | [`34-clasificaciones.md`](34-clasificaciones.md) |
| Expiración de mandados, vuelta a la bolsa, relevo con el encargo en la calle, frenos de abuso y motivos de cancelación en el DW | [`38-topes-y-liberacion.md`](38-topes-y-liberacion.md) |
| Panel de administración: estado de cuenta, documentos del repartidor, acciones auditadas y las vistas del DW que nadie miraba | [`39-panel-admin.md`](39-panel-admin.md) |
| Fotos por el chat E2EE: clave por archivo dentro del sobre cifrado, y por qué el servidor no puede validar el contenido | [`41-fotos-chat.md`](41-fotos-chat.md) |
| Sanciones con plazo: cooldown al repartidor que abandona, suspensión temporal, push al admin y los dos rate limits rotos | [`43-sanciones-con-plazo.md`](43-sanciones-con-plazo.md) |
| Qué hace falta para operar legalmente en Perú: empresa, datos personales, libro de reclamaciones, DS 006-2025-MTC | [`33-legal-peru.md`](33-legal-peru.md) |
| Courier: la raya de la SBS, el pago partido en dos con float cero, el comercio que no puede rechazar, rubros regulados, reembolsos con comprobante e idempotencia del dinero | [`44-mandaditos-courier.md`](44-mandaditos-courier.md) |
| Pedido rápido: el comercio sin cocina despacha a la flota al confirmarse, en vez de hacer esperar dos tramos en serie | [`63-pedido-rapido.md`](63-pedido-rapido.md) |
| Foto de perfil: subida, caché local y el avatar en perfil, sidebar y portadas (el admin no) | [`64-foto-perfil.md`](64-foto-perfil.md) |
| Inicio de sesión con Google: librerías, client IDs, las tres SHA-1, verificación del idToken y lo que exige Play Console | [`65-login-google.md`](65-login-google.md) |
| Borrado de cuenta: la lápida en vez del DELETE, qué se conserva y por qué, la página pública que exige Play y la bandeja del panel | [`66-borrado-cuenta.md`](66-borrado-cuenta.md) |
| Política de privacidad escrita contra lo que el código hace, y el rastro de ubicación que ahora caduca a los 90 días | [`67-privacidad-y-retencion.md`](67-privacidad-y-retencion.md) |
| Las ofertas de Courier llegaban solo a quien tuviera abierta la pantalla de seguimiento; ahora el cliente sigue sus pedidos desde que arranca la app | [`68-ofertas-fuera-del-seguimiento.md`](68-ofertas-fuera-del-seguimiento.md) |
| La oferta entrante se planta sobre cualquier pantalla y se puede elegir ahí mismo; la push lleva al seguimiento y la cuenta atrás deja de mentir | [`69-oferta-en-pantalla.md`](69-oferta-en-pantalla.md) |
| Precio sugerido por distancia y hora, con piso, sugerido y aviso de "pagás de más", y el badge de S/ por km | [`70-precio-por-distancia.md`](70-precio-por-distancia.md) |
| La aceptación de términos queda registrada con su versión, la cláusula de cancelación tardía se escribe, y la retención del GPS deja de prometer el triple de lo que guarda | [`71-aceptacion-y-retencion.md`](71-aceptacion-y-retencion.md) |
| Repartidores y comercios aceptan sus propias addendas —custodia, traspaso, comisión— con una compuerta que no deja usar la app sin aceptar | [`72-terminos-repartidor-comercio.md`](72-terminos-repartidor-comercio.md) |
| El precio usa la distancia real de la ruta en vez de la línea recta, acotada para que nadie la manipule, y los kilómetros se ven sobre el mapa | [`73-distancia-real.md`](73-distancia-real.md) |
| La razón social no era una S.A.C.: marca y proveedor separados, y el nombre sale de una variable | [`74-razon-social.md`](74-razon-social.md) |
| Sonidos propios de notificación y de cobro, con canal de Android nuevo | [`75-sonidos-de-marca.md`](75-sonidos-de-marca.md) |
| Verificación de correo por código, ZeptoMail para que el correo salga, y cómo encaja Google — plan sin implementar | [`76-verificacion-de-correo.md`](76-verificacion-de-correo.md) |
| Términos 2026-09-25: la cláusula de cancelación tardía se queda y se ve, con constancia al cancelar; Libro a 15 días, con apoderado y constancia por correo; registro MTC del repartidor | [`77-terminos-2026-09-25.md`](77-terminos-2026-09-25.md) |
| Producción en Railway: backend y Postgres propios, migración desde Supabase sin pérdidas y dominio `api.mandaditos.codigma.pe` | [`78-railway-produccion.md`](78-railway-produccion.md) |
| Lanzamiento en Google Play: prueba cerrada publicada, lo que falta para los 14 días y el acceso a producción | [`79-lanzamiento-play.md`](79-lanzamiento-play.md) |
| Calidad y seguridad: tokens en SecureStore, logout que revoca, access token corto, pruebas y CI, cliente API y listas virtualizadas | [`80-calidad-y-seguridad.md`](80-calidad-y-seguridad.md) |
| Cobro de Courier con Mercado Pago Split 1:1: el dinero va directo al comercio (Culqi descartado) | [`81-mercadopago-split.md`](81-mercadopago-split.md) |
| Integración con Comandas Codigma: la comanda sale sola por las comanderas y la carta se sincroniza sin perder datos — en producción (2026-10-24) | [`82-integracion-comandas.md`](82-integracion-comandas.md) |
| Grupos, cartas y locales: franquicias y restaurantes con varios conceptos, base del plan 82 — en producción (2026-10-24) |  [`83-grupos-cartas-y-locales.md`](83-grupos-cartas-y-locales.md) |
| La app con cartas y locales (paso 5 del 83): tarjeta por carta, local automático, carrito por carta, carta en el pedido y opciones del local — plan sin implementar | [`84-app-cartas-y-locales.md`](84-app-cartas-y-locales.md) |
| Alta de repartidores desde el panel: el registro público queda solo para clientes y el repartidor crea su contraseña con un enlace que se comparte por correo o por WhatsApp — plan sin implementar | [`85-alta-repartidores.md`](85-alta-repartidores.md) |
| Finanzas en el panel: cuánto ganó cada repartidor y cada comercio, cuánto entra a la plataforma y qué está trabado; arreglo de `v_rendimiento_conductores` — plan sin implementar | [`86-finanzas-admin.md`](86-finanzas-admin.md) |
| Un repartidor puede pasar a modo cliente y volver, y el admin convierte la cuenta de un cliente en repartidor (`is_driver` + `POST /auth/switch-role`) — implementado | [`89-cambio-de-rol.md`](89-cambio-de-rol.md) |
| Inicio de sesión con Google: `POST /auth/google` y `/auth/google/link`, migración `86`, botón en login y registro — implementado, falta configurar Google Cloud y las variables | [`90-login-google.md`](90-login-google.md) |
| Correos con diseño: una plantilla HTML con la paleta de la app, sin adornos, y el texto plano de respaldo — plan sin implementar | [`87-correos-con-diseno.md`](87-correos-con-diseno.md) |
| Pulido visual: la barra de tres botones de Android, contraste de texto, tipografía NunitoSans en todo el texto y lector de pantalla — implementado | [`88-pulido-visual.md`](88-pulido-visual.md) |
| Variables de entorno y deploy (sin URLs hardcodeadas) | [`13-deploy.md`](13-deploy.md) |
| Mapas MapLibre + OpenFreeMap, rutas navegables, geocoding gratuito | [`14-maplibre-migration.md`](14-maplibre-migration.md) |
| Teléfono de contacto y chat cifrado de punta a punta | [`15-chat.md`](15-chat.md) |
| Diagnóstico de Socket.IO en React Native (URL polyfill) | [`../DEBUG_SOCKET_IO.md`](../DEBUG_SOCKET_IO.md) |
