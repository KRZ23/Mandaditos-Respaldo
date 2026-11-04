# Resumen ejecutivo

El APF2 cerró con el sistema en producción en Railway y con observaciones abiertas: defectos sin corregir, pendientes declarados y una observación del docente sobre la falta de **backups y de rollback de datos**. Este informe (APF3) levanta esas observaciones, hace la retrospectiva del Sprint 6 y documenta las tres disciplinas de servicio que faltaban: **gestión de solicitudes, gestión del cambio y gestión de capacidad**. Cierra con el despliegue final.

Una regla guía todo el documento: **cada cifra se puede comprobar** contra el repositorio, GitHub, Railway o la base de datos, y lo que no se pudo medir se dice.

| Indicador | APF2 | APF3 | Fuente |
|---|---|---|---|
| Observaciones levantadas | — | **15: 9 cerradas, 4 parciales, 2 abiertas** | §14 |
| Copias de la base de datos | 0 | **3** (viva, R2 cifrada, disco del equipo) | Anexo A |
| Copias de fotos y documentos | 0 | **2** (volumen y R2 cifrada) | Anexo A |
| Restauración probada | No | **Sí**: dump real de R2, 3,4 s, 114 de 114 claves foráneas | Anexo A §7.1 |
| Verificación antes de unir un cambio | Manual | **CI obligatorio**: tipos, base reconstruida y 104 pruebas | §17.5 |
| Producción, 7 días | 4 911 peticiones, 0 errores 5xx | **3 410 peticiones, 25 errores 5xx (0,73 %)** | Railway, §18.2 |
| Prueba de carga | 250 usuarios, 239 req/s | **400 usuarios, 462 req/s, 0 fallos** (local) | Anexo B |
| Gestión de solicitudes | Sin catálogo ni herramienta | **Proyecto MDT en Jira**: flujo de 6 estados, 9 colas, 21 tickets | §16, Anexo D |
| Monitoreo externo | Ninguno | **UptimeRobot** sobre `/health` y healthchecks sobre el backup | §18.8 |

Dos hallazgos incómodos que el informe no esconde:

- **Hubo 25 respuestas 5xx en los últimos 7 días**, 21 de ellas el 29 de octubre, el día en que una migración se desplegó sin aplicarse. El APF2 reportaba cero; esa cifra ya no es cierta (§15, §17.8).
- **Hay un riesgo sin comprobar en producción**: el schema 74 (RLS y privilegios de funciones) existe en el repositorio, pero no hay prueba de que se aplicó en la base real (O-04, ticket MDT-18).

# 14. Levantamiento de observaciones del APF2

## 14.1 Método y criterio de cierre

Cada observación se convirtió en un cambio verificable, no en una respuesta escrita. Una observación se declara **cerrada** solo cuando hay una comprobación que se puede repetir contra el sistema, el código o la base; **parcial** cuando la causa se redujo pero queda un residuo o falta comprobarla; **abierta** cuando no se corrigió en el ciclo.

| Estado | Significado | Criterio de aceptación |
|---|---|---|
| Cerrado | La causa se eliminó y hay evidencia reproducible | Comprobación en verde contra el código, las pruebas o producción |
| Parcial | Se redujo la causa, o falta comprobarla en producción | Qué falta y cómo se cierra, con ticket |
| Abierto | No se corrigió en el ciclo | Riesgo declarado, dueño y plan |

**Fuentes** de las 15 observaciones: el registro de defectos D-01 a D-08 del APF2 (§5.3), los pendientes de su §6.6 y de su plan de rollback, la observación del docente sobre backups y rollback, y los riesgos de AGENTS.md.

## 14.2 Matriz observación → acción → estado

| ID | Observación recibida | Acción aplicada | Estado | Evidencia |
|---|---|---|---|---|
| O-01 | **No hay backups ni rollback de datos** (docente; riesgo R11 del APF2) | Estrategia 3-2-1: dump cifrado nocturno a R2, descarga semanal al equipo y simulacro de restauración con el dump real | **Cerrado** | Anexo A; `docs/apf3/simulacros.md`; tickets MDT-8 a MDT-14 |
| O-02 | D-01: con 300 logins simultáneos el 67 % no respondía (`bcryptjs` bloqueaba el hilo principal) | `bcrypt` nativo | **Cerrado** | `backend/package.json` (`bcrypt ^6.0.0`); k6: pico de 300 logins con 0 errores |
| O-03 | D-04: cualquier rol podía crear mandados | `POST /orders` exige `CLIENT` | **Cerrado** | `backend/src/routes/orders.ts:347` (`requireRole('CLIENT')`) |
| O-04 | D-02 y D-03: funciones internas ejecutables por cualquier rol y dos tablas sin RLS | Schema 74 (`74_rls_y_privilegios_post_railway.sql`), ensayado sobre un clon en el APF2 | **Parcial** | El archivo existe; **no hay prueba de que se aplicó en producción** (el runner registró lo anterior a la 85 como baseline sin ejecutarlo). Ticket **MDT-18** |
| O-05 | D-05: el webhook de Culqi comparaba credenciales con `!==` | Culqi se retiró; el webhook de Mercado Pago compara con `timingSafeEqual` | **Cerrado** (por reemplazo) | `backend/src/routes/payments.ts:358` |
| O-06 | D-06: las fechas `TIMESTAMP` sin zona salían con 5 horas de adelanto | Lectura y escritura en UTC; columnas de ofertas migradas a `TIMESTAMPTZ` | **Cerrado** | `backend/src/db.ts` (`setTypeParser(1114…)`, `parseInputDatesAsUTC`); schema 67 |
| O-07 | D-07: el JWT y el refresh se guardaban en `AsyncStorage` | Almacenamiento en `expo-secure-store`, con migración de los tokens viejos | **Cerrado** | `mobile/src/lib/tokenStorage.ts` |
| O-08 | D-08: p95 de 1,42 s desde Perú (borde en São Paulo, servidor en California) | Sin cambio de región | **Abierto** | Backend y Postgres en `sfo` (Railway) |
| O-09 | Pendiente: unir las ramas de chat y reportes y de verificación de correo | PR #7 y #8 unidos | **Cerrado** | `backend/src/routes/chatSafety.ts`, `services/emailVerification.ts` en `main` |
| O-10 | Pendiente: pasar Culqi a producción (R9) | Cambio de alcance: cobro con Mercado Pago (split 1:1 y QR de Yape) | **Parcial** | PR #16; probado contra un Mercado Pago simulado; **falta el sandbox real**. Ticket **MDT-20** |
| O-11 | Límites de tasa en memoria del proceso | Una sola instancia; criterio de escalado definido | **Abierto** | `backend/src/middleware/rateLimit.ts` |
| O-12 | Observabilidad limitada a Railway, sin alertas externas | Monitor externo de `/health` en UptimeRobot (04-nov) y healthchecks sobre el backup | **Parcial** | Figura 18.1; MDT-1. Falta probar el correo de alerta y quitar un monitor mal puesto (MDT-21) |
| O-13 | No había verificación automática antes de unir cambios | GitHub Actions obligatorio para `main`: tipos, base reconstruida y pruebas | **Cerrado** | `.github/workflows/ci.yml`; protección de rama; PR #39 a #43 |
| O-14 | Fotos y documentos de identidad sin copia | Copia cifrada hacia R2 cada 6 h, con plazo de 30 días para lo borrado | **Cerrado** | `backend/src/services/uploadsBackup.ts`; primera pasada real en producción |
| O-15 | Términos del repartidor, custodia y revisión legal | Adenda de repartidor aceptada con una compuerta al entrar (ciclo 72) | **Parcial** | `plan/72-terminos-repartidor-comercio.md`; falta la revisión de un abogado |

