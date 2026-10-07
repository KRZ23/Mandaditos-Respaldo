# Pruebas de rendimiento y seguridad (k6)

Documentación y resultados: [`docs/03-pruebas-rendimiento.md`](../../docs/03-pruebas-rendimiento.md)
y [`docs/02-seguridad.md`](../../docs/02-seguridad.md).

## Requisitos

- Docker con `mandaditos-pg-local` arriba (ver `AGENTS.md` → Base de Datos) y `backend/.env.docker`.
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) 0.54 o superior.
- Node 22 y `npm ci` hecho en `backend/`.

## Correr todo

```bash
cd backend
bash perf/correr_todo.sh     # ~20 min
```

Eso crea la base aislada `mandaditos_k6`, levanta el backend en el puerto 3100 y corre los
escenarios. **No toca la copia local de producción ni Railway.**

## Por partes

```bash
bash perf/preparar_base.sh                # base mandaditos_k6 + 30 usuarios de prueba
bash perf/levantar_backend.sh &           # backend de pruebas en :3100
cd perf
k6 run escenarios/05_seguridad.js         # 31 comprobaciones de seguridad
k6 run escenarios/01_humo.js              # 3 usuarios, 30 s
k6 run escenarios/02_carga.js             # 50 usuarios, 4,5 min
k6 run escenarios/03_estres.js            # escalones hasta 250 usuarios, 6,5 min
k6 run escenarios/04_picos.js             # 10 → 300 usuarios en 10 s
k6 run escenarios/06_produccion.js        # solo lecturas públicas contra producción, 2 usuarios, 1 min
```

Con `K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=resultados/<nombre>.html` cada corrida deja
además un reporte HTML con las gráficas.

`05_seguridad.js` agota a propósito el límite de login de una IP: para repetirlo, reiniciar el
backend de pruebas (los contadores viven en memoria).

## Archivos

| Archivo | Qué es |
|---|---|
| `preparar_base.sh` | Crea `mandaditos_k6` con todo `src/schema/` y siembra 20 clientes y 10 repartidores (`@k6.test`) |
| `levantar_backend.sh` | El mismo build que Railway, contra `mandaditos_k6`, con un `JWT_SECRET` aleatorio |
| `lib/comun.js` | URL base, login, IP por usuario virtual, umbrales, exportación de resultados |
| `lib/recorrido.js` | Lo que hace un cliente y un repartidor en la app, en peticiones |
| `escenarios/*.js` | Un archivo por tipo de prueba |
| `verificar_bd.sql` | Controles de seguridad dentro de Postgres (solo lecturas del catálogo) |
| `resultados/` | Evidencia: `.txt` (resumen), `.json` (datos), `.html` (gráficas) |

## Informes PDF

```bash
pip install markdown weasyprint pypdf matplotlib reportlab
python3 perf/generar_informe_login.py      # docs/informe-correccion-login.pdf (antes/después)
python3 perf/generar_informe_completo.py   # docs/informe-despliegue-seguridad-rendimiento.pdf
```

El segundo arma el informe completo desde `docs/01-03` y anexa el primero: se corren en ese orden.
