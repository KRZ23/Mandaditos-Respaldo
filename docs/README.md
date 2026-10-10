# Mandaditos — Evidencia de despliegue, seguridad y pruebas

> Fecha de corte: 2026-10-07. Todo lo que aparece acá se midió o se leyó del sistema real;
> los comandos para repetirlo están en cada documento.

| Documento | Contenido |
|---|---|
| [**Informe APF2 (PDF)**](informe-apf2.pdf) | Los 6 contenidos de la consigna del APF2, con ER, matriz de roles, casos de prueba, defectos, ficha técnica y rollback. Fuentes en [`apf2/`](apf2/README.md) |
| [1. Despliegue](01-despliegue.md) | Arquitectura en Railway, entrega continua, migración desde Supabase, estado medido de producción, pendientes |
| [2. Seguridad](02-seguridad.md) | Las 8 capas (transporte, red, HTTP, identidad, autorización, validación, base de datos, dispositivo), con evidencia de cada control y hallazgos |
| [3. Pruebas de rendimiento](03-pruebas-rendimiento.md) | k6: humo, carga, estrés, picos y producción; tiempos de respuesta, throughput, punto de quiebre |
| [**Informe completo (PDF)**](informe-despliegue-seguridad-rendimiento.pdf) | Los tres documentos, con gráficas y la corrección del login como anexo: lo que se entrega |
| [Informe PDF: corrección del login](informe-correccion-login.pdf) | Corrida antigua frente a la corregida, con gráficas de usuarios, throughput, latencia y errores en el tiempo |

## Resumen

**Despliegue.** Backend Express + Socket.IO y Postgres 17 + pg_cron en Railway, detrás de
`https://api.mandaditos.codigma.pe` (TLS 1.3, Let's Encrypt). Despliegue automático desde
`main` con healthcheck. App Android publicada en Google Play (prueba cerrada) con EAS.
En los últimos 7 días: **4 911 peticiones, 0 errores 5xx.**

**Seguridad.** 31 de 31 comprobaciones automáticas contra la API en verde (JWT, roles,
IDOR, inyección, límites de fuerza bruta, cabeceras, archivos privados). En la base: RLS
deny-all, funciones internas sin `EXECUTE` público, vistas `security_invoker`, secretos con
hash, retención automática de datos personales. Se encontraron y corrigieron 2 brechas que
dejó la migración (schema 74, pendiente de aplicar en producción).

**Rendimiento (k6).** Con 50 usuarios simultáneos: p95 de **2,3 ms** y 0 errores en 18 860
peticiones. Hasta 250 usuarios: **239 req/s** de promedio, 0 errores en 94 318 peticiones, p95
de 2,6 ms. Golpe de 10 a 300 usuarios en 10 s, todos iniciando sesión: 0 errores. Ese último
escenario fallaba (13 % de errores, p95 de 14 s) hasta que se cambió `bcryptjs` por `bcrypt`
nativo; el antes y después, con gráficas, está en
[`informe-correccion-login.pdf`](informe-correccion-login.pdf). Desde Perú a producción, p50
de 432 ms: el servidor responde en 5-26 ms y el resto es la distancia São Paulo–California.

## Evidencia cruda

Todo en [`backend/perf/resultados/`](../backend/perf/resultados/) (corrida vigente) y
`backend/perf/resultados/antes-bcryptjs/` (corrida antigua):

| Archivo | Qué prueba |
|---|---|
| `05_seguridad.txt` / `.json` | Las 31 comprobaciones de seguridad |
| `01_humo` · `02_carga` · `03_estres` · `04_picos` · `04b_picos_con_sesion` · `06_produccion` (`.txt`, `.json`, `.html`) | Resumen, datos y reporte gráfico de k6 por escenario. El `.html` se abre en el navegador |
| `bd_mandaditos_k6.txt` · `bd_copia_produccion.txt` · `bd_copia_produccion_con_74.txt` | Controles de seguridad dentro de Postgres, antes y después del schema 74 |
| `ensayo_schema_74.txt` | Ensayo de la corrección sobre un clon de la copia de producción |
| `produccion_railway_7d.md` | Latencia, tráfico, errores y recursos reales de producción (Railway) |
| `produccion_tls_cabeceras.txt` · `produccion_desglose_red.txt` | TLS, cabeceras y tiempos de red contra el dominio real |
