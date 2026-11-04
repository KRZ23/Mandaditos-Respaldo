# Capacidad: 400 usuarios simultáneos sostenidos

Gestión de capacidad, APF3. Mide si el backend aguanta la meta de **400 usuarios simultáneos** que
declara el informe. Escenario `backend/perf/escenarios/08_400_usuarios.js`; resultado crudo en
`backend/perf/resultados/08_400_usuarios.{txt,json,html}`. Medido el 2026-11-04.

> **Alcance, dicho antes que los números:** esta prueba corrió **en local** (la red es el propio
> equipo) contra una base Postgres en Docker. Mide el backend y su consulta a la base, **no** la
> latencia de red ni los recursos del servicio de Railway. Por eso no sustenta cifras de CPU, memoria
> o conexiones de Railway: esas no se midieron.

## Escenario

| Etapa | Duración | Usuarios virtuales |
|---|---|---:|
| Subida | 1 min | 0 → 100 |
| Subida | 1 min | 100 → 250 |
| Subida | 1 min | 250 → 400 |
| **Sostenido** | **3 min** | **400** |
| Bajada | 30 s | 400 → 0 |

- Cada usuario virtual hace el recorrido real de su rol (cliente o repartidor): perfil, lista de
  pedidos, catálogo y carta de un comercio, cotización de tarifa; el repartidor, además, la bolsa de
  mandados, su entrega activa y sus ganancias.
- Las **sesiones se abren una sola vez antes de la carga** (30 cuentas sembradas), como pasa en la vida
  real: la app guarda el token y no vuelve a loguearse. El login masivo se mide aparte (escenario `04`,
  300 usuarios iniciando sesión en 10 s, 0 errores).
- Cada usuario virtual usa su propia IP (`X-Forwarded-For`), igual que en producción cada teléfono llega
  con la suya; así los límites de tasa cuentan por separado y no se mide el límite en lugar del servidor.

## Resultados

| Indicador | Valor |
|---|---:|
| Usuarios simultáneos máximos | **400** |
| Peticiones totales | **185 478** |
| Rendimiento promedio | **462,6 req/s** |
| Recorridos completos | 30 908 (77 por segundo) |
| Peticiones fallidas | **0 (0,00 %)** |
| Comprobaciones (`checks`) | 185 478 de 185 478 (100 %) |
| Latencia de la API, p95 | **4,48 ms** (p90 3,18 ms, mediana 1,44 ms) |
| Latencia máxima de la API | 144 ms |
| Login (bcrypt, solo en el `setup`), p95 | 252 ms |
| Umbrales | Todos cumplidos (`p95 < 1 s`, `fallos < 2 %`) |

Por endpoint, p95: `GET /health` 1,4 ms · `GET /auth/me` 4,4 ms · `GET /orders` 4,5 ms ·
`GET /merchants` 5,5 ms · `GET /merchants/:id` 6,7 ms · `POST /pricing/quote` 3,7 ms ·
`GET /orders/available` 4,4 ms · `GET /orders/driver/earnings` 3,9 ms.

### Comparación con las corridas anteriores

| Corrida | Usuarios | Rendimiento | p95 API | Fallos | Dónde |
|---|---:|---:|---:|---:|---|
| Estrés (APF2) | 250 | 239 req/s | 2,6 ms | 0 | Local |
| **Esta (APF3)** | **400** | **462,6 req/s** | **4,5 ms** | **0** | **Local** |
| Producción desde Perú | pocos | — | p50 432 ms | 0 en 7 días | Producción |

La latencia sube de 2,6 a 4,5 ms al subir de 250 a 400 usuarios y el rendimiento casi se duplica sin
errores: el backend no se acerca a su límite con esta carga. La latencia que percibe un usuario en Paita
(cientos de milisegundos) la pone la red, no el servidor.

## Qué se puede y qué no se puede afirmar

| Se puede afirmar | No se puede afirmar |
|---|---|
| El backend sostiene 400 usuarios simultáneos y 462 req/s con 0 errores, con el esquema de producción | Que el servicio de Railway (2 vCPU) rinda lo mismo: la máquina de prueba tiene 12 hilos |
| La latencia de la API en el servidor es de milisegundos | La CPU, la memoria o las conexiones de base **en Railway**: no se midieron |
| Las consultas de lectura no son el cuello de botella | El margen sobre la carga real (el cociente de 7,4× del informe usaba una cifra de 380 req/s que no figura en ninguna corrida) |

**Para el informe (§18.2):** reemplazar "400 usuarios, 380 req/s, CPU 62 %, 18 conexiones" por las cifras de
arriba, rotuladas como **medidas en local**. El margen sobre la carga proyectada (≈ 51 req/s en la hora
pico del modelo) es de unas 9 veces **en esta máquina**; en Railway hay que medirlo.

## Defectos encontrados al preparar la prueba

| ID | Defecto | Causa | Corrección |
|---|---|---|---|
| P-01 | Todos los logins respondían 500 | La base de pruebas `mandaditos_k6` se creó para el APF2 y no tenía las migraciones 72 a 86 (`is_driver`, `email_verification_required`…); el backend actual selecciona esas columnas | `bash perf/preparar_base.sh` reconstruye la base desde `src/schema/` (85 archivos, 0 fallos). **Hay que correrlo antes de cada medición** |
| P-02 | Una oleada de `429` y 495 MB de log | Un login fallido se reintentaba sin pausa y el usuario virtual se bloqueaba solo contra el límite global de escrituras (240 por minuto por IP). Era la consecuencia de P-01, no un límite del servidor | El escenario abre las sesiones en `setup()` y el log se limita a 60 líneas al correr |

Es el mismo tipo de fallo que `npm run migrate` como pre-deploy evita en producción: código nuevo sobre
una base vieja. En la base de pruebas no había quien lo detuviera.

## Cómo repetirlo

```bash
cd backend
bash perf/preparar_base.sh                          # base aislada, esquema actual
bash perf/levantar_backend.sh &                     # mismo build que Railway, puerto 3100
cd perf && k6 run --no-color escenarios/08_400_usuarios.js 2>&1 | awk 'NR<=60'
```

Entorno de esta medición: 12 hilos, 15 GiB de RAM, Node 26, k6 0.54, Postgres 17 en Docker.

## Pendiente

Repetir esta misma prueba contra un entorno de desarrollo en Railway (el mismo tipo de servicio que
producción) y registrar CPU, memoria y conexiones del panel de Railway durante la corrida. Esa es la
única forma de cerrar la sección de capacidad con cifras de infraestructura real.
