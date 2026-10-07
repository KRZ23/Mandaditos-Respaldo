# 3. Pruebas de rendimiento (k6)

> Dos corridas completas con `backend/perf/correr_todo.sh` el 2026-10-07: la antigua
> (`bcryptjs`, en `resultados/antes-bcryptjs/`) y la vigente, después de la corrección de §3.5.
> Los reportes con gráficas están en `backend/perf/resultados/*.html` (se abren en el navegador).

## 3.1 Objetivo y método

Medir tiempos de respuesta, throughput y punto de quiebre del backend con el mismo build que
corre en Railway, simulando a los usuarios de la app.

**Por qué en local y no contra producción.** La app está en prueba cerrada con usuarios
reales. Una prueba de carga contra `api.mandaditos.codigma.pe` competiría con ellos, llenaría
la base de producción de datos falsos y activaría los límites anti-abuso. La carga se mide en
local con la misma imagen de Postgres y el mismo build; producción se mide aparte, con
lecturas públicas y 2 usuarios ([§3.6](#36-producción-latencia-real-desde-perú)), y con las métricas
reales de Railway ([01-despliegue §1.5](01-despliegue.md#15-estado-medido-de-producción-2026-10-07)).

| | Entorno de prueba |
|---|---|
| Backend | `npm run build` + `node dist/index.js` (igual que Railway), puerto 3100, `NODE_ENV=production` |
| Base | `mandaditos_k6`: base aislada en el contenedor `mandaditos-postgres-cron:17` (Postgres 17.11 + pg_cron, la imagen de producción), reconstruida desde los 71 archivos de `src/schema/` (0 fallos). Sin datos reales ni push tokens |
| Datos | 20 clientes, 10 repartidores, 1 comercio con su carta (seed del schema 42) |
| Máquina | Laptop del equipo: 4 núcleos, 15 GB RAM, Linux. **Compartida** con otras aplicaciones durante la corrida, así que los números son conservadores |
| Herramienta | k6 v0.54.0 |
| IP por usuario | Cada usuario virtual manda su propia IP en `X-Forwarded-For` (`TRUST_PROXY=1`), como cada teléfono llega con la suya a Railway. Sin esto, 250 usuarios saldrían de `127.0.0.1` y compartirían un solo contador de los límites anti-abuso |

### Qué hace cada usuario virtual

`backend/perf/lib/recorrido.js`. Dos de cada tres son clientes y uno es repartidor. La sesión se
abre una vez por usuario (como en la app, que guarda el token 7 días) y entre pantallas hay
pausas de 1 a 3 s, el tiempo de una persona leyendo.

| Cliente | Repartidor |
|---|---|
| `GET /health` | `GET /health` |
| `GET /auth/me` | `GET /auth/me` |
| `GET /orders` (mis mandados) | `GET /orders/available` (bolsa de mandados) |
| `GET /merchants?lat&lng` (comercios cercanos, Haversine en SQL) | `GET /orders/driver/active` |
| `GET /merchants/:id` (carta) | `GET /orders/driver/earnings` |
| `POST /pricing/quote` (precio sugerido) | `GET /drivers/me/stats` |

### Umbrales de aceptación

| Métrica | Umbral | Por qué |
|---|---|---|
| Errores HTTP | < 1 % | |
| Lecturas y cotización, p95 | < 500 ms | Por debajo se percibe inmediato |
| Lecturas y cotización, p99 | < 1 s | |
| Login, p95 | < 3 s | El login cuesta un bcrypt de 12 rondas **a propósito** (frena el ataque de diccionario). Medirlo con la vara de una lectura lo haría parecer un defecto |

## 3.2 Escenarios

| # | Escenario | Usuarios simultáneos | Duración | Pregunta |
|---|---|---|---|---|
| 01 | Humo | 3 | 30 s | ¿Responde todo, y en cuánto sin carga? |
| 02 | Carga | 0 → **50** → 0 | 4,5 min | ¿Cumple los umbrales con el uso esperado del piloto y margen? |
| 03 | Estrés | escalones de 50 hasta **250** | 6,5 min | ¿Dónde empiezan a degradarse los tiempos? |
| 04 | Picos (peor caso) | 10 → **300 en 10 s** → 10 | 3 min | 290 personas **inician sesión** a la vez |
| 04b | Picos (caso real) | 10 → **300 en 10 s** → 10 | 3 min | El mismo golpe, con sesiones ya abiertas |
| 05 | Seguridad | 1 | 1 iteración | 31 comprobaciones, ver [02-seguridad](02-seguridad.md) |
| 06 | Producción | 2 | 1 min | Latencia real desde Perú hasta Railway |

## 3.3 Resultados

Dos corridas completas en la misma máquina: la **antigua** (con `bcryptjs`, evidencia en
`resultados/antes-bcryptjs/`) y la **vigente**, después de la corrección de §3.5 (`resultados/`).
Las tablas por endpoint son de la corrida vigente.

| Escenario | Corrida | Peticiones | Throughput | Errores | p50 | p90 | p95 | Máx. | Umbrales |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| 01 Humo (3) | antigua | 153 | 4,8 req/s | 0 % | 1,65 ms | 2,58 ms | 2,95 ms | 3,9 ms | ✅ |
| | **vigente** | 171 | 5,1 req/s | **0 %** | 1,74 ms | 2,72 ms | 4,74 ms | 26 ms | ✅ |
| 02 Carga (50) | antigua | 18 674 | 68,5 req/s | 0 % | 1,31 ms | 2,12 ms | 4,03 ms | 308 ms | ✅ |
| | **vigente** | 18 860 | 69,2 req/s | **0 %** | 1,36 ms | 2,02 ms | **2,27 ms** | 23 ms | ✅ (p99 < 1 s también) |
| 03 Estrés (250) | antigua | 90 316 | 230 req/s | 0 % | 1,42 ms | 114,6 ms | 169,4 ms | 531 ms | ✅ |
| | **vigente** | 94 318 | **239 req/s** | **0 %** | 1,30 ms | 2,20 ms | **2,58 ms** | 83 ms | ✅ |
| 04 Picos, login masivo (300) | antigua | 1 518 | 8,0 req/s | 13,2 % | 3,86 s | 13,7 s | 14,2 s | 21,1 s | ❌ |
| | **vigente** | 33 174 | 180 req/s | **0 %** | 1,43 ms | 2,93 ms | **3,76 ms** | 22,6 s | ⚠️ solo el p95 del login |
| 04b Picos, con sesión (300) | antigua | 35 766 | 177 req/s | 0 % | 13,7 ms | 75,0 ms | 108,9 ms | 322 ms | ✅ |
| | **vigente** | 37 308 | 193 req/s | **0 %** | 1,99 ms | 4,32 ms | **8,65 ms** | 258 ms | ✅ |

Tiempos de lecturas y cotización (`tipo:api`). El login se reporta aparte:

| Escenario | Login p50 antigua | Login p50 vigente | Login p95 antigua | Login p95 vigente |
|---|---:|---:|---:|---:|
| 02 Carga | 377 ms | 307 ms | 402 ms | 350 ms |
| 03 Estrés | 446 ms | 308 ms | 552 ms | 377 ms |
| 04 Picos, login masivo | 60 s (timeout) | 8,2 s | 60 s (timeout) | 17,3 s |

### Por endpoint, carga de 50 usuarios (02, corrida vigente)

| Endpoint | p50 | p90 | p95 |
|---|---:|---:|---:|
| `GET /health` | 0,48 ms | 0,62 ms | 0,69 ms |
| `GET /auth/me` | 1,20 ms | 1,56 ms | 1,74 ms |
| `GET /orders` | 1,42 ms | 1,96 ms | 2,16 ms |
| `GET /orders/available` | 1,23 ms | 1,78 ms | 1,96 ms |
| `GET /orders/driver/active` | 1,47 ms | 2,09 ms | 2,31 ms |
| `GET /drivers/me/stats` | 1,29 ms | 1,85 ms | 2,04 ms |
| `GET /merchants/:id` | 1,71 ms | 2,36 ms | 2,66 ms |
| `GET /merchants` (Haversine en SQL) | 1,92 ms | 2,44 ms | 2,73 ms |
| `GET /orders/driver/earnings` | 1,54 ms | 1,95 ms | 2,13 ms |
| `POST /pricing/quote` | 1,48 ms | 1,87 ms | 2,07 ms |
| `POST /auth/login` (bcrypt 12) | 307 ms | 337 ms | 350 ms |

### Por endpoint, estrés hasta 250 usuarios (03, corrida vigente)

| Endpoint | p50 | p90 | p95 |
|---|---:|---:|---:|
| `GET /health` | 0,36 ms | 0,62 ms | 0,75 ms |
| `GET /auth/me` | 1,05 ms | 1,68 ms | 1,98 ms |
| `GET /orders` | 1,50 ms | 2,31 ms | 2,74 ms |
| `GET /orders/available` | 1,26 ms | 2,01 ms | 2,36 ms |
| `GET /orders/driver/active` | 1,54 ms | 2,43 ms | 2,88 ms |
| `GET /drivers/me/stats` | 1,30 ms | 2,08 ms | 2,49 ms |
| `GET /merchants/:id` | 1,79 ms | 2,81 ms | 3,26 ms |
| `GET /merchants` | 1,77 ms | 2,65 ms | 3,06 ms |
| `GET /orders/driver/earnings` | 1,28 ms | 2,02 ms | 2,37 ms |
| `POST /pricing/quote` | 1,29 ms | 1,98 ms | 2,25 ms |
| `POST /auth/login` | 308 ms | 362 ms | 377 ms |

Las gráficas en el tiempo (usuarios activos, peticiones por segundo, latencia según usuarios,
errores) de las dos corridas están en el informe
[`informe-correccion-login.pdf`](informe-correccion-login.pdf), y las de cada corrida por
separado en el `.html` del escenario.

## 3.4 Lectura de los resultados

- **Uso del piloto (50 usuarios simultáneos):** p95 de **2,3 ms** y 0 errores en 18 860
  peticiones. Producción atendió 4 911 peticiones en toda la última semana; la prueba de carga
  hizo casi cuatro veces eso en 4,5 minutos.
- **Hasta 250 usuarios simultáneos:** 239 req/s de promedio (~415 req/s con los 250 dentro),
  0 errores en 94 318 peticiones, p95 de **2,6 ms**. El throughput crece en línea con los
  usuarios: **no se encontró punto de quiebre** en el rango probado.
- **Golpe de 0 a 300 usuarios en 10 s:** 0 errores, con o sin login masivo. Con login masivo,
  el resto de la API mantiene un p95 de 3,8 ms mientras los 300 logins se procesan.
- **Lo que queda:** el login en sí, bajo ese golpe, tarda hasta 17 s (p95), porque 300 hashes de
  ~300 ms se reparten entre 4 hilos. Ninguno falla. Ver §3.5.
- **La corrida antigua tenía otro síntoma escondido:** en el estrés, su p95 de 169 ms venía de
  los logins de los usuarios que iban entrando en cada escalón, no de la carga. Con los usuarios
  ya adentro caía a 2 ms. Con la corrección se queda en 2-3 ms toda la prueba.
- **Variación entre corridas:** los números son de una laptop compartida con otras aplicaciones
  (4 núcleos), no de un servidor dedicado. Sirven para comparar antes y después en la misma
  máquina; como capacidad absoluta son un piso.

## 3.5 Hallazgo y corrección: el login bajo ráfaga

**Síntoma (corrida antigua).** En el escenario 04, 290 personas inician sesión en 10 segundos.
201 de 300 logins (**67 %**) agotaron los 60 s de espera de k6, y mientras tanto **todas** las
demás peticiones subieron a un p95 de 14 s. El servidor atendía ~10 req/s con 300 usuarios.

**Causa.** El backend usaba `bcryptjs`, una implementación en JavaScript puro: el hash de cada
contraseña (~400 ms con costo 12) corría en el **mismo hilo** que atiende todas las peticiones
de Node. 290 logins eran ~2 minutos de CPU de un núcleo en fila, y todo lo demás esperaba
detrás. El escenario 04b lo confirmaba: el mismo golpe sin logins daba 0 errores.

**Corrección (2026-10-07).** `bcryptjs` → `bcrypt` 6.0 nativo. Sus funciones asíncronas hacen
el hash en el pool de hilos de libuv y el hilo principal queda libre. Cambia el import en
`src/routes/auth.ts`, `src/routes/adminMerchants.ts` y `src/services/resetPassword.ts`, y el
paquete en `package.json`.

- El costo sigue en 12: la protección contra fuerza bruta no baja.
- Mismo formato `$2b$`: un hash de `bcryptjs` valida con `bcrypt` (comprobado). Nadie tiene que
  cambiar su contraseña.
- `bcrypt` 6 trae binarios precompilados N-API para Linux x64 (glibc y musl): Railway no
  compila nada. Comprobado con `npm ci` desde cero.
- La prueba de seguridad (05) sigue en 31/31, incluidos los tiempos iguales entre cuenta
  inexistente y clave errada.

**Resultado.** Escenario 04: errores **13,2 % → 0 %**, p95 del resto de la API **14,2 s → 3,8 ms**,
peticiones atendidas **1 518 → 33 174**, los 300 logins responden.

**Pendiente.**

1. Llevarlo a producción por PR a `main`.
2. Opcional: subir `UV_THREADPOOL_SIZE` (4 por defecto) para acortar los 17 s del login bajo
   ráfaga; el servicio de Railway tiene hasta 8 vCPU.

## 3.6 Producción: latencia real desde Perú

Escenario 06: solo `GET /health` y `GET /privacidad` (públicos, sin sesión, sin escrituras),
2 usuarios durante 1 minuto, desde una conexión residencial en Perú.

| Endpoint | Peticiones | Errores | p50 | p90 | p95 | Máx. |
|---|---:|---:|---:|---:|---:|---:|
| `GET /health` | 37 | 0 % | 444 ms | 1,26 s | 1,42 s | 2,15 s |
| `GET /privacidad` | 37 | 0 % | 422 ms | 1,34 s | 1,43 s | 1,83 s |

El umbral de p95 < 800 ms **no se cumplió**. La comparación con Railway explica por qué:

| Medición | p50 | Qué incluye |
|---|---:|---|
| Railway, en su borde (7 días, tráfico real) | 5 a 26 ms | Solo el servidor |
| k6 desde Perú | 432 ms | Servidor + red |

Más del 95 % del tiempo es red. La petición entra al borde de Railway en **São Paulo**
(`x-railway-edge: gru1`), pero el backend corre en **California** (región `sfo`): cada petición
cruza el continente dos veces. El desglose con `curl` (`resultados/produccion_desglose_red.txt`)
muestra además la variabilidad de la conexión residencial (DNS de 220 a 330 ms, conexiones de
hasta 3,5 s).

**Recomendación:** mover el backend y la base a la región de Railway en la costa este de EE. UU.
(Virginia), la más cercana a Perú entre las que ofrece Railway, y repetir el escenario 06 para medir la
mejora. Es un cambio de configuración, sin código, pero mueve la base: va con ventana acordada y
con los backups de §1.6 resueltos antes.

## 3.7 Cómo repetirlo

```bash
cd backend
bash perf/correr_todo.sh                                   # 01-05, ~25 min, todo local
cd perf && k6 run escenarios/06_produccion.js              # producción, 1 min, solo lecturas
```

Detalle de cada script en [`backend/perf/README.md`](../backend/perf/README.md).

## 3.8 Fuera de alcance

- **Socket.IO** (seguimiento en vivo y chat): k6 habla WebSocket pero no el protocolo de
  Socket.IO; necesita otro generador (por ejemplo Artillery con su motor de Socket.IO).
- **Escrituras bajo carga** (crear mandados, ofertar, aceptar): los límites por usuario (5
  mandados por hora, 30 ofertas por minuto) hacen que una prueba de volumen mida el límite y no
  el servidor. La exclusión mutua al aceptar ofertas (transacción + advisory lock) merece una
  prueba de concurrencia propia.
- **Pagos con Culqi:** dependen del sandbox de un tercero.
