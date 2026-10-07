# Contenido 4 · Retrospectiva del Sprint 4

> **Borrador para validar con el equipo.** Lo arma el historial del repositorio y los planes 62 a 79:
> los datos son reales, pero la parte de personas y proceso la tienen que confirmar los cinco
> integrantes. **Periodo supuesto:** del 10 de septiembre al 7 de octubre de 2026, lo posterior al
> APF1. Si el Sprint 4 del curso corresponde a otras fechas, hay que recalcular la tabla 4.1.

## 4.1 Métricas del sprint

| Métrica | Valor | Fuente |
|---|---:|---|
| Registros de cambios (commits, sin merges) | 79 | `git log --all --no-merges --since 2026-09-10` |
| Funciones nuevas (`feat`) | 31 | idem |
| Correcciones (`fix`) | 25 | idem |
| Documentación (`docs`) | 14 | idem |
| Relación corrección / función nueva | 0,81 | idem |
| Pull Requests unidos a `main` | 2 (#4 y #5) | GitHub |
| Planes trabajados | 62 a 79 (comercios, pedido rápido, foto de perfil, borrado de cuenta, privacidad, ofertas, precio por distancia, términos, sonidos, verificación de correo, Railway y Play) | `plan/` |
| Despliegues a producción | 2 exitosos (2026-09-26) | Railway |

## 4.2 ¿Qué salió bien?

- **El sistema llegó a producción.** El APF1 cerró con "pendiente de despliegue productivo". En este
  sprint, backend y base quedaron en Railway con dominio propio y TLS, y la app quedó publicada en
  la prueba cerrada de Google Play.
- **La migración de Supabase a Railway salió sin pérdida de datos.** Primero se ensayó en local con
  la misma imagen: el ensayo encontró un error del procedimiento (326 sentencias fallaban) antes de
  tocar producción. El corte terminó con conteos idénticos en las 49 tablas.
- **El esquema dejó de depender de un proveedor.** Las 71 migraciones reconstruyen la base desde
  cero, sin fallos.
- **Cumplimiento legal antes de publicar:** política de privacidad, borrado de cuenta desde la app y
  la web, aceptación de términos registrada, retención automática del GPS y del chat, y Libro de
  Reclamaciones.
- **Validación con evidencia:** 44 casos funcionales, 31 pruebas de seguridad y 5 escenarios de
  carga automatizados. Encontraron 8 defectos que ninguna revisión había visto.

## 4.3 ¿Qué dificultades encontraron?

- **Picos de integración en un solo día.** El 17 de septiembre entraron 27 commits en una jornada.
  Es el mismo patrón que el sprint 2 había señalado como problema ("concentrar ciclos en un día").
- **Detalles de la plataforma que solo aparecen en producción.** Con `TRUST_PROXY=1`, el límite de
  login se compartía entre todos los usuarios porque Railway agrega un salto más de proxy. Se midió
  y se corrigió el mismo día (PR #5).
- **Pasos manuales que dependen de permisos.** Los backups de Railway necesitan rol de administrador
  en el workspace y siguen apagados.
- **Ramas que se adelantan a `main`.** Reportes en el chat y verificación de correo tienen sus tablas
  en producción, pero su código no está unido a `main`.
- **Defectos de autorización que pasaron todas las revisiones** (D-04: un repartidor podía
  asignarse su propio mandado). Aparecieron recién al recorrer la matriz de roles caso por caso.

## 4.4 ¿Qué aprendieron?

- **Ensayar la migración con la misma imagen que producción** convierte un corte riesgoso en un
  trámite.
- **Medir antes de suponer.** El cuello de botella del login no estaba en ninguna sospecha previa:
  apareció solo con 300 usuarios simultáneos en k6.
- **Las herramientas de migración pierden cosas en silencio.** `pg_restore --no-privileges` restauró
  todo menos los `REVOKE`. Solo una verificación explícita del estado final lo detecta.
- **"Funciona" no es lo mismo que "está bien protegido".** Hay que probar, para cada endpoint, quién
  *no* debería poder usarlo, además de quién sí.
- **Un resultado inesperado no siempre es un defecto.** De 6 casos que fallaron, ninguno era un error
  del sistema; documentar por qué (no revelar cuentas, no revelar comercios) también es evidencia.

## 4.5 ¿Qué mejorarán para el Sprint 5?

| # | Acción concreta | Responsable | Criterio de cumplido |
|---|---|---|---|
| 1 | Correr `backend/perf/correr_todo.sh` antes de cada PR que toque el backend | Desarrolladores | La batería en verde va adjunta al PR |
| 2 | Llevar a producción las correcciones D-01 a D-04 y aplicar el schema 74 | Dueño del repo | `verificar_bd.sql` en verde contra producción |
| 3 | Activar los backups de Railway y hacer un ensayo de restauración | Dueño del workspace | Una restauración probada y documentada |
| 4 | Unir a `main` las ramas de reportes del chat y verificación de correo | Desarrolladores | `main` refleja lo que hay en producción |
| 5 | Corregir los defectos abiertos D-05 a D-07 | Desarrolladores | Casos de prueba nuevos en verde |
| 6 | Como máximo un ciclo integrado por día, con revisión al día siguiente (acuerdo del sprint 2, otra vez incumplido) | Scrum Master | Sin días con más de 10 commits a `main` |
| 7 | Ensayar la demo completa en producción antes de la exposición | Todo el equipo | Recorrido grabado de punta a punta |
