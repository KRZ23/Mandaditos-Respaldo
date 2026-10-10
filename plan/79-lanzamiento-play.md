# Ciclo 79 — Lanzamiento en Google Play: prueba cerrada, piloto y acceso a producción

> **Estado: en curso (actualizado 2026-10-09).** La app está publicada en **prueba cerrada (Alpha)** para Perú
> desde el 2026-09-28. La **versión 3** (todo lo de los PRs #6 a #10) está **en revisión de Google**
> desde el 2026-10-09. Para salir a producción, Google exige 12 testers inscritos durante 14 días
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
- **2026-10-09 — build `production` 1.0.0 (versionCode 3)** desde `main` en `8fc2f68` (PRs #6 a #10),
  con `pk_test` de Culqi (decisión del dueño: no hay acceso al comercio real todavía). Build EAS
  `6cc9acb5-38cf-4079-8de4-c3621967d4f4`. Subida a mano a Play Console.
- La cuenta de servicio de FCM es `firebase-adminsdk-fbsvc@mandaditos-pe.iam.gserviceaccount.com`.
  `eas submit` no se configuró: hace falta darle acceso en Play Console, activar la Google Play
  Android Developer API en `mandaditos-pe` y completar `submit.production` en `eas.json`. Por ahora
  las subidas son manuales.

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
- **Clasificación del contenido**: chat con texto y fotos, contenido en línea (menús), ubicación
  compartida con otros usuarios, sin productos digitales. **2026-10-09:** cuestionario nuevo con
  "bloquear usuarios" y "denunciar usuarios o contenido" en **Sí** (el #7 los trajo), enviado en la
  misma revisión que la versión 3.
- **2026-10-09 — versión 3 (1.0.0) a la prueba cerrada**, directo (sin pasar por la prueba
  interna), lanzamiento completo. **En revisión.** La publicación administrada está desactivada:
  al aprobarse se publica sola. Los testers siguen inscritos; solo tienen que actualizar.
- **Público objetivo**: 18 años o más. **Anuncios**: no. **ID de publicidad**: no.
- **Seguridad de los datos**: importada por CSV. 14 tipos, todos "solo recopilados" (Culqi, Expo/FCM
  y el correo son proveedores de servicios, no terceros); la información de pago es efímera.

### Código (PRs #4 a #10)

| PR | Qué | Estado |
|---|---|---|
| #4, #5 | Migración a Railway y `TRUST_PROXY=2` (ver plan 78) | Mergeados y en producción |
| #6 | Ícono con fondo blanco; `/privacidad` y `/borrar-cuenta` en tuteo y sin "Mandaditos, de Mandaditos"; `AGENTS.md` con la base local para pruebas; planes 78 y 79 | Mergeado 2026-10-09 |
| #7 | **Reportar y bloquear en el chat** (menú ⋮, motivos, mensajes adjuntos opcionales; el bloqueo corta chat, lista de disponibles, ofertas y anuncios; bandeja "Reportes" en el admin). **Permiso de notificaciones** al ponerse En Línea. **Correo por Zoho CPaaS** en vez de Resend | Mergeado 2026-10-09 |
| #8 | **Verificación de correo por código** en el registro (plan 76, fase B): código de 6 dígitos en HMAC, 10 min, 5 intentos, reenvío cada 2 min; aviso al dueño real si el correo ya existe; el reset de contraseña verifica; barrido de cuentas sin verificar a los 7 días; pantalla "Confirma tu correo" | Mergeado 2026-10-09 (ver "Incidente" abajo) |
| #9 | Evidencias e informe APF2; **bcrypt nativo** en vez de `bcryptjs` (no bloquea el event loop); solo un cliente crea mandados y nadie oferta por uno suyo; schema 74 | Mergeado 2026-10-09 |
| #10 | **Ciclo 80, fase 1** ([plan 80](80-calidad-y-seguridad.md)): tokens en SecureStore, `POST /auth/logout` que revoca, acceso de 15 min (en transición con 7 días, ver abajo), limpieza de datos locales al cerrar sesión | Mergeado 2026-10-09 |

Pruebas: cada PR se probó contra una **base local desechable**, sin `push_tokens` y con el correo
en consola. #7: 26 casos. #8: los 7 del plan 76 más los bordes. Backend y app compilan. La
interfaz nueva (menú del chat, pantalla de reportes, pantalla del código) **no se probó en un
dispositivo**: se ve en la próxima build.

### Producción (Railway)

- **Schema 72** (reportes y bloqueos) **aplicado** el 2026-09-29, con autorización del dueño (la
  base es provisional para la prueba). Verificado en solo lectura: 2 tablas, 16 columnas,
  17 constraints, 5 índices, RLS; pg_cron sigue con sus 2 jobs.
- **Correo**: variables `ZEPTOMAIL_URL`, `MAIL_FROM=no-reply@codigma.pe` y `MAIL_FROM_NAME`
  creadas. `ZEPTOMAIL_TOKEN` **definida en vivo** (comprobado el 2026-10-09). El envío real desde
  producción todavía no se probó.
- **Correo probado** desde local con la misma clave: llegó a la bandeja principal de Gmail.
- **Schema 73** (verificación de correo) **aplicado** el 2026-10-09 con proxy TCP temporal, en una
  transacción, con el ok del dueño. El 72 ya estaba (`IF NOT EXISTS` lo omitió).
- **Schema 74** (RLS en `driver_shift_subscriptions` y `account_deletion_requests`; `REVOKE` de
  las 12 `fn_*` a `PUBLIC`) **aplicado** el 2026-10-09, primero en local y luego en producción.
  El backend y `pg_cron` usan `postgres`, dueño de todo: no cambia nada para ellos. pg_cron sigue
  con 2 jobs. Proxy borrado en los dos casos.
- **bcrypt nativo** (#9) verificado en producción: carga al arrancar y el login responde 401.
- **`JWT_EXPIRES_IN=7d`** en el servicio `backend`: transición del ciclo 80 mientras la prueba
  cerrada tenga builds viejos. Cómo cerrarla: plan 80, "Transición en producción".
- **`/auth/logout`** probado en producción: 204, y el refresh posterior da 401.

### Incidente 2026-10-09: login caído unos 40 minutos

El #8 se mergeó **sin aplicar antes el schema 73** (el punto 1.2 lo advertía). El login nuevo
lee `users.email_verification_required` y respondía **500 a todos**, desde el despliegue del #8
(23:53 UTC, 18:53 Lima) hasta aplicar el 73 (alrededor de las 00:33 UTC, 19:33 Lima). Se detectó
probando un login con credenciales falsas antes de mergear el #9.

**Regla desde ahora:** las migraciones se aplican a mano y no hay nada que las corra al
desplegar. Un PR con un archivo nuevo en `backend/src/schema/` **no se mergea** hasta que ese
schema esté en producción. Después de cada merge, comprobar `/health` **y** un login falso (401).

## Pendiente

### 1. Para poner en producción lo que ya está hecho

| # | Qué | Quién |
|---|---|---|
| 1.1 | ~~Aplicar el cambio staged de `ZEPTOMAIL_TOKEN`~~ La variable está en vivo. **Falta probar** que el correo del código llegue desde producción (registrarse con una cuenta nueva) | D |
| 1.2 | ~~Aplicar el schema 73 antes de mergear el #8~~ Aplicado **después** del merge, con el login caído unos 40 min (ver "Incidente") | Hecho |
| 1.3 | ~~Mergear #6 → #7 → #8~~ Mergeados, y también #9 y #10 | Hecho |
| 1.4 | Comprobado: deploy, `/health`, login (401) y `/auth/logout`. **Falta en un teléfono:** reportes, bloqueo y el correo del código | C (lo de producción) / D (teléfono) |
| 1.5 | **Culqi — llave pública** fija en `mobile/src/hooks/useCulqi.ts` (`pk_test`). Se buildeó así a propósito: no hay acceso al comercio real. Pasarla a `eas.json` cuando llegue la `pk_live` | C, cuando haya `pk_live` |
| 1.6 | ~~Build `production` con todo~~ versionCode 3, **en revisión** en la prueba cerrada (se saltó la prueba interna) | Hecho, esperando aprobación |
| 1.7 | ~~Clasificación del contenido~~ Enviada con la versión 3 | Hecho |
| 1.8 | Cuando Google apruebe la versión 3: **avisar a los testers que actualicen** desde Play Store | D |
| 1.9 | Cuando ningún tester siga con el versionCode 2: **cerrar la transición del ciclo 80** (borrar `JWT_EXPIRES_IN` en Railway; pasos en el plan 80) | D + C |

### 2. Lo que puede hacer que Google rechace el acceso a producción

| # | Qué | Quién |
|---|---|---|
| 2.1 | **Cuenta de repartidor de los revisores con turno vigente** mientras dure cada revisión (los turnos duran 24 h) | D (+C) |
| 2.2 | **Cuentas de los revisores ya verificadas** (o anteriores al #8): si no, esperan un código que llega a un buzón que no es suyo | D |

### 3. El requisito de los 14 días

| # | Qué | Quién |
|---|---|---|
| 3.1 | **12 o más testers** que hayan aceptado la invitación en la prueba cerrada (mejor 15). El conteo empieza cuando hay 12 inscritos y nadie debe salirse | D |
| 3.2 | **Uso real**: algunos pedidos completos por semana, repartiendo roles (clientes, 2-3 repartidores, 1-2 comercios) | D |
| 3.3 | **Guardar los comentarios** de los testers: sirven para el cuestionario de acceso a producción | D |
| 3.4 | Pasados los 14 días: **Solicitar acceso a producción** desde el Panel | D |

Subir versiones nuevas durante los 14 días **no reinicia el conteo**.

### 4. Para que el piloto cobre y sea seguro

| # | Qué | Quién |
|---|---|---|
| 4.1 | **Culqi en vivo — backend**: `CULQI_SECRET_KEY` con la `sk_live` en Railway (hoy `sk_test`: ningún pago con tarjeta cobra dinero real) | D |
| 4.2 | **Webhook de Culqi**: `https://api.mandaditos.codigma.pe/webhooks/culqi` en el panel de Culqi | D |
| 4.3 | **Backups** de Postgres y del volumen `backend-uploads` (la API responde "Not Authorized": hace falta rol admin en el workspace) | D o Eduardo |
| 4.4 | Contraseña fuerte para `driver@mandaditos.pe`: el 2026-10-09 **seguía entrando en producción con `password123`** | D |
| 4.5 | Cancelar el pedido de prueba "1x Pollo entero" (Pollería El Buen Sabor) | D |
| 4.6 | Comprobar que `soporte.mandaditos@codigma.pe` **recibe** correos (está en la ficha pública; CPaaS solo envía) | D |

### 5. Inicio de sesión con Google (plan 76, fase C)

Destrabado: el AAB ya se subió (existe la SHA-1 de Play App Signing) y la fase B está hecha.

| # | Qué | Quién |
|---|---|---|
| 5.1 | Google Cloud: pantalla de consentimiento en **producción** (nombre, logo, soporte, política de privacidad) | D |
| 5.2 | **Client IDs**: Web (backend) y Android (`pe.mandaditos.app`) con 3 SHA-1: Play App Signing (Play Console → Integridad de la app), llave de subida de EAS (`eas credentials`) y debug | D (la de debug, C) |
| 5.3 | Backend `POST /auth/google` (verifica el `idToken` con Google), esquema `google_sub`, `password_hash` opcional, correo único sin mayúsculas; app con `react-native-nitro-google-signin`; solo **clientes** | C |
| 5.4 | Play Console: **OAuth** en los métodos de creación de cuenta; la política de privacidad menciona Google | D + C |

### 6. Desarrollo local y limpieza

| # | Qué | Quién |
|---|---|---|
| 6.1 | ~~Vaciar `push_tokens`~~ Vaciados el 2026-10-09 (eran 7). **Falta** apuntar `DATABASE_URL` de `backend/.env` a la de `backend/.env.docker`: sigue en Supabase | C, con el ok del dueño |
| 6.2 | Limpiar restos de Supabase: `SUPABASE_*` en los `.env` y `mobile/src/config/supabase.ts` | C |
| 6.3 | `AGENTS.md` dice que ningún agente escribe en producción. Excepciones autorizadas por el dueño: el 72 (2026-09-29) y el 73 y el 74 (2026-10-09), siempre con proxy temporal que se borra al terminar. Ajustar la regla si se relaja durante la prueba | D decide |
| 6.4 | La CLI de Railway quedó vinculada en `backend/` (proyecto Mandaditos, `production`) | Informativo |

Decisiones ya tomadas: Supabase se deja pausar solo; los 5 uploads de prueba no se copian al
volumen; verificación de correo con las recomendaciones del plan 76 (borrar sin verificar a los 7
días, comercios del admin exentos, avisar al dueño real).

## Orden sugerido

1. ~~Correo, schema 73, merges #6 a #10, build y clasificación~~ Hecho el 2026-10-09.
2. Esperar la aprobación de la versión 3 → avisar a los testers (1.8) → probar en un teléfono
   reportes, bloqueo y el correo del código (1.1, 1.4).
3. Cambiar la contraseña de `driver@mandaditos.pe` (4.4) antes de sumar testers.
4. Cuando todos actualicen: cerrar la transición del ciclo 80 (1.9).
5. En paralelo: 12 testers (3.1), cuentas de revisores (2.x), backups (4.3), Google Cloud (5.1, 5.2).
6. Cuando haya comercio real de Culqi: `pk_live` en `eas.json` (1.5), `sk_live` y webhook (4.1, 4.2)
   y una build nueva.
7. 14 días de piloto con uso real → solicitar acceso a producción.

## Datos de referencia

| | |
|---|---|
| Railway | Workspace "Eduardo Paiva's Projects", proyecto `Mandaditos` (`36506fe8-1cbb-4807-8d7a-1debd03e62fb`): servicios `backend` y `Postgres` |
| API | `https://api.mandaditos.codigma.pe` (respaldo: `backend-production-19e4.up.railway.app`) |
| Landing | `https://mandaditos.codigma.pe` (Libro: `/#/reclamaciones`) |
| EAS | Proyecto `@krz23/mandaditos` (`302e2516-c8a7-449f-a95f-641852acb590`) |
| Play | Paquete `pe.mandaditos.app` |
| Base local | `mandaditos-pg-local`, `127.0.0.1:55432`, credenciales en `backend/.env.docker` |
