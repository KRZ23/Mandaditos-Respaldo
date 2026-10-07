# Contenido 5 · Validación del servicio

Todas las pruebas son automáticas y repetibles: `bash backend/perf/correr_todo.sh` reconstruye
desde cero la base de pruebas y corre la batería completa contra el mismo build que producción.

## 5.1 Casos de prueba funcionales

**44 casos, 44 aprobados.** La tabla completa, con el resultado obtenido y el tiempo de cada caso,
está en `casos_funcionales.md` (script: `backend/perf/escenarios/07_funcional.js`).

Los casos recorren un mandado real de punta a punta, en orden: cada uno deja el estado que
necesita el siguiente.

| Módulo | Casos | Qué cubre |
|---|---:|---|
| Autenticación | 8 | Registro, duplicado sin revelar la cuenta, contraseña corta, login correcto y errado, perfil, renovación y reuso del refresh token |
| Mandados | 10 | Cotización, tarifa bajo el mínimo, crear, segundo mandado activo, leer, listar, subir la tarifa, cancelar; repartidor y comercio no pueden crear |
| Repartidor | 4 | En línea sin turno (403) y con turno, bolsa de mandados, cliente fuera de la bolsa |
| Ofertas | 3 | Ofertar, ver ofertas, aceptar |
| Entrega | 12 | Otro repartidor no puede mover el mandado, transición inválida, recojo, en camino, código de entrega (sin código, errado, correcto), entregado, confirmación y calificación |
| Administración | 2 | Listar usuarios, suspender (la sesión se corta al instante) |
| Courier | 5 | CRUD de la carta del comercio, un cliente no puede editarla, catálogo cercano |

Ejemplo, el recorrido feliz completo:

| ID | Caso | Esperado | Obtenido |
|---|---|---|---|
| CP-11 | Crear un mandado | 201 en `PENDING_ASSIGNMENT` | 201 |
| CP-17 | El repartidor se pone en línea con turno activo | 200 | 200 |
| CP-20 | El repartidor oferta | 201 | 201 |
| CP-22 | El cliente acepta la oferta | 200 y `ASSIGNED` | 200 |
| CP-25 | Llega al punto de recojo | 200 y `PICKED_UP` | 200 |
| CP-26 | Sale hacia la entrega | 200 y `IN_TRANSIT` | 200 |
| CP-27 | El cliente genera el código de entrega | 201 con 6 dígitos | 201 |
| CP-30 | El repartidor presenta el código correcto | 200 | 200 |
| CP-31 | Marca el mandado como entregado | 200 y `DELIVERED` | 200 |
| CP-33 | El cliente confirma la recepción | 200 y `COMPLETED_CONFIRMED` | 200 |
| CP-34 | El cliente califica al repartidor | 201 | 201 |

## 5.2 Pruebas no funcionales

| ID | Tipo | Prueba | Criterio | Resultado | Estado |
|---|---|---|---|---|---|
| NF-01 | Rendimiento | Carga: 50 usuarios simultáneos, 4,5 min | p95 < 500 ms, errores < 1 % | p95 2,27 ms · 0 % en 18 860 peticiones | Aprobado |
| NF-02 | Rendimiento | Estrés: escalones hasta 250 usuarios | p95 < 2 s, errores < 5 % | p95 2,58 ms · 0 % · 239 req/s de promedio | Aprobado |
| NF-03 | Rendimiento | Pico: de 10 a 300 usuarios en 10 s, todos iniciando sesión | errores < 5 % | 0 % · resto de la API p95 3,76 ms | Aprobado tras D-01 |
| NF-04 | Rendimiento | Pico con sesión ya abierta | errores < 5 % | 0 % · p95 8,65 ms | Aprobado |
| NF-05 | Seguridad | 31 comprobaciones: JWT, roles, IDOR, inyección, límites, cabeceras | 31/31 | 31/31 | Aprobado |
| NF-06 | Seguridad | Controles en Postgres: RLS, privilegios, hashes, `search_path` | Todo en verde | 49/49 tablas con RLS · 0 funciones públicas | Aprobado tras D-02 y D-03 |
| NF-07 | Disponibilidad | Producción, últimos 7 días (métricas de Railway) | 0 errores 5xx | 0 de 4 911 peticiones | Aprobado |
| NF-08 | Seguridad | TLS y cabeceras del dominio de producción | TLS 1.2+, HSTS, 301 a HTTPS | TLS 1.3 · HSTS 1 año · 301 | Aprobado |
| NF-09 | Rendimiento | Latencia desde Perú hasta producción | p95 < 800 ms | p95 1,42 s (p50 432 ms) | **No aprobado** (D-08) |