**Lectura de la matriz.** Nueve cerradas, cuatro parciales y dos abiertas. Las cuatro parciales no se maquillaron como cerradas: O-04 y O-10 dependen de comprobar algo contra un sistema externo a este repositorio; O-12 se creó hace horas y falta probar su alerta; O-15 necesita un abogado.

## 14.3 Comparativo antes / después

Solo se comparan cosas que se pueden comprobar.

| Dimensión | Antes (APF2) | Ahora (APF3) |
|---|---|---|
| Copias de la base de datos | 0 | 3 |
| Copias de fotos y documentos | 0 | 2 |
| Aviso si el backup falla | No existía | Sí (healthchecks), probado con una falla simulada |
| Restauración | Nunca se había hecho | Hecha con el dump real: 3,4 s, 80 tablas, 114 de 114 FK |
| Verificación de un cambio | Manual | CI obligatorio con 104 pruebas |
| Rol que puede crear mandados | Cualquiera | Solo `CLIENT` |
| Tokens de sesión en el teléfono | `AsyncStorage` | `expo-secure-store` |
| Migraciones | Se aplicaban a mano | Se aplican solas antes de cada despliegue |
| Registro de cambios | Ninguno | 4 RFC con riesgo, prueba y rollback, más los incidentes |
| Solicitudes | Informales | Proyecto en Jira con catálogo, flujo y colas |
| Monitoreo externo | Ninguno | UptimeRobot y healthchecks |

## 14.4 Evidencias

| Evidencia | Ubicación | Qué demuestra |
|---|---|---|
| Historial de cambios | Repositorio, PR #4 a #43 | Trazabilidad de cada cambio hasta el commit |
| Backups y restauración | Anexo A, `docs/apf3/simulacros.md` | El backup sirve y se restaura |
| Pruebas | `backend/test/` (104), `backend/perf/resultados/` | Comportamiento correcto y capacidad |
| Esquema versionado | `backend/src/schema/` (85 archivos) | La base se reconstruye desde cero en el CI |
| Solicitudes y cambios | Jira, proyecto MDT; Anexos C y D | Catálogo, flujo y RFC |
| Producción | `https://api.mandaditos.codigma.pe/health`, métricas de Railway | Disponibilidad y latencia |

## 14.5 Observaciones con riesgo residual

| ID | Riesgo residual | Prob. | Impacto | Mitigación | Cómo se cierra |
|---|---|---|---|---|---|
| O-04 | RLS y funciones sin comprobar en producción | Media | Alto | Existe `verificar_bd.sql` | MDT-18: ejecutarlo en lectura sobre producción |
| O-08 | p95 alto desde Perú por la distancia al servidor | Alta | Medio | El servidor responde en milisegundos; el resto es red | Decidir un cambio de región y medir antes y después |
| O-10 | Cobro de Courier sin probar contra Mercado Pago real | Media | Alto | Pruebas con Mercado Pago simulado | MDT-20: sandbox |
| O-11 | Límites de tasa por instancia | Baja con 1 instancia | Medio | Una sola réplica | Almacén compartido antes de escalar |
| O-15 | Términos sin revisión legal | Alta | Alto | Texto escrito contra lo que el sistema hace | Revisión de un abogado |

# 15. Retrospectiva del Sprint 6

> **Borrador para validar con el equipo.** Los datos salen del historial de git, de GitHub y de Railway. Lo que habla de personas y de proceso lo confirman los integrantes.

## 15.1 Contexto y alcance

