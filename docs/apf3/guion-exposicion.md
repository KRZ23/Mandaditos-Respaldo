# Guion de exposición APF3

Sigue la estructura de la consigna: **15-20 minutos por equipo, participan todos los integrantes,
5 minutos de preguntas del docente.** Se muestra evidencia real (base de datos, seguridad, pruebas,
producción) y el sistema desplegado funcionando.

## Tiempos

| Min | Bloque | Contenido de la consigna | Quién | Qué se muestra en pantalla |
|---:|---|---|---|---|
| 0:00 | Apertura | Objetivo de la sesión | Integrante 1 | `GET /health` de producción respondiendo |
| 1:00 | 1 | Levantamiento de observaciones APF2 | Integrante 2 | Matriz observación → acción → estado del informe |
| 3:00 | 2 | Retrospectiva del Sprint 6 | Integrante 3 | Las 4 preguntas y las acciones para el Sprint 7 |
| 5:00 | 3 | Gestión de solicitudes | Integrante 4 | Catálogo, flujo de atención, ITSM y KPIs |
| 8:00 | 4 | Gestión del cambio | Integrante 5 | RFC (`registro-de-cambios.md`), un PR con el CI en verde, protección de `main` |
| 11:00 | 5 | Gestión de capacidad | Integrante 6 | Resultados de k6, plan de capacidad, dashboard propuesto |
| 14:00 | 6 | Despliegue de la versión final | Integrante 1 o 2 | Demo en vivo y plan de rollback |
| 18:00 | Cierre | Recomendaciones y retroalimentación | Todos | — |
| 18:30 | Preguntas | 5 min del docente | Quien corresponda por tema | — |

Cada uno defiende su bloque y también contesta preguntas de su tema. Si el equipo es de 5, se
unen los bloques 2 y 3. **Ajustar a quien realmente hizo cada parte.**

## Qué dice cada bloque (una frase fuerte y la evidencia)

**1. Observaciones.** "Cada observación del APF2 se convirtió en un cambio verificable, no en una
respuesta escrita." Se abre la matriz y se cierra con las residuales declaradas con dueño y fecha.
Ejemplo vivo: la observación de backups, de "no hay" a una restauración real con conteos.

**2. Retrospectiva.** Qué salió bien, qué dificultades, qué aprendieron y qué mejoran, con
acciones que tienen responsable y fecha. Una lección real de esta semana: *un aviso que nunca se
vio fallar no está probado* (el aviso de fallo del backup no funcionaba y se descubrió al mirar los
eventos de healthchecks).

**3. Solicitudes.** Catálogo de tres tipos (información, acceso, recurso), flujo de seis estados y
cómo se mide el SLA. **Mostrar la herramienta real: el proyecto MDT en Jira Software** (tablero, una
cola, el filtro "SLA vencido" y un RFC). Decir con franqueza que es Jira Software y no Service
Management, que se implantó el 4 de noviembre y que por eso no hay métricas de octubre.

**4. Cambio.** Tipos (estándar, normal, emergencia), matriz de riesgo, quién aprueba, y el pipeline.
Evidencia: los cuatro cambios del 4 de noviembre con su RFC, su ejecución de CI en verde y su plan
de rollback. Decir con franqueza que fueron retroactivos y cómo cambia el proceso desde ahora.

**5. Capacidad.** Línea base medida, modelo de proyección, plan con disparadores y estrategia de
escalado por fases. La conclusión que importa: el límite no es la CPU sino una sola instancia, los
sockets y las conexiones de base. Decir qué se midió **en local** y qué en producción.

**6. Despliegue.** Demo en vivo (abajo), estrategia real de Railway (healthcheck de 120 s,
migración como pre-deploy, rollback con `git revert`) y el plan de rollback por componente.

## Demo en vivo (4 minutos)

Preparar **antes**: sesión iniciada en las cuentas de prueba, Wi-Fi y datos móviles, y las pestañas
abiertas. Tener una captura de respaldo de cada paso.

1. `https://api.mandaditos.codigma.pe/health` en el navegador.
2. App de la prueba cerrada: el cliente crea un mandado; el repartidor oferta; el cliente elige.
3. El repartidor recoge y entrega con el **código de entrega**; el cliente confirma y califica.
4. Panel de administración: el mandado en la lista y el motivo obligatorio en una acción.
5. GitHub Actions: el último CI en verde y la protección de `main`.
6. Bucket de R2 y healthchecks: el dump de anoche y el check en verde.

**No** demostrar en vivo: restauraciones sobre producción, pagos reales ni nada que dependa de un
tercero que pueda fallar en medio de la exposición.

## Preguntas probables y respuesta honesta

| Pregunta | Respuesta |
|---|---|
| ¿Por qué no usan los backups de Railway? | Son del plan Pro y el proyecto está en Hobby. Además se guardan en el mismo proveedor y borrar el volumen los borra. Por eso la copia es externa, cifrada, con simulacro de restauración |
| ¿Cómo saben que el backup sirve? | Se bajó el dump real de R2, se verificó su suma de control y se restauró en local: 80 tablas, 114 de 114 claves foráneas, 3,4 s. Hay un recordatorio mensual |
| ¿Qué pasa si falla el backup de noche? | Avisa a healthchecks por correo. Ese aviso estaba roto y se corrigió; se probó con una falla simulada |
| ¿Y el RTO? | La restauración tardó 3,4 s; el resto son pasos humanos que no se midieron. La meta es 1 h |
| ¿Cómo cumplen la ley de datos con las copias? | La política declara las copias: 90 días la base y 30 días los archivos borrados, y esos plazos los aplican reglas del bucket |
| ¿Qué es un cambio de emergencia aquí? | Uno que restaura servicio o cierra una vulnerabilidad; el RFC se escribe dentro de 24 h. El aviso de fallo fue el ejemplo |
| ¿Hay staging? | (Responder según lo que se decida del entorno de desarrollo.) |
| ¿Por qué no canary ni Blue-Green? | Una sola réplica y poco tráfico: Railway ya espera el healthcheck antes de pasar el tráfico. Un canary no tendría muestra |
| ¿Por qué Mercado Pago y no Culqi? | Culqi no tiene split y cobrar ventas ajenas con una sola cuenta incumple su contrato y las normas de SUNAT |
| ¿Cuál es el siguiente cuello de botella? | Una sola instancia: los límites de tasa viven en memoria, los barridos corren en el proceso y Socket.IO no tiene adaptador. Fase 2 de escalabilidad, diseñada y no implementada |
| ¿Qué quedó abierto? | Rotar el token de R2, el simulacro de archivos, la revisión legal de los términos y la inscripción en el banco de datos |

## Antes del día

- [ ] Ensayo completo con cronómetro, todos hablando.
- [ ] Informe corregido (ver `correcciones-informe-v1.1.0.md`).
- [ ] Cuentas de prueba funcionando y datos de prueba cargados.
- [ ] Capturas de respaldo de cada paso de la demo.
- [ ] Quién responde qué pregunta.
- [ ] Anotar la retroalimentación durante la sesión.