Detalle, gráficas y método en `docs/03-pruebas-rendimiento.md` y en el informe PDF.

## 5.3 Registro de defectos

| ID | Defecto | Detectado por | Severidad | Estado | Corrección |
|---|---|---|---|---|---|
| D-01 | Con 300 logins simultáneos, el 67 % no respondía y toda la API se iba a 14 s: `bcryptjs` hashea en el hilo principal | NF-03 (k6) | Alta | **Corregido** | `bcrypt` nativo (commit `56de385`). 13,2 % → 0 % de errores |
| D-02 | Tras la migración a Railway, 12 funciones internas `fn_*` quedaron ejecutables por cualquier rol (`pg_restore --no-privileges` no restaura los `REVOKE`) | NF-06 (`verificar_bd.sql`) | Baja | **Corregido en el repo** | Schema 74, ensayado sobre un clon de producción. Falta aplicarlo en producción |
| D-03 | `driver_shift_subscriptions` y `account_deletion_requests` sin RLS | NF-06 | Baja | **Corregido en el repo** | Schema 74 |
| D-04 | Cualquier rol podía crear mandados: un repartidor creaba el suyo, ofertaba, se aceptaba y podía calificarse | Validación manual de la matriz de roles | Media | **Corregido** | `POST /orders` exige CLIENT y la oferta se rechaza si el mandado es propio (commit `51bb741`). Verificado con CP-43 y CP-44 |
| D-05 | El webhook de Culqi compara las credenciales con `!==` y no en tiempo constante | Revisión de código | Baja | Abierto | Usar `crypto.timingSafeEqual` |
| D-06 | Las columnas `TIMESTAMP` sin zona se guardan en UTC, pero `pg` las lee en hora de Lima: la API devuelve `orders.createdAt`, `deliveries.*` y las fechas de las calificaciones con **5 horas de adelanto** | Evidencia CRUD (la base dice 07:12 UTC y la API 12:12Z) | Media | Abierto | `types.setTypeParser(1114, s => new Date(s + 'Z'))` en `db.ts`, verificando las pantallas que muestran fechas |
| D-07 | El JWT y el refresh token se guardan en `AsyncStorage`, no en `expo-secure-store` | Revisión de código | Media-baja | Abierto | Moverlos a `SecureStore`, como ya está la llave del chat |
| D-08 | p95 de 1,4 s desde Perú: el borde está en São Paulo pero el servidor en California | NF-09 | Media | Abierto | Mover el backend y la base a la región este de EE. UU. |

**Resultados que parecían fallos y no lo eran.** En la primera ejecución fallaron 6 casos
funcionales. Revisados uno por uno, eran supuestos equivocados de la prueba, no defectos. Se
corrigió el caso y quedó documentado por qué el sistema hace lo que hace:

| Caso | Se esperaba | El sistema hace | Por qué es correcto |
|---|---|---|---|
| CP-02 | 409 al registrar un correo repetido | 400 genérico | Un "ese correo ya existe" permite averiguar quién está registrado |
| CP-34 | Calificar justo después de la entrega | 409 hasta que el cliente confirma la recepción | Solo se califica un pedido confirmado |
| CP-37 | La cuenta suspendida recibe 403 | 401 en el token y 403 en el login | Suspender sube `token_version` y mata la sesión al instante |
| CP-41 | 403 si un cliente edita una carta ajena | 404 | No se le confirma que el comercio exista |
| CP-42 | El comercio aparece en el catálogo | No aparecía a las 2 a. m. | Estaba fuera de su horario; se fijó un horario de 24 h para el comercio de prueba |

## 5.4 Resultados de la validación

- **Funcional:** 44 de 44 casos aprobados, cubriendo los 7 módulos y los 4 roles.
- **No funcional:** 8 de 9 aprobados. El único pendiente es la latencia desde Perú (D-08), que
  depende de la región del servidor y no del código.
- **Defectos:** 8 registrados; 4 corregidos (2 ya en el código y 2 en el schema 74, este último
  pendiente de aplicar en producción) y 4 abiertos con su corrección propuesta.
- **Producción:** 0 errores 5xx en los últimos 7 días.
