# APF2: evidencias por contenido

La estructura sigue `S09_S1_APF2_Estructura_Exposicion` (Unidad 2: Back-End y Despliegue). El
informe listo para entregar es `docs/informe-apf2.pdf`, que reúne estos documentos con sus
diagramas y anexos.

| # | Contenido | Documento | Evidencia que pide la consigna | Estado |
|---|---|---|---|---|
| 1 | Levantamiento de observaciones del APF1 | `1-observaciones-apf1.md` | Tabla observación → acción → estado; comparativo antes/después | **Faltan las observaciones del docente**; el resto está |
| 2 | Integración con base de datos | `2-base-de-datos.md` | Diagrama ER · script SQL · conexión del backend · capturas del CRUD | Completo: `er/` y `evidencia_crud.md` |
| 3 | Controles de seguridad | `3-seguridad.md` | Matriz de roles y permisos · lista de controles · riesgos y mitigación | Completo: más `inventario_endpoints.md` |
| 4 | Retrospectiva del Sprint 4 | `4-retrospectiva-sprint4.md` | Qué salió bien, dificultades, aprendizajes y mejoras | **Borrador**: el equipo tiene que validarlo |
| 5 | Validación del servicio | `5-validacion.md` | Casos de prueba funcionales y no funcionales · resultados · registro de defectos | Completo: más `casos_funcionales.md` |
| 6 | Despliegue a producción v1 | `6-despliegue.md` | Ficha técnica · evidencia en producción · plan de rollback | Completo |

## Cómo se regenera la evidencia

Desde `backend/`, con `mandaditos-pg-local` arriba:

```bash
bash perf/correr_todo.sh                         # base nueva + casos funcionales + seguridad + carga
python3 perf/apf2_casos.py                       # → docs/apf2/casos_funcionales.md
python3 scripts/apf2/generar_er.py               # → docs/apf2/er/ (ER y diccionario, desde la base)
python3 scripts/apf2/inventario_rutas.py         # → docs/apf2/inventario_endpoints.md
bash perf/levantar_backend.sh &                  # backend de pruebas, para el siguiente paso
bash scripts/apf2/evidencia_crud.sh > ../docs/apf2/evidencia_crud.md
python3 perf/generar_informe_apf2.py             # → docs/informe-apf2.pdf
```

Los PNG del ER necesitan mermaid-cli: `npx -y @mermaid-js/mermaid-cli -i er_X.mmd -o er_X.png -w 2400 -b white`.

## Para la exposición (15-20 min, todos participan)

| Bloque | Tiempo | Contenido |
|---|---:|---|
| 1 | 2 min | Observaciones del APF1 y qué cambió |
| 2 | 3 min | Base de datos: ER, migraciones y CRUD en vivo |
| 3 | 3 min | Seguridad: matriz de roles y un intento rechazado en vivo |
| 4 | 2 min | Retrospectiva |
| 5 | 4 min | Validación: casos, k6 (gráficas antes/después) y defectos |
| 6 | 4 min | Producción: ficha, demo de la app y plan de rollback |
| | 2 min | Margen para preguntas |
