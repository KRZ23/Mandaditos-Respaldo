# Ciclo 79 — Lanzamiento en Google Play: prueba cerrada, piloto y acceso a producción

> **Estado: en curso (2026-09-29).** La app está publicada en **prueba cerrada (Alpha)** para Perú
> desde el 2026-09-28. Para salir a producción, Google exige 12 testers inscritos durante 14 días
> seguidos (cuenta personal creada después de noviembre de 2023) y luego un cuestionario de acceso.
> Viene del [plan 78](78-railway-produccion.md), que dejó el backend y la base en Railway.

Responsables: **C** = Claude (código), **D** = dueño (paneles, cuentas, decisiones).

## Hecho

### Build y firma

- Build `production` en EAS: **1.0.0 (versionCode 2)**, AAB, `appVersionSource: remote` con
  `autoIncrement` (cada build sube el versionCode sola).
- Keystore generada y guardada por EAS; **Play App Signing** activado (la de EAS queda como llave de subida).
- Credenciales de **FCM V1** verificadas en EAS: cuenta de servicio del proyecto Firebase
  `mandaditos-pe`, el mismo de `google-services.json`. Las push funcionan en builds de producción.
- La cuenta de servicio para `eas submit` es la misma; para usarla hay que darle acceso en Play
  Console (Usuarios y permisos).
- Manifiesto revisado en el APK compilado: **sin `AD_ID`**, sin SDK de anuncios ni de analítica.
  Aparecen `CAMERA` (expo-image-picker) y `MODIFY_AUDIO_SETTINGS` (expo-audio); ninguno pide declaración.

### Play Console

- App creada: paquete **`pe.mandaditos.app`**, nombre en la ficha **Mandaditos.pe**, gratis.
- **Prueba interna** con la versión 2.
- **Prueba cerrada — Alpha**: versión 2, país **Perú**, lista de testers "Mandaditos Tester",
  comentarios a `soporte.mandaditos@codigma.pe`. Publicada el 2026-09-28.
- **Ficha**: descripción breve y completa, ícono de 512 px, gráfico destacado de 1024×500 y
  6 capturas de 1080×1920 (los archivos están en `~/Descargas/play-store/` del dueño, no en el repo).
  Contacto: `soporte.mandaditos@codigma.pe` y `https://mandaditos.codigma.pe`.
- **Política de privacidad**: `https://api.mandaditos.codigma.pe/privacidad`.
- **Borrado de cuenta**: `https://api.mandaditos.codigma.pe/borrar-cuenta`.
- **Detalles de acceso**: la app pide login; cuentas de prueba para los revisores (sin la de admin).
- **Servicio en primer plano** (`FOREGROUND_SERVICE_LOCATION`): "uso compartido de la ubicación
  iniciado por el usuario", con video grabado en el emulador.
- **Ubicación en segundo plano**: propósito de la app, la función (seguimiento de la entrega y
  disponibilidad del repartidor) y un video de 31 s con la divulgación destacada, el permiso
  "Permitir todo el tiempo" y la notificación fija.
- **Funciones financieras**: ninguna (Culqi procesa pagos de un servicio; no es billetera ni
  transferencias).
- **Clasificación del contenido**: chat con texto y fotos, sin bloqueo ni denuncia (declarado
  así), contenido en línea (menús), ubicación compartida con otros usuarios, sin productos digitales.
- **Público objetivo**: 18 años o más. **Anuncios**: no. **ID de publicidad**: no.
- **Seguridad de los datos**: importada por CSV. 14 tipos, todos "solo recopilados" (Culqi, Expo/FCM
  y el correo son proveedores de servicios, no terceros); la información de pago es efímera.

### Código (PRs #4 a #6)

- #4 y #5 mergeados: ver plan 78 (Railway, `TRUST_PROXY=2`).
- **#6, abierto**: ícono con fondo blanco (`icon.png` y fondo del ícono adaptativo), páginas
  legales en tuteo y sin el "Mandaditos, de Mandaditos" repetido, y `AGENTS.md` con la base local
  para pruebas y producción solo a través de las builds.

## Pendiente

### 1. Lo que puede hacer que Google rechace el acceso a producción

