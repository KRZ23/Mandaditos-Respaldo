# Gestión de solicitudes, cambios e incidentes en Jira

Implantación del APF3 (contenido 3, *gestión de solicitudes de servicio*, y apoyo al contenido 4,
*gestión del cambio*) sobre **Jira Software, plan gratuito**. No se usa Jira Service Management:
es de pago, y el informe v1.1.0 lo afirmaba sin que existiera (ver `correcciones-informe-v1.1.0.md`).

> **Fecha de implantación: 2026-11-04.** Jira guarda la fecha real de creación de cada ticket; nada
> está fechado hacia atrás. Los registros de cambios e incidentes de esa misma fecha son
> **retroactivos** y lo dicen en su descripción.

## Dónde está

| Pieza | Dato |
|---|---|
| Sitio | `https://utp-mandaditos.atlassian.net` |
| Proyecto | **MDT · Operación del servicio** (gestionado por equipo, Kanban), id 10033 |
| Tablero | `.../jira/software/projects/MDT/boards/34` |
| Otro proyecto del sitio | `SCRUM · Equipo Mandaditos` (Sprint 1, tareas académicas): no se mezcla con este |

![Figura 1. Tablero del proyecto MDT con el flujo de atención: Registrada 6, En ejecución 1, Resuelta 7.](img/08-tablero-jira.jpg)

## Qué se configuró

### Tipos de ticket

| Tipo | Uso |
|---|---|
| **Solicitud de servicio** | Información, acceso o recurso del catálogo. Lleva etiqueta `tipo-informacion`, `tipo-acceso` o `tipo-recurso` |
| **Cambio (RFC)** | Riesgo, prueba, rollback, aprobación y evidencia |
| **Incidente** | Interrupción o degradación, con causa, corrección y lección |
| **Problema** | Causa raíz o riesgo identificado |
| **Epic** | Documentación viva: catálogo, flujo y SLA, gestión del cambio |

### Flujo de atención (un solo flujo para todos los tipos)

```
Registrada → Validada → En aprobación → En ejecución → En verificación → Resuelta
```

| Estado | Etapa del flujo | Categoría de Jira |
|---|---|---|
| Registrada | 1. Registro y clasificación | Por hacer |
| Validada | 2. Validación | Por hacer |
| En aprobación | 4. Aprobación | En curso |
| En ejecución | 5. Ejecución | En curso |
| En verificación | 6. Verificación | En curso |
| Resuelta | 7. Cierre | Hecho |

Cualquier estado puede pasar a cualquier otro. Los servicios sin aprobación saltan de Validada a En
ejecución. Se quitó el estado global "En curso", que venía por defecto.

### Prioridad y SLA

Jira Software **no mide SLA con temporizadores** (eso es de Service Management). Se aplica con dos
datos del ticket: la etiqueta `P1` a `P4` y la **fecha de vencimiento**, que se calcula al registrar.

| Prioridad | Primera respuesta | Resolución | Fecha de vencimiento |
|---|---|---|---|
| P1 | 30 min | 4 h | El mismo día |
| P2 | 2 h | 1 día hábil | Siguiente día hábil |
| P3 | 4 h | 3 días hábiles | A 3 días hábiles |
| P4 | 8 h | 5 días hábiles | A 5 días hábiles |

### Colas (filtros guardados, compartidos con el proyecto)

| Cola | JQL |
|---|---|
| MDT · Cola Información | `project = MDT AND labels = tipo-informacion AND statusCategory != Done` |
| MDT · Cola Accesos | `... labels = tipo-acceso ...` |
| MDT · Cola Recursos | `... labels = tipo-recurso ...` |
| MDT · Cola Cambios (RFC) | `project = MDT AND issuetype = "Cambio (RFC)"` |
| MDT · Cola Incidentes y problemas | `project = MDT AND issuetype in (Incidente, Problema)` |
| MDT · En aprobación | `project = MDT AND status = "En aprobación"` |
| **MDT · SLA vencido** | `project = MDT AND statusCategory != Done AND duedate < now()` |
| MDT · Sin dueño | `project = MDT AND statusCategory != Done AND assignee is EMPTY` |
| MDT · Resueltas | `project = MDT AND statusCategory = Done ORDER BY resolutiondate DESC` |

