# Contenido 1 · Levantamiento de observaciones del APF1

> **Falta completar con las observaciones del docente.** No están en ningún documento del
> repositorio ni en `Informe_APF1_Mandaditos.pdf`. Cuando el equipo las tenga, van en la tabla 1.1
> con el mismo formato. La tabla 1.2 ya está completa: son los pendientes que el propio informe del
> APF1 declaró, con su estado actual.

## 1.1 Observaciones recibidas en el APF1

| # | Observación del docente | Acción correctiva aplicada | Estado | Evidencia |
|---|---|---|---|---|
| O-1 | *(completar)* | | | |
| O-2 | *(completar)* | | | |
| O-3 | *(completar)* | | | |

## 1.2 Pendientes declarados en el informe APF1 y su estado

| Pendiente en el APF1 | Antes (APF1, 9 sep) | Después (APF2, 7 oct) | Estado | Evidencia |
|---|---|---|---|---|
| Despliegue productivo | "Piloto con 7 repartidores; pendiente de despliegue productivo" | Backend y base en Railway, `https://api.mandaditos.codigma.pe` con TLS 1.3; app en la prueba cerrada de Google Play | **Cerrado** | `6-despliegue.md` · `docs/01-despliegue.md` |
| Dependencia de Supabase como proveedor de base | Base en Supabase y backend en la PC del equipo, expuesto con ngrok | Postgres propio en Railway, en la misma red privada que el backend; Supabase queda como respaldo | **Cerrado** | Plan 78 · conteos idénticos en las 49 tablas |
| R1: copia del almacén de firmas (pendiente) | Sin copia fuera del repositorio | Keystore guardado por EAS y Play App Signing activo | **Cerrado** | Plan 79 |
| R5: inscripción del banco de datos (Ley 29733), "bloquea el despliegue" | Pendiente | Política de privacidad publicada en `/privacidad`, borrado de cuenta, retención automática. La inscripción ante la ANPD depende del titular | **Parcial**: por confirmar | `3-seguridad.md` §3.4 |
| R9: cuenta de la pasarela de pago | Vigente | Culqi integrado en modo prueba | Abierto | Plan 79, punto 3 |
| Acuerdos de la retrospectiva del sprint 2 | 4 acuerdos | Medible en el repositorio: el de "no integrar varios ciclos el mismo día" **no se cumplió** (27 commits el 17 de septiembre). Los otros tres, por confirmar con el equipo | Parcial | `4-retrospectiva-sprint4.md` |
| Pruebas: "la verificación de tipos no sustituye a ejecutar el programa" | Guiones de verificación por ciclo | Batería automática: 44 casos funcionales, 31 de seguridad, 5 escenarios de carga y controles de la base, contra el mismo build que producción | **Cerrado** | `5-validacion.md` |

## 1.3 Comparativo antes / después

| Indicador | APF1 | APF2 |
|---|---|---|
| Entorno de ejecución | PC del equipo + ngrok | Railway, con dominio propio, TLS y healthcheck |
| Base de datos | Supabase | Postgres 17 propio, solo en la red privada |
| Disponibilidad medida | Sin medición | 0 errores 5xx en 4 911 peticiones (7 días) |
| App | APK de desarrollo | AAB firmado, en la prueba cerrada de Google Play |
| Pruebas automatizadas | Guiones por ciclo | 44 funcionales · 31 de seguridad · 5 de carga |
| Defectos con registro formal | No | 8 registrados, 4 corregidos |
| Capacidad medida | Sin medición | 250 usuarios simultáneos sin errores (p95 2,6 ms) |