El Sprint 6 corre del **19 al 30 de octubre de 2026**. Fue un sprint de producto y de operación a la vez. Lo que se entregó, según los 47 commits y los 15 PR (#16 a #30):

- **Cobro de Courier** con Mercado Pago (split 1:1 y QR de Yape manual) y diálogos propios en lugar de alertas del sistema.
- **Código de entrega obligatorio** en mandados y comida, y código de recojo que lo muestra el repartidor.
- **Grupos, cartas y locales** más la integración con Comandas (comanda automática, estado de vuelta y carta sincronizada).
- **Alta de repartidores** desde el panel con enlace para crear la contraseña, registro público solo para clientes y correos con diseño.
- **Cambio de rol**: un repartidor puede pasar a modo cliente y volver.
- **Finanzas del admin** y **pulido visual** (barra de tres botones, contraste, lector de pantalla).
- **Migraciones automáticas** antes de cada despliegue.

## 15.2 Métricas del sprint

| Métrica | Valor | Fuente |
|---|---:|---|
| Commits, sin fusiones | 47 | `git log --no-merges` del 19 al 30 de octubre |
| `feat` / `fix` / `docs` / `test` / `chore` | 18 / 14 / 12 / 2 / 1 | Prefijo del commit |
| Relación corrección / función nueva | 0,78 | 14 ÷ 18 |
| Pull Requests unidos | 15 | GitHub (#16 a #30) |
| Despliegues del backend a producción | 12 | Railway; 3 más se omitieron por ser solo documentación |
| Despliegues fallidos | 0 | Railway |

### Métricas de entrega (subconjunto de DORA que se puede sostener)

| Métrica | Sprint 6 | Lectura |
|---|---|---|
| Frecuencia de despliegue | 12 en 12 días, cerca de uno por día | Entrega continua |
| Tasa de fallo del cambio | **13,3 %** (2 de 15 PR) | Los PR #23 y #28 llevaron una migración que se desplegó sin aplicarse |
| Tiempo de entrega y de restauración | **No medidos** | No se registraba la hora de inicio ni de recuperación; el informe no los inventa |

## 15.3 ¿Qué salió bien?

- **Entrega continua sin caídas por despliegue.** Doce despliegues del backend, ninguno fallido, con el servicio antiguo atendiendo hasta que el nuevo responde a `/health`.
- **Funcionalidades grandes entregadas con pruebas.** La integración con Comandas y la carta sincronizada tienen su propio archivo de pruebas (`comandas.test.ts`, `cartaComandas.test.ts`), igual que el código de recojo y la sesión web con cookie.
- **La respuesta al incidente fue estructural.** En lugar de parchar la migración que faltó, el 30 de octubre se automatizó: `npm run migrate` corre como pre-deploy y aborta el despliegue si una migración falla.
- **La documentación se mantuvo viva.** `AGENTS.md` y los planes 82 a 90 registran decisiones y pendientes con su razón.

## 15.4 ¿Qué dificultades encontraron?

- **Código desplegado sin su migración, dos veces en dos días.** El 29 de octubre hubo 21 respuestas 5xx; el 30 de octubre un cambio de esquema tumbó el login. Fue la dificultad más cara del sprint.
- **Demasiados frentes a la vez.** Pulido visual, cambio de rol, finanzas, alta de repartidores y cartas avanzaron en paralelo: 15 PR en 12 días, con un ratio de correcciones de 0,78 por función.
- **Un tercero bloquea Courier.** La cuenta de negocio de Mercado Pago y su aplicación Marketplace siguen pendientes (AGENTS.md): sin ellas ningún comercio aparece en Courier.
- **No había registro de cambios ni verificación automática.** Los cambios se unían sin RFC y sin CI; se corrigió en noviembre (§17).

## 15.5 ¿Qué aprendieron?

| Dominio | Lección | Aplicación |
|---|---|---|
| Datos | Código nuevo sobre una base vieja es el cambio más peligroso | La migración va sola y antes del despliegue |
| Pruebas | Una base de pruebas desactualizada falla como producción, y engaña | `preparar_base.sh` se corre antes de cada medición (Anexo B, P-01) |
| Operación | Un backup que no se restauró no es un backup | Simulacro de restauración y recordatorio mensual |
| Alertas | Un aviso que nunca se vio fallar no está probado | El aviso del backup se probó con una falla simulada (B-06) |
| Gestión | La fecha real no se reescribe | Los registros retroactivos lo dicen y llevan fecha de hoy |

## 15.6 ¿Qué mejorarán para el Sprint 7?

| Acción | Ticket | Criterio de cumplimiento |
|---|---|---|
| Comprobar RLS y funciones en producción | MDT-18 | Salida de `verificar_bd.sql` sin hallazgos |
| Probar Mercado Pago en el sandbox | MDT-20 | Compra aprobada, rechazada y reembolsada, con captura |
| Rotar el token de R2 expuesto en un log | MDT-2 | Backup nocturno con el token nuevo; token viejo revocado |
| Custodiar la clave privada de `age` fuera del repositorio | MDT-3 | Una copia descifra un dump |
| Regenerar la URL de ping de healthchecks | MDT-4 | Backup de la noche siguiente en OK |
| Quitar el monitor de la raíz en UptimeRobot | MDT-21 | Solo queda `/health` |
| Etiquetar la versión que se presenta | MDT-6 | Tag con fecha real |

# 16. Gestión de solicitudes de servicio

## 16.1 Alcance y marco de referencia

La gestión de solicitudes ordena los pedidos planificados (un acceso, un recurso, una consulta) para que tengan dueño, plazo y evidencia. Se distingue de un **incidente**, que es una interrupción no planificada; cada uno tiene su propio tipo de ticket y su prioridad. El marco de referencia es ITIL: catálogo, tipos, prioridad por impacto y urgencia, y flujo con aprobación. La adaptación es proporcional a un equipo de cinco personas.

## 16.2 Catálogo de solicitudes

Dieciséis servicios, cada uno con tipo, dueño, aprobación y el lugar donde queda la evidencia. La lista completa vive en el Epic **MDT-15** de Jira. Se tomaron de lo que el sistema ya hace, no de una lista teórica.

| ID | Servicio | Tipo | Prior. típica | Dueño | Aprobación | Evidencia |
|---|---|---|---|---|---|---|
| SRV-INF-01 | Estado del servicio | Información | P4 | DevOps | No | `GET /health`, healthchecks |
| SRV-INF-02 | Consulta funcional | Información | P4 | Product Owner | No | README y AGENTS.md |
| SRV-INF-03 | Anomalía no crítica | Información | P3 | Calidad | No | Ticket clasificado |
| SRV-ACC-01 | Acceso al repositorio | Acceso | P3 | Dueño del repo | Sí | GitHub |
| SRV-ACC-02 | Alta de repartidor | Acceso | P3 | Operación | Sí, con motivo | `admin_audit` |
| SRV-ACC-03 | Habilitar cliente como repartidor | Acceso | P3 | Operación | Sí, con motivo | `admin_audit` |
| SRV-ACC-04 | Alta de comercio | Acceso | P3 | Operación | Sí, con motivo | `admin_audit` |
| SRV-ACC-05 | Suspender o restaurar una cuenta | Acceso | P2 | Operación | Sí | `admin_audit` |
| SRV-ACC-06 | Custodia de claves y secretos | Acceso | P1 | Dueño | Sí | Gestor de contraseñas |
| SRV-REC-01 | Restaurar un backup | Recurso | P2 | DevOps | Sí | `docs/apf3/simulacros.md` |
| SRV-REC-02 | Rotación de secretos | Recurso | P2 | DevOps y seguridad | Sí | Secreto nuevo y anterior revocado |
| SRV-REC-03 | Reembolso | Recurso | P2 | Operación | Sí | Tabla `refunds` |
| SRV-REC-04 | Revisión de documentos del repartidor | Recurso | P3 | Operación | No | Tabla `driver_documents` |
| SRV-REC-05 | Entorno de desarrollo | Recurso | P3 | DevOps | Sí | Entorno de Railway |
| SRV-EXT-01 | Reclamo formal | Recurso externo | 24 h / 30 días hábiles | Operación y legal | No | Tabla `claims` |
| SRV-EXT-02 | Borrado de cuenta | Información y acceso | P3 | Operación | No | Tabla `account_deletion_requests` |

## 16.3 Tipos de solicitud y priorización

| Tipo | Definición | Efecto | Aprobación |
|---|---|---|---|
| Información | Necesita un dato o una explicación | No modifica el sistema | No |
| Acceso | Necesita un permiso o una identidad | Modifica permisos y deja traza | Sí, salvo consultas |
| Recurso | Necesita un activo nuevo o cambiado | Consume capacidad, dinero o una ventana | Sí |

La prioridad se calcula por impacto y urgencia:

| Impacto \ Urgencia | Alta | Media | Baja |
|---|---|---|---|
| Alto (servicio completo o datos) | P1 | P1 | P2 |
| Medio (un rol o un módulo) | P2 | P3 | P3 |
| Bajo (una persona) | P3 | P4 | P4 |

| Prioridad | Primera respuesta | Resolución | Fecha de vencimiento que se pone | Escalamiento |
|---|---|---|---|---|
| P1 | 30 min | 4 h | El mismo día | Inmediato al dueño |
| P2 | 2 h | 1 día hábil | Siguiente día hábil | A las 2 h sin respuesta |
| P3 | 4 h | 3 días hábiles | A 3 días hábiles | Al día siguiente |
| P4 | 8 h | 5 días hábiles | A 5 días hábiles | Semanal |

## 16.4 Flujo de atención

Un solo flujo, aplicado a todos los tipos de ticket del proyecto:

```
Registrada → Validada → En aprobación → En ejecución → En verificación → Resuelta
```

| Estado | Etapa | Quién | Qué ocurre |
|---|---|---|---|
| Registrada | Registro y clasificación | Solicitante | Se elige el tipo de ticket, el servicio, las etiquetas de tipo y de prioridad y la fecha de vencimiento |
| Validada | Validación | Quien atiende | Se verifica que esté completa y sea del catálogo; si no, se devuelve con el motivo |
| En aprobación | Aprobación | Aprobador | Solo en servicios con aprobación: se revisa alcance, riesgo y costo |
| En ejecución | Ejecución | Dueño del servicio | Se aplica el procedimiento y se registra el resultado |
| En verificación | Verificación | Solicitante y dueño | Confirman que el resultado sirve |
| Resuelta | Cierre | Quien atiende | Se documenta la solución; sin respuesta en 3 días hábiles se cierra como "resuelta sin confirmación" |

**Regla:** ninguna solicitud se cierra en silencio; toda resolución lleva un comentario.

## 16.5 Herramienta seleccionada

| Herramienta | Portal y SLA nativo | Costo | Estado |
|---|---|---|---|
| Jira Service Management | Sí | **De pago** | Descartada: no hay acceso a ese plan |
| **Jira Software (plan gratuito)** | No; se suple con etiquetas y fecha de vencimiento | Gratis, hasta 10 usuarios | **Seleccionada**: el sitio ya existía y el equipo la usa |
| GitHub Issues | No | Incluido | Se usa para los recordatorios de backup |
| Panel de administración propio | Solo para acciones sobre cuentas, con `admin_audit` | Ya existe | Complementa: deja la traza de las acciones |

**Configuración aplicada** (Jira, proyecto **MDT · Operación del servicio**, 04-nov-2026): cinco tipos de ticket (Solicitud de servicio, Cambio (RFC), Incidente, Problema, Epic), el flujo de seis estados, y **nueve colas como filtros guardados** compartidos con el proyecto: tres por tipo de solicitud, cambios, incidentes y problemas, en aprobación, **SLA vencido**, sin dueño y resueltas. El catálogo, el flujo y el SLA están documentados en tres Epics (MDT-15 a MDT-17). Detalle en el Anexo D.

## 16.6 SLA e indicadores

Jira Software **no mide SLA con temporizadores**; eso es de Service Management. Aquí el SLA se aplica con dos datos del ticket: la etiqueta de prioridad y la **fecha de vencimiento**, que se calcula al registrar. Los indicadores se definieron antes de medir:

| Indicador | Fórmula | Fuente |
|---|---|---|
| Cumplimiento del SLA | Resueltas dentro de su fecha de vencimiento ÷ resueltas | Cola "MDT · Resueltas" exportada a CSV |
| Solicitudes vencidas | Abiertas con la fecha pasada | Cola "MDT · SLA vencido" |
| Solicitudes sin dueño | Abiertas sin persona asignada | Cola "MDT · Sin dueño" |
| Antigüedad del backlog | Días del ticket abierto más antiguo | Lista del proyecto |
| Tiempo en aprobación | Días en el estado "En aprobación" | Cola "MDT · En aprobación" |

**No existe** encuesta de satisfacción nativa ni portal para solicitantes sin cuenta; el cierre registra la conformidad como comentario.

## 16.7 Cumplimiento medido

> **El catálogo se implantó el 4 de noviembre de 2026.** No hay métricas de octubre: en octubre el canal era informal y no se dejaron tickets. El informe no las inventa.

Estado del proyecto al 4 de noviembre:

| Medida | Valor |
|---|---:|
| Tickets en total | 21 |
| Solicitudes de servicio | 10 (2 de información, 1 de acceso y 7 de recurso) |
| Cambios (RFC) retroactivos | 4 |
| Incidentes retroactivos | 3 |
| Problemas retroactivos | 1 |
| Epics de documentación | 3 |
| Abiertos / resueltos (sin contar los 3 Epics) | 9 / 9 |
| Vencidas / sin dueño | 0 / 0 |

Con un solo día de datos **no hay un SLA que reportar**: los resueltos cumplen su fecha porque se cerraron el mismo día que se registraron, y eso no se presenta como indicador. La medición empieza ahora y se reportará con datos suficientes.

## 16.8 Evidencias y mejora continua

![Figura 16.1. Tablero del proyecto MDT con el flujo de atención. Captura del 04-nov-2026.](img/08-tablero-jira.jpg)

La revisión es semanal: la cola "SLA vencido" y la de "Sin dueño". Al cerrar cada sprint se revisa el catálogo y se retiran los servicios que nadie usó. Los registros de cambios, incidentes y problemas retroactivos están marcados como tales en su descripción.

# 17. Gestión del cambio

## 17.1 Alcance y principios

La gestión del cambio cubre todo lo que puede alterar el servicio en producción: código, esquema de la base, configuración, secretos, versiones móviles y documentos legales. Principios que se aplican:

1. **Cambios pequeños y frecuentes.** 15 PR en 12 días.
2. **Todo cambio pasa por un Pull Request** con el CI en verde; no se une código que no pasó las comprobaciones.
3. **Todo cambio tiene rollback** escrito antes de unirse (§19.4).
4. **La base de datos se cambia aparte y antes**: las migraciones se aplican solas como pre-deploy, y un fallo aborta el despliegue.
5. **El cambio de emergencia también se documenta**, dentro de las 24 horas.

## 17.2 Tipos de cambio

| Tipo | Cuándo | Aprobación | Plazo típico |
|---|---|---|---|
| Estándar | Bajo riesgo, procedimiento conocido; no toca dinero, datos personales ni autenticación | El CI en verde | Menos de 1 día |
| Normal | Cambia comportamiento, esquema o configuración | CI en verde y revisión del dueño | 2 a 5 días |
| Emergencia | Restaura el servicio o cierra una vulnerabilidad | El dueño; RFC dentro de 24 h | Menos de 4 h |

**Regla de clasificación:** si toca dinero, datos personales, autenticación o disponibilidad, no puede ser estándar aunque parezca pequeño.

## 17.3 Evaluación de riesgos

Riesgo = probabilidad × impacto, de 1 a 5 cada uno.

| Puntaje | Nivel | Aprobación |
|---|---|---|
| 1 a 4 | Bajo | CI en verde |
| 5 a 9 | Medio | CI en verde y revisión del dueño |
| 10 a 14 | Alto | Revisión del dueño, rollback probado y verificación reforzada |
| 15 a 25 | Crítico | Ventana dedicada, backup previo y revisión posterior obligatoria |

**Ejemplo aplicado:** la copia cifrada de archivos subidos (RFC-2026-003) se clasificó como **alto, 12 puntos** (probabilidad 3 × impacto 4) porque toca documentos de identidad. Se mitigó con un freno de seguridad que impide vaciar la copia, con el apagado automático si faltan las variables de R2 y con la carga perezosa de un módulo que solo funciona en ESM.

## 17.4 Proceso RFC y flujo de aprobación

Cada cambio de producción tiene un ticket **"Cambio (RFC)"** en el proyecto MDT con: qué cambia y qué no, riesgo, plan de prueba, plan de rollback, aprobación, evidencia (PR y ejecución del CI), resultado y revisión posterior. La plantilla está en el Epic MDT-17 y en el Anexo C. La aprobación efectiva es el **CI en verde** y la **revisión del dueño**; no hay un comité permanente.

> **Cuatro RFC retroactivos.** Los cambios del 4 de noviembre se hicieron y se unieron antes de escribir su RFC. Se registraron después con los datos reales del PR y lo dicen en su descripción. Desde el PR #43 el RFC se escribe antes de unir.

## 17.5 Pipeline de integración continua

`.github/workflows/ci.yml` corre en cada Pull Request hacia `main` y en cada push a `main`.

| Paso | Qué comprueba | Bloqueante |
|---|---|---|
| `tsc --noEmit` | El backend compila sin errores de tipos | Sí |
| `ci_base.sh` | Reconstruye la base desde cero con los 85 archivos de `backend/src/schema/` sobre un Postgres 17 vacío | Sí |
| `npm run test:ci` | Ejecuta las 104 pruebas del backend contra esa base | Sí |

- **Protección de `main`:** exige el check "Backend (tipos, base y pruebas)". No exige revisión de otra persona, ni historial lineal; los administradores pueden saltársela en una emergencia. No se permiten force-push ni borrar la rama.
- **Despliegue:** Railway despliega solo desde `main`. Antes de recibir tráfico corre `npm run migrate`; luego espera el healthcheck de `GET /health` durante 120 segundos.
- **Lo que el pipeline no tiene:** análisis de dependencias, escaneo de secretos ni un entorno de staging. No figuran en este informe como existentes.

Resultado medido: en GitHub, el CI de los PR #39 a #43 pasó en verde en 1 min 5 s a 1 min 17 s. Más detalle en el Anexo A §4.

## 17.6 Calendario y ventanas de cambio

No hay ventanas formales: los cambios se unen cuando el CI pasa. La práctica útil es desplegar en los días de menor tráfico: en los 7 días medidos, el 3 de noviembre tuvo 98 peticiones frente a 823 el 2 de noviembre. Cualquier cambio de riesgo alto o crítico exige un backup previo reciente (§19.4).

## 17.7 Métricas del proceso

Las cuatro RFC de noviembre, con datos de GitHub:

| Métrica | Valor |
|---|---:|
| Cambios registrados | 4 |
| Con el CI en verde antes de unirse | 4 de 4 |
| Tiempo desde crear el PR hasta unirlo | 9, 23, 11 y 8 minutos (mediana 10) |
| Cambios que necesitaron corrección posterior | 1 de 4 |
| Rollbacks ejecutados | 0 |
| Despliegues fallidos | 0 |

Un solo cambio de cuatro necesitó corrección, y se detectó antes de que importara. Con cuatro cambios no se extrapola una tasa para un sprint; el dato honesto es el del Sprint 6 (§15.2): 2 de 15 PR.

## 17.8 Evidencias y lecciones

- **El cambio más peligroso no fue el más grande.** Una migración que no se aplicó dejó 21 respuestas 5xx el 29 de octubre y, un día después, otra tumbó el login. La corrección fue automatizar las migraciones antes del despliegue (incidente MDT-19).
- **Los controles de alerta se prueban con una falla.** El aviso del backup parecía correcto y no se disparaba; se descubrió mirando los eventos de healthchecks (incidente MDT-12, defecto B-06 del Anexo A).
- **Un backup sin restaurar no cuenta.** Hoy hay un recordatorio semanal y uno mensual que abren un issue en GitHub.
- **Una base de pruebas desactualizada engaña.** La prueba de 400 usuarios falló al inicio por eso, no por el servidor (incidente MDT-13).

# 18. Gestión de capacidad

## 18.1 Indicadores y métricas del servicio

| Familia | Indicador | Fuente | ¿Medido? |
|---|---|---|---|
| Servicio | Disponibilidad (peticiones sin 5xx) | Railway | Sí |
| Servicio | Latencia p50, p95 y p99 | Railway | Sí |
| Servicio | Disponibilidad externa de `/health` | UptimeRobot | Desde el 04-nov |
| Técnico | CPU, memoria y disco del backend y de Postgres | Railway | Sí |
| Técnico | Rendimiento máximo probado | k6 | Sí, **en local** |
| Técnico | Conexiones de base y consultas lentas | `pg_stat_activity` | **No** |
| Técnico | Sockets simultáneos | Socket.IO | **No** |
| Negocio | Mandados y repartidores en línea | Base de datos | Disponible, sin panel |

## 18.2 Línea base medida

**Producción, últimos 7 días (28 de octubre a 4 de noviembre), Railway.**

| Dimensión | Valor |
|---|---:|
| Peticiones al backend | 3 410 |
| Respuestas 2xx / 3xx / 4xx / 5xx | 2 276 / 858 / 251 / **25** |
| Peticiones sin 5xx | 99,27 % |
| Latencia p50 diaria | 8 a 29 ms |
| Latencia p95 diaria | 60 a 781 ms |
| Latencia p99 diaria | 463 a 1 570 ms |
| CPU del backend | media 0,0007 vCPU, máximo 0,088 (límite 8) |
| Memoria del backend | media 0,12 GB, máximo 0,32 GB (límite 8 GB) |
| CPU de Postgres | media 0,0017 vCPU, máximo 0,011 |
| Memoria de Postgres | media 0,056 GB, máximo 0,118 GB |
| Disco de la base | 0,22 GB de un volumen de 5 GB |
| Disco de archivos subidos | 0,083 GB de un volumen de 5 GB |

Los 25 errores 5xx se reparten así: 21 el 29 de octubre, 1 el 30 de octubre y 3 el 1 de noviembre. El primero coincide con el despliegue de una migración sin aplicar (§17.8). Los "límites" de CPU y memoria son el techo que Railway informa para el plan, no una asignación garantizada.

**Pruebas de carga con k6** (backend y base locales, no los de Railway):

| Prueba | Usuarios | Rendimiento | p95 de la API | Fallos |
|---|---:|---:|---:|---:|
| Estrés del APF2 | 250 | 239 req/s | 2,6 ms | 0 |
| **400 sostenidos (APF3)** | **400** | **462,6 req/s** | **4,5 ms** | **0** |
| Producción desde Perú (APF2) | pocos | — | p50 432 ms | — |

Detalle, método y límites de lo que se puede afirmar en el Anexo B.

![Figura 18.1. Monitores en UptimeRobot (04-nov-2026). El segundo, `/health`, es el válido.](img/09-uptimerobot.png)

**Lo que no se midió, y por eso no se afirma:** la CPU y la memoria de Railway *durante* la prueba de carga, las conexiones de la base en el pico y los sockets simultáneos.

## 18.3 Modelo de carga y proyección

Los supuestos son hipótesis de crecimiento, no mediciones, y están etiquetados como tales. Punto de partida medido: **3 410 peticiones en 7 días**, unas 490 por día y un promedio de 0,006 peticiones por segundo; el día más cargado tuvo 823 peticiones.

| Escenario | Factor sobre el día más cargado | Carga | Contra lo probado (462 req/s en local) |
|---|---:|---:|---|
| Hoy | 1× | 823 peticiones por día, 0,01 req/s | Varios órdenes de magnitud por debajo |
| Crecimiento ×10 | 10× | 8 230 por día | Sin problema para la API |
| Crecimiento ×100 | 100× | 82 300 por día, 1 req/s | Sin problema para la API |

Incluso con cien veces la carga actual, la **API** no es el límite. Los límites que aparecerían primero son de arquitectura, no de CPU:

- **Una sola instancia.** Los límites de tasa, los barridos y el estado de los sockets viven en el proceso.
- **Pool de conexiones por defecto** de `node-postgres`: 10 por proceso, sin configurar.
- **Sockets sin adaptador compartido:** con una segunda réplica, un evento no llegaría a los clientes de la otra.
- **Tablas que crecen sin parar:** el historial de GPS (purga a los 90 días) y los mensajes del chat (purga a los 7 días).

## 18.4 Plan de capacidad

Se aprovisiona cuando una métrica cruza un umbral, no "por si acaso".

| Componente | Hoy | Disparador | Acción |
|---|---|---|---|
| Backend | 1 réplica, uso medio de 0,0007 vCPU | CPU sostenida sobre 70 % por 10 min | Subir recursos del servicio |
| Postgres | 0,22 GB en 5 GB | Uso de disco sobre 70 % | Ampliar el volumen |
| Pool de conexiones | 10 por proceso | Esperas por conexión o más de 80 % de uso | Configurar `max` y evaluar un pooler |
| Archivos subidos | 0,083 GB en 5 GB | Uso de disco sobre 70 % | Ampliar el volumen |
| Límites de tasa | En memoria del proceso | Segunda réplica | Almacén compartido (Redis) |
| Socket.IO | Un nodo | Segunda réplica | Adaptador compartido |

## 18.5 Estrategia de escalabilidad

| Fase | Qué se hace | Disparador |
|---|---|---|
| 0. Actual | Una réplica, una base, barridos en el proceso | — |
| 1. Vertical | Más CPU y memoria; configurar el pool; índices | CPU sostenida alta o latencia p95 sobre 800 ms |
| 2. Desacoplar | Almacén compartido para límites de tasa y adaptador de Socket.IO; barridos en un proceso único | La necesidad de una segunda réplica |
| 3. Horizontal | Dos o tres réplicas tras el balanceador | Demanda sostenida por encima de lo que da una instancia |

**Decisión:** el sistema se queda en la fase 0. La carga real no justifica una segunda instancia, y añadir Redis y un proceso aparte sin necesidad sumaría complejidad operativa. La fase 2 está diseñada, no implementada.

## 18.6 Umbrales y alertas

| Señal | Umbral | Estado hoy |
|---|---|---|
| `/health` no responde | 2 fallos consecutivos | **Implementada**: UptimeRobot (aviso por correo por probar) |
| Backup nocturno no corrió o falló | 1 fallo o ausencia en 26 h | **Implementada**: healthchecks |
| Copia de archivos fallida | Registro `[Uploads]` con error | Registro en Railway; sin alerta propia |
| Errores 5xx | Más de 1 % en 5 min | Propuesta: se revisa en Railway |
| CPU, memoria y disco | Sobre 70 a 80 % | Propuesta: se revisa en Railway |
| Latencia p95 | Sobre 800 ms por 10 min | Propuesta |

## 18.7 Dashboard propuesto

**Es una propuesta, no está implementado.** Seis filas, cada panel con una pregunta y un umbral visible:

| Fila | Qué muestra | Fuente |
|---|---|---|
| Señales básicas | Tráfico, errores, latencia y saturación | Railway |
| Negocio | Mandados, ofertas, repartidores en línea y demanda perdida | Base de datos (`v_demanda_perdida`) |
| Base de datos | Conexiones, consultas lentas y disco | Postgres |
| Tiempo real | Sockets y reconexiones | Socket.IO |
| Despliegue | Versión, salud y último despliegue | Railway y GitHub |
| Capacidad | Holgura y tendencia | Métricas de Railway y k6 |

## 18.8 Herramientas de monitoreo

| Herramienta | Propósito | Estado |
|---|---|---|
| Railway Metrics y Logs | CPU, memoria, red, latencia, errores y diagnóstico | **Implementada** |
| UptimeRobot | Disponibilidad de `/health` desde fuera | **Implementada** el 04-nov; un monitor de la raíz es inválido (la raíz responde 404) y se elimina (MDT-21) |
| healthchecks.io | Vigila que el backup nocturno corra | **Implementada** |
| k6 | Pruebas de carga, estrés y pico | **Implementada** (local) |
| GitHub Actions | CI y recordatorios | **Implementada** |
| Grafana, Sentry o un APM | Paneles unificados y errores | **No implementadas** |

**Por qué no hay APM todavía.** Con una instancia y poco tráfico, las métricas de Railway y `k6` cubren casi todas las preguntas; se prefiere no añadir una herramienta que nadie mire.

## 18.9 Recomendaciones de rendimiento

| # | Recomendación | Impacto | Esfuerzo |
|---|---|---|---|
| 1 | Medir CPU, memoria y conexiones de Railway **durante** una prueba de carga | Alto | Bajo |
| 2 | Configurar el tamaño del pool de conexiones | Medio | Bajo |
| 3 | Alertas de 5xx y de latencia sobre las métricas de Railway | Alto | Medio |
| 4 | Decidir sobre el cambio de región (O-08) y medir antes y después | Medio | Medio |
| 5 | Almacén compartido para límites de tasa y adaptador de Socket.IO, **antes** de escalar | Alto | Medio |
| 6 | Un panel con las métricas de la tabla 18.1 | Medio | Medio |

**Cierre de capacidad.** Con la línea base medida, el backend usa una fracción mínima de lo que Railway le permite. El próximo límite no es la CPU, sino la combinación de una sola instancia, los sockets y las conexiones de base. Las recomendaciones 1 a 3 se hacen antes de cualquier campaña que multiplique la demanda.

# 19. Despliegue de la versión final

## 19.1 Estrategia de despliegue elegida

**Backend: despliegue continuo desde `main` en Railway.** Cada unión a `main` construye una versión nueva, ejecuta `npm run migrate` como pre-deploy y espera el healthcheck de `GET /health` (hasta 120 segundos) antes de pasarle el tráfico; si la migración o el healthcheck fallan, el despliegue se aborta y sigue sirviendo la versión anterior. No es un Blue-Green completo ni un canary: con una réplica y poco tráfico, un canary no tendría muestra.

**Base de datos.** Los archivos de `backend/src/schema/` son la fuente de verdad. Se aplican en orden, se registran en `schema_migrations` y **un archivo ya aplicado no se edita**: un cambio va en otro archivo. Lo destructivo empieza con `-- migrate:manual` y no corre solo.

**App móvil.** Se construye con EAS y se publica en Google Play en una prueba cerrada (AGENTS.md). Un build no se revierte: se publica uno corregido con un versionCode mayor.

## 19.2 Herramientas utilizadas

| Etapa | Herramienta | Uso |
|---|---|---|
| Código y revisión | Git y GitHub | Ramas, PR, protección de `main` |
| Integración continua | GitHub Actions | Tipos, base reconstruida y pruebas |
| Build y despliegue del backend | Railway (Railpack) | Construcción, pre-deploy, healthcheck, métricas |
| Base de datos | PostgreSQL 17 y `pg_cron` (imagen `infra/postgres`) | Datos y trabajos programados |
| Backups | Servicio `backup-db` y Cloudflare R2 | Dump cifrado con `age` |
| App móvil | EAS Build y Google Play | Prueba cerrada |
| Pruebas de carga | k6 | Humo, carga, estrés y pico |
| Monitoreo | Railway, UptimeRobot, healthchecks | Salud y disponibilidad |
| Solicitudes y cambios | Jira Software (proyecto MDT) | Catálogo, RFC e incidentes |

## 19.3 Runbook de despliegue

| # | Fase | Acción | Verificación |
|---|---|---|---|
| 1 | Preparación | Abrir el PR con su RFC (riesgo, prueba, rollback) | RFC en Jira |
| 2 | Preparación | Esperar el CI en verde | Check "Backend (tipos, base y pruebas)" |
| 3 | Preparación | Si el riesgo es alto o crítico, confirmar un backup reciente | Evento OK del día en healthchecks |
| 4 | Unión | Unir el PR a `main` | Commit de fusión |
| 5 | Despliegue | Railway construye, migra y espera el healthcheck | Despliegue en `SUCCESS` |
| 6 | Verificación | Comprobar `GET /health` y un login de prueba | HTTP 200 |
| 7 | Observación | Revisar errores 5xx y latencia unos minutos | Railway Metrics |
| 8 | Cierre | Pasar el RFC a Resuelta con el resultado | Ticket cerrado |

```bash
curl -fsS https://api.mandaditos.codigma.pe/health                   # estado
git revert --no-edit <merge-commit> && git push                      # volver atrás
```

## 19.4 Plan de rollback

El rollback se activa ante un healthcheck fallido, una tasa de 5xx sostenida, un error de pago reproducible, corrupción de datos o una vulnerabilidad explotable.

| Componente | Cómo se vuelve atrás | Tiempo | Impacto en datos |
|---|---|---|---|
| Backend | `git revert` del merge y PR a `main`; Railway despliega la versión revertida. Atajo: Railway → Deployments → Rollback, solo si el despliegue anterior figura con `canRollback` | 2 a 5 min | Ninguno |
| Esquema | **Una migración nueva** que deshaga el cambio. No hay un reverso automático; las migraciones destructivas son `migrate:manual` y se hacen con backup previo | Según el cambio | Reversible si el cambio fue aditivo |
| **Datos** | Restaurar el último dump de R2 con `restaurar.sh` | Restauración medida: 3,4 s; el resto son pasos humanos | Se pierde lo escrito desde el último backup (RPO 24 h) |
| Archivos subidos | Bajar el objeto de R2 y descifrarlo con `age` | Minutos | RPO de 6 h; lo borrado se recupera 30 días |
| App móvil | Detener el lanzamiento y publicar un build corregido | 30 min más revisión | Ninguno en el servidor |
| Secretos | Restaurar el valor anterior en Railway | 10 min | Ninguno |
| Pagos | Desactivar el cobro en la app y reconciliar a mano | Minutos | Los pagos pendientes se concilian |

**Casos donde el rollback de código no es la primera opción:** una migración destructiva ya aplicada, corrupción de datos (primero se detienen las escrituras, luego se restaura, y solo entonces se vuelve a desplegar) y un fallo del proveedor de pagos.

## 19.5 Ficha técnica del sistema en producción

| Campo | Valor |
|---|---|
| Sistema | Mandaditos: app móvil, API REST, tiempo real, base de datos y panel de comercios |
| API | `https://api.mandaditos.codigma.pe` |
| Plataforma | Railway, proyecto Mandaditos, entorno `production` |
| Región | `sfo` (California); borde de entrada `gru1` (São Paulo) |
| Backend | Node 22, Express 5 y Socket.IO; una réplica; pre-deploy `npm run migrate`; healthcheck `/health` de 120 s |
| Base de datos | PostgreSQL 17 con `pg_cron`; solo red privada; volumen de 5 GB (0,22 GB en uso) |
| Archivos | Volumen `backend-uploads` de 5 GB en `/app/uploads` (0,083 GB en uso) |
| Servicios | `backend`, `Postgres`, `panel-comercios` y `backup-db` (cron `0 8 * * *`) |
| Backups | Dump cifrado nocturno a R2; copia de archivos cada 6 h; simulacro de restauración hecho |
| Pagos | Mercado Pago (split 1:1 y QR de Yape); sin cuenta de negocio conectada aún |
| Notificaciones | Expo Push y FCM; correo por Resend |
| Seguridad | JWT HS256 con `issuer` y `audience`, refresh rotativo, RLS, `helmet`, límites de tasa por IP |
| Monitoreo | Railway, UptimeRobot (`/health`) y healthchecks (backup) |
| CI | GitHub Actions obligatorio en `main` |

## 19.6 Evidencias de operación

| Evidencia | Valor | Fuente |
|---|---|---|
| Disponibilidad en 7 días | 99,27 % de peticiones sin 5xx (25 de 3 410) | Railway |
| Latencia | p50 de 8 a 29 ms por día; p95 de 60 a 781 ms | Railway |
| Uso de recursos | CPU del backend 0,0007 vCPU de media; memoria 0,12 GB | Railway |
| Último backup | Dump de 370 610 bytes, verificado en R2 | Anexo A §6.2 |
| Restauración | 3,4 s, 80 tablas, 114 de 114 claves foráneas | Anexo A §7.1 |
| Capacidad | 400 usuarios y 462 req/s sin errores (local) | Anexo B |
| CI | 104 pruebas en verde en 1 min 5 s a 1 min 17 s | GitHub Actions |
| Solicitudes y cambios | 21 tickets en Jira, 0 vencidos | Anexo D |

## 19.7 Checklist de aceptación

| # | Criterio | Estado | Evidencia |
|---|---|---|---|
| 1 | `GET /health` responde 200 en producción | Cumple | `curl` y UptimeRobot |
| 2 | El CI es obligatorio para `main` | Cumple | Protección de rama |
| 3 | Las migraciones se aplican solas y abortan el despliegue si fallan | Cumple | Pre-deploy en Railway |
| 4 | El backup nocturno corre y avisa si falla | Cumple | healthchecks; B-06 corregido |
| 5 | La restauración se probó con un dump real | Cumple | `docs/apf3/simulacros.md` |
| 6 | Los archivos subidos tienen copia cifrada | Cumple | `uploadsBackup.ts`; primera pasada real |
| 7 | La política de privacidad declara las copias | Cumple | `/privacidad` |
| 8 | Monitoreo externo de la API | Cumple, con un monitor por corregir | UptimeRobot |
| 9 | RLS y funciones internas protegidas en producción | **Por verificar** | MDT-18 |
| 10 | Cobro de Courier probado contra Mercado Pago real | **No cumple** | MDT-20 |
| 11 | Alerta por correo de UptimeRobot probada | **Por verificar** | MDT-1 |
| 12 | Términos revisados por un abogado | **No cumple** | O-15 |

## 19.8 Pendientes y riesgos residuales

| Pendiente | Riesgo que cubre | Estado | Ticket |
|---|---|---|---|
| Comprobar RLS y funciones en producción | O-04 | Abierto | MDT-18 |
| Probar Mercado Pago en el sandbox | O-10 | Abierto | MDT-20 |
| Cuenta de negocio de Mercado Pago y su aplicación | Courier sin comercios | Abierto | AGENTS.md |
| Rotar el token de R2 expuesto | Secreto en un log | Abierto | MDT-2 |
| Custodiar la clave privada de `age` | Backups ilegibles si se pierde | Abierto | MDT-3 |
| Regenerar la URL de ping de healthchecks | URL en una captura | Abierto | MDT-4 |
| Quitar el monitor de la raíz en UptimeRobot | Señal inválida | Abierto | MDT-21 |
| Etiquetar la versión que se presenta | Trazabilidad | Abierto | MDT-6 |
| Decisión sobre la región | Latencia desde Perú | Abierto | O-08 |
| Almacén compartido de límites de tasa | Escalar a más de una réplica | Diseñado | O-11 |
| Revisión legal de los términos | Obligación legal | Abierto | O-15 |

# Conclusiones

El sistema pasó de funcionar a **poder demostrarse que funciona y que se puede recuperar**. La diferencia con el APF2 no está en las funciones, sino en que cada afirmación tiene ahora una medición o un ticket detrás: las copias se restauran, los cambios pasan por un CI obligatorio y dejan un RFC, y las solicitudes y los incidentes tienen un catálogo, un flujo y una cola.

De las 15 observaciones, 9 quedaron cerradas y 6 siguen con dueño y plan. Las parciales y las abiertas no se maquillaron: dos dependen de comprobar algo contra un servicio externo (la base de producción y Mercado Pago) y una de un abogado. Preferimos declararlas antes que presentar un cierre aparente.

Las tres disciplinas incorporadas dejaron de ser documentación para pasar a operar. El siguiente ciclo necesita ejecutar los pendientes, medir su efecto y volver a revisar la capacidad cuando la demanda crezca.

# Referencias

- ITIL: prácticas de gestión de servicio, de cambio y de capacidad.
- Ley 29733, de Protección de Datos Personales (Perú).
- D.S. 011-2011-PCM y Ley 29571, Libro de Reclamaciones.
- D.S. 006-2025-MTC, requisitos para el servicio de transporte de encargos.
- OWASP Top 10.
- Documentación de Railway, Expo EAS, Google Play Console, Socket.IO, PostgreSQL, k6 y Cloudflare R2.
- Documentación interna: `AGENTS.md`, `plan/*.md`, `docs/apf3/*.md` y `backend/src/schema/*.sql`.
