# Operación: incidentes

- **Registrar:** cada incidente se abre como issue con la plantilla *Incidente* (prioridad P1–P4).
  Al cerrarlo, se agrega su fila a `incidentes.csv` con la hora del reporte, del primer diagnóstico
  y de la corrección en producción (UTC).
- **KPIs:** `node docs/operacion/kpis.mjs` imprime MTTA, MTTR y cumplimiento del SLA por prioridad.
- **Grafana:** `node docs/operacion/panel-grafana.mjs` reescribe la fila *Incidentes atendidos* del tablero
  con el registro, y después `railway up infra/monitoring/grafana --path-as-root --service grafana`.
- SLA: P1 15 min / 4 h · P2 1 h / 8 h · P3 4 h / 2 días · P4 1 día / 14 días (atención / resolución).

Las horas de INC-01 a INC-03 salen del registro de las conversaciones donde se reportaron y de los
PR de GitHub que los corrigieron.
