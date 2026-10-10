# Métricas reales de producción — Railway, últimos 7 días

Extraídas el 2026-10-07 con la API de métricas de Railway (MCP `http-response-time`,
`http-requests`, `http-error-rate`, `get-service-metrics`). Servicio `backend`, entorno
`production`, región `sfo`, 1 réplica. Ventana: 2026-09-30 → 2026-10-07, un balde por día.

## Latencia HTTP medida en el borde de Railway (ms)

| Día (UTC) | p50 | p90 | p95 | p99 | Peticiones | 2xx | 3xx | 4xx | 5xx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2026-09-30 | 5 | 24 | 30 | 284 | 1 421 | 206 | 1 124 | 91 | 0 |
| 2026-10-01 | 6 | 30 | 47 | 550 | 292 | 152 | 57 | 83 | 0 |
| 2026-10-02 | 6 | 31 | 44 | 602 | 998 | 650 | 171 | 177 | 0 |
| 2026-10-03 | 7 | 40 | 414 | 2 103 | 803 | 557 | 39 | 207 | 0 |
| 2026-10-04 | 6 | 59 | 151 | 841 | 1 348 | 826 | 378 | 144 | 0 |
| 2026-10-05 | 25 | 31 | 31 | 31 | 16 | 13 | 0 | 3 | 0 |
| 2026-10-06 | 25 | 27 | 28 | 32 | 32 | 9 | 0 | 23 | 0 |
| 2026-10-07 | 26 | 26 | 26 | 26 | 1 | 0 | 0 | 1 | 0 |
| **Total** | | | | | **4 911** | **2 413** | **1 769** | **729** | **0** |

**Tasa de errores 5xx: 0 % (0 de 4 911).** Los 4xx son respuestas esperadas (401 de sesión
vencida que la app renueva, 404, 429 de los límites); Railway no las cuenta como error.

## Recursos (promedio / máximo en 7 días)

| Servicio | CPU (vCPU) | Límite CPU | Memoria | Límite memoria | Disco |
|---|---|---|---|---|---|
| backend | 0.0006 / 0.0022 | 8 | 163 MB / 166 MB | 8 GB | — |
| Postgres | 0.0013 / 0.0019 | — | 62 MB / 64 MB | — | 180 MB / 185 MB |