### Documentación dentro de Jira

Tres Epics con tablas en la descripción: **MDT-15** catálogo de servicios (16 servicios, con dueño,
aprobación y dónde queda la evidencia), **MDT-16** flujo, prioridad y SLA, y **MDT-17** gestión del
cambio (tipos, riesgo y plantilla de RFC).

## Qué hay cargado (al 2026-11-04)

Total: **17 tickets**.

| Tipo | Cantidad | Qué son |
|---|---:|---|
| Solicitud de servicio | 7 | **Pendientes reales** del equipo: monitor de disponibilidad, rotar el token de R2, custodia de la clave de age, regenerar la URL de ping, fecha de la exposición, etiquetar la versión y corregir las cifras del informe |
| Cambio (RFC) | 4 | Los PR #39 a #42, con riesgo, prueba, rollback y evidencia reales. **Retroactivos** |
| Incidente | 2 | El aviso de fallo del backup que no funcionaba (B-06) y la base de pruebas sin migraciones (P-01). **Retroactivos** |
| Problema | 1 | Sin backups de volumen en el plan Hobby (R11). **Retroactivo** |
| Epic | 3 | Documentación |

Estado: 7 abiertos (6 en Registrada y 1 en En ejecución), 7 resueltos, **0 vencidos**, 0 sin dueño.
Por tipo de solicitud: 2 de información, 1 de acceso y 4 de recurso.

## Qué no hay, dicho con franqueza

| No existe | Cómo se cubre |
|---|---|
| Portal para que un solicitante registre sin cuenta | El solicitante usa Jira (el plan gratuito admite hasta 10 usuarios) |
| SLA con temporizadores y pausas | Etiqueta de prioridad y fecha de vencimiento; cola "SLA vencido" |
| Encuesta de satisfacción | Comentario al cerrar. No se reporta CSAT |
| Aprobaciones automáticas | Estado "En aprobación" y comentario del aprobador |
| Métricas de octubre | **No existen.** El catálogo se implantó en noviembre; el informe no puede mostrar solicitudes de octubre |

Con 17 tickets de un solo día **no hay un SLA que reportar**: el 100 % de los 7 resueltos cumple su
fecha porque se resolvieron el mismo día que se registraron. No se presenta como indicador. La
medición empieza ahora.

## Cómo se opera

1. Crear la actividad: tipo **Solicitud de servicio**, etiqueta de tipo, etiqueta de prioridad, servicio
   del catálogo en el título y fecha de vencimiento según la tabla.
2. Mover por el tablero; cada paso deja un comentario.
3. Un cambio de producción se registra **antes** de unirse, con la plantilla del Epic MDT-17.
4. Cada semana se revisa la cola "SLA vencido" y la de "Sin dueño".
5. Para el informe: exportar la cola "MDT · Resueltas" a CSV y comparar "Fecha de vencimiento" con
   "Resuelta".

## Texto de reemplazo para el §16 del informe

> **16.5 Herramienta.** Se usó **Jira Software (plan gratuito)** en el proyecto MDT, con un tipo de
> ticket por clase de solicitud, un flujo de seis estados, nueve colas como filtros guardados y la
> documentación del catálogo, el flujo y el SLA en tres Epics. No se usó Jira Service Management porque
> es de pago. **16.6-16.7 Medición.** El catálogo se implantó el 4 de noviembre de 2026; a esa fecha hay
> 7 solicitudes reales, 4 cambios y 3 registros de incidentes y problemas, todos con evidencia. No se
> reportan métricas de octubre porque el canal era informal. El cumplimiento del SLA se mide con la
> fecha de vencimiento de cada ticket y se reportará en el próximo ciclo con datos suficientes.