| # | Qué | Quién | Por qué |
|---|---|---|---|
| 1.1 | ~~Reportar y bloquear en el chat~~ **Implementado (PR #7)**: menú ⋮ en el chat, reporte con motivo, detalle y mensajes adjuntos opcionales, bloqueo que corta chat, ofertas y anuncios, y bandeja "Reportes" en el panel admin. Schema 72 aplicado en producción el 2026-09-29 (con autorización del dueño: la base es provisional para la prueba). Falta: build, y actualizar en Play Console la clasificación ("bloquear" y "denunciar": **Sí**) | C → D | La política de contenido generado por usuarios exige ambos dentro de la app |
| 1.2 | ~~Pedir `POST_NOTIFICATIONS` al ponerse En Línea~~ **Implementado (PR #7)**. Llega con la próxima build | C | Sin ese permiso, en Android 13+ la notificación del servicio de ubicación no se ve |
| 1.3 | **Turno vigente para la cuenta de repartidor de los revisores** | D (+C) | Los turnos duran 24 h y una revisión puede tardar días. Sin turno, el revisor no puede ponerse En Línea |

### 2. El requisito de los 14 días

| # | Qué | Quién |
|---|---|---|
| 2.1 | **12 o más testers** que hayan aceptado la invitación en la prueba cerrada (mejor 15). El conteo empieza cuando hay 12 inscritos y nadie debe salirse | D |
| 2.2 | **Uso real**: algunos pedidos completos por semana, repartiendo roles (clientes, 2-3 repartidores, 1-2 comercios) | D |
| 2.3 | **Guardar los comentarios** de los testers: sirven para el cuestionario de acceso a producción | D |
| 2.4 | Pasados los 14 días: **Solicitar acceso a producción** desde el Panel | D |

Subir versiones nuevas durante los 14 días **no reinicia el conteo**. Flujo: build con EAS →
prueba interna → prueba cerrada.

### 3. Para que el piloto funcione de verdad

| # | Qué | Quién | Estado |
|---|---|---|---|
| 3.1 | **Culqi en vivo — app**: la llave pública está fija en `mobile/src/hooks/useCulqi.ts` y es `pk_test`. Pasarla a `eas.json` | C | Ningún pago con tarjeta cobra dinero real hoy |
| 3.2 | **Culqi en vivo — backend**: `CULQI_SECRET_KEY` con la `sk_live` en Railway | D | Hoy es `sk_test` |
| 3.3 | **Webhook de Culqi**: `https://api.mandaditos.codigma.pe/webhooks/culqi` en el panel de Culqi | D | Sin confirmar |
| 3.4 | ~~Correo~~ **Implementado (PR #7)**: envío por Zoho CPaaS desde `no-reply@codigma.pe`. Probado el 2026-09-29: llegó a la bandeja principal de Gmail. Falta pegar la clave en `ZEPTOMAIL_TOKEN` de Railway (hoy tiene el marcador) | D | Hasta que se mergee y tenga la clave, recuperar la contraseña no envía nada |
| 3.5 | **Backups**: Postgres y volumen `backend-uploads`, diarios, semanales y mensuales | D o Eduardo | La API responde "Not Authorized": hace falta rol admin en el workspace |
| 3.6 | Contraseña fuerte para `driver@mandaditos.pe` | D | Hoy es débil |
| 3.7 | Cancelar el pedido de prueba "1x Pollo entero" (Pollería El Buen Sabor) | D | Aparece a los repartidores |
| 3.8 | Comprobar que `soporte.mandaditos@codigma.pe` **recibe** correos | D | Está en la ficha pública; ZeptoMail solo envía |

### 3b. Verificación de correo (plan 76, fase B)

**Implementada (PR #8).** El registro manda un código de 6 dígitos y la sesión se abre al
confirmarlo. Las cuentas existentes no cambian. Probado contra una base desechable: todos los casos
del plan 76 y los bordes (reuso de cuentas sin verificar, aviso al dueño real, reset que verifica,
barrido de 7 días, tiempos parejos). Falta: aplicar el schema 73 en producción antes de mergear, y
la build. Es la base de la fase C (Google).

### 4. Desarrollo local

| # | Qué | Quién |
|---|---|---|
| 4.1 | Vaciar `push_tokens` en `mandaditos-pg-local` y apuntar `DATABASE_URL` de `backend/.env` a la de `backend/.env.docker`. Hoy sigue apuntando a Supabase | C, con el visto bueno del dueño |
| 4.2 | Limpiar restos de Supabase: `SUPABASE_*` en los `.env` y `mobile/src/config/supabase.ts` | C |

### 5. Menor

- Mergear el **PR #6** (D).
- Supabase se deja pausar solo (decisión del 2026-09-29).
- Los 5 uploads de prueba no se copian al volumen (decisión del dueño).
- Mejoras opcionales: capturas más nítidas o del lado del repartidor, sacadas del emulador.

## Orden sugerido

1. C implementa 1.1, 1.2 y 3.1 en un PR; D lo mergea junto con el #6.
2. **Una sola build** `production` con todo eso y el ícono blanco → prueba interna → prueba cerrada.
3. En paralelo, D junta los 12 testers y resuelve 3.2 a 3.8.
4. 14 días de piloto con uso real → solicitar acceso a producción.

## Datos de referencia

| | |
|---|---|
| Railway | Workspace "Eduardo Paiva's Projects", proyecto `Mandaditos` (`36506fe8-1cbb-4807-8d7a-1debd03e62fb`): servicios `backend` y `Postgres` |
| API | `https://api.mandaditos.codigma.pe` (respaldo: `backend-production-19e4.up.railway.app`) |
| Landing | `https://mandaditos.codigma.pe` (Libro: `/#/reclamaciones`) |
| EAS | Proyecto `@krz23/mandaditos` (`302e2516-c8a7-449f-a95f-641852acb590`) |
| Play | Paquete `pe.mandaditos.app` |
| Base local | `mandaditos-pg-local`, `127.0.0.1:55432`, credenciales en `backend/.env.docker` |
