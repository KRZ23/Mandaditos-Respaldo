# Ciclo 39 — El panel de administración

**Depende de:** Ciclo 28 (roles y `requireRole`), Ciclo 34 (reseñas), Ciclo 38 (motivos de
cancelación y abandonos), `plan/33` (requisitos del DS 006-2025-MTC)

> **ESTADO: IMPLEMENTADO Y VERIFICADO** (fases 1 a 7).
>
> 18 comprobaciones en verde con `backend/scripts/verificar-ciclo-39.sh`, más el
> vencimiento de documentos comprobado aparte —necesita reiniciar el backend para que el barrido
> corra—. Datos y archivos de prueba borrados.
>
> **Resuelto con `DRIVER_REQUIRES_REVIEW`** (D2): apagada en desarrollo —los repartidores de prueba
> nacen `ACTIVE`— y **en producción va encendida**. Con ella, un repartidor nuevo nace en
> `PENDING_REVIEW`, entra a la app y puede subir sus papeles, pero no se pone en línea hasta que los
> cuatro estén aprobados y vigentes. Los clientes nacen `ACTIVE` siempre.

## 1. De qué se parte

Más de lo que parece, y menos de lo que hace falta.

### 1.1 Lo que ya funciona

`routes/admin.ts` tiene **seis rutas correctamente protegidas**. La protección está bien puesta, en
un solo sitio que cubre el archivo entero:

```ts
router.use('/admin', requireAuth, requireRole('PLATFORM_ADMIN'))
```

Hay **un usuario `PLATFORM_ADMIN`** en la base, y el DW tiene **diez vistas** listas.

### 1.2 Cuatro vistas sin ruta

De las diez, solo seis están expuestas. Estas cuatro existen y nadie las consulta:

| Vista | Qué responde |
|---|---|
| `v_demanda_perdida` | **Cuándo ampliar la flota.** Es la del ciclo 38, la que más costó construir |
| `v_ofertas_resumen` | Cómo se está negociando el precio |
| `v_categorias_populares` | Qué se manda |
| `v_destinatario_resumen` | Cuánto se pide para terceros |

Son cuatro rutas de tres líneas cada una.

### 1.3 Un admin que inicia sesión ve la app de cliente

`RootNavigator` enruta `DRIVER` y **todo lo demás cae en el `else`**, que es `ClientTabs`. No es solo
que falte el panel: el admin entra a una app que consulta `/orders` filtrando por `client_id`, así
que ve un mapa vacío pidiéndole que cree un mandado.

### 1.4 El admin no puede hacer nada

Las seis rutas son `GET`. **Cero rutas de escritura.** No puede cancelar un pedido atascado, ni
liberar a un repartidor bloqueado, ni suspender una cuenta, ni revisar un abandono. Es un tablero de
instrumentos sin volante, y lo que hoy se hace con `UPDATE` a mano en Supabase.

### 1.5 Para moderar personas no hay datos

`users` tiene `id, email, password_hash, first_name, last_name, phone, role, created_at, public_key,
token_version, vehicle_plate`. **Nada más.** No hay estado de la cuenta, ni documentos, ni fecha de
verificación. Aprobar repartidores exige inventar ese modelo, no solo pintarlo.

Y `plan/33` fija qué habría que comprobar antes de dejar a alguien ponerse en línea: **licencia
vigente, SOAT vigente, placa**, casco y chaleco con número de registro, cajuela rotulada. Hoy no se
comprueba ninguno.

## 2. Alcance

Panel completo —ver, actuar y moderar— **en la app móvil primero**, con las rutas pensadas para que
una web posterior las reuse sin cambios. Con siete repartidores las tablas caben en un teléfono; el
día que no quepan, el backend ya estará hecho.

Fuera de alcance: la web, gráficas complejas, exportar a Excel, y cualquier automatismo que sancione
solo (ver D4).

## 3. Modelo de datos — `schema/33_cuentas_y_documentos.sql`

### 3.1 Estado de la cuenta

```sql
ALTER TABLE users
    ADD COLUMN account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (account_status IN ('ACTIVE', 'PENDING_REVIEW', 'SUSPENDED')),
    ADD COLUMN suspended_reason TEXT,
    ADD COLUMN suspended_at TIMESTAMPTZ,
    ADD COLUMN suspended_by UUID REFERENCES users(id);
```

`ACTIVE` por defecto para que **nadie de los que ya existen quede fuera** al aplicar la migración.
Los repartidores nuevos nacen en `PENDING_REVIEW` **si `DRIVER_REQUIRES_REVIEW=true`** (D2), que es
como va en producción.

**Dónde se comprueba.** Suspender no puede ser cosmético: si el suspendido conserva su JWT, sigue
operando hasta que caduque, siete días después. Dos capas:

1. `requireAuth` rechaza a quien no esté `ACTIVE`. Ya lee de la base por `token_version`, así que no
   añade una consulta nueva.
2. `POST /gps/online` lo rechaza además explícitamente, con un mensaje que diga por qué — para que el
   repartidor no crea que es un fallo de la app.

### 3.2 Documentos del repartidor

```sql
CREATE TABLE driver_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('DNI','LICENCIA','SOAT','TARJETA_PROPIEDAD')),
    file_name VARCHAR(255) NOT NULL,     -- como los recibos: nombre aleatorio, servido con auth
    expires_at DATE,                     -- licencia y SOAT vencen; el DNI no, para esto
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX driver_documents_uno_vigente
    ON driver_documents (driver_id, kind) WHERE status <> 'REJECTED';
```

El índice parcial deja **un documento vigente por tipo** y permite volver a subir tras un rechazo,
igual que el patrón de `deliveries` del ciclo 38.

**`expires_at` no es decorativo.** Un SOAT vencido es exactamente el caso que el DS 006-2025-MTC
quiere evitar, así que hay un barrido diario que pasa a `PENDING_REVIEW` a quien se le venza algo
(D3).

### 3.3 Auditoría de lo que hace el admin

```sql
CREATE TABLE admin_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    admin_id UUID NOT NULL REFERENCES users(id),
    action VARCHAR(40) NOT NULL,
    target_type VARCHAR(20) NOT NULL,    -- ORDER | USER | DOCUMENT
    target_id UUID NOT NULL,
    reason TEXT,
    snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Toda escritura del panel pasa por acá. **Sin excepción y sin `reason` opcional**: un panel que puede
suspender cuentas y cancelar pedidos sin dejar rastro es peor que no tener panel, porque concentra
poder sin contrapeso. Es la misma lógica que obliga al repartidor a escribir su percance (ciclo 38).

## 4. Fases

### Fase 1 — Base de datos
`schema/33_cuentas_y_documentos.sql`. Las tres tablas de §3, con `ACTIVE` por defecto verificado
sobre los 7 usuarios que ya existen.

### Fase 2 — Cerrar el círculo de la suspensión
`requireAuth` y `POST /gps/online` comprueban `account_status`. **Va antes que el panel**: sin esto,
el botón de suspender miente.

### Fase 3 — Las cuatro vistas huérfanas
`GET /admin/reports/demanda-perdida`, `/ofertas`, `/categorias`, `/destinatarios`. Tres líneas cada
una, y con eso el DW deja de tener datos que nadie mira.

### Fase 4 — Rutas de acción
Todas con `admin_audit` y `reason` obligatorio:

| Ruta | Para qué |
|---|---|
| `GET /admin/orders` | Pedidos vivos con filtros (estado, antigüedad, repartidor) |
| `POST /admin/orders/:id/cancel` | Cancelar uno atascado. Motivo `ADMIN`, que ya está en la dimensión |
| `POST /admin/orders/:id/release` | Quitárselo a un repartidor sin cancelarlo — reusa `releaseDelivery` |
| `GET /admin/users` | Listado con estado, rol y actividad |
| `POST /admin/users/:id/suspend` | Suspender, con motivo |
| `POST /admin/users/:id/restore` | Devolver a `ACTIVE` |
| `GET /admin/drivers/:id/incidents` | Abandonos y cancelaciones, con el texto del percance |

`GET /admin/drivers/:id/incidents` es el que da sentido al ciclo 38: los datos se guardan desde
entonces y no hay forma de mirarlos.

### Fase 5 — Moderación de documentos
`GET /admin/documents/pending`, `POST /admin/documents/:id/approve`, `.../reject` con motivo. Más la
subida por parte del repartidor y el barrido de vencimientos.

### Fase 6 — La app
`AdminTabs` como tercer navegador en `RootNavigator`, con cuatro pestañas: **Resumen** (KPIs del día),
**Mandados** (lista viva con acciones), **Personas** (usuarios y suspensión) y **Documentos**
(bandeja de revisión). Todo con el sistema de avisos del ciclo 29, sin `Alert.alert`.

### Fase 7 — Verificación
Con un `PLATFORM_ADMIN` de prueba: que un cliente no pueda tocar ninguna ruta `/admin` (403), que
suspender corte la sesión de verdad —no solo el flag—, que cada acción deje su fila en `admin_audit`,
y que un repartidor con SOAT vencido no pueda ponerse en línea. Borrando los datos después.

## 5. Decisiones

- **D1 — El panel va en la app, no en una web.** Con siete repartidores las tablas caben en un
  teléfono, y reusar la sesión, el tema y los avisos que ya existen ahorra el 80% del trabajo. Las
  rutas se diseñan igual de agnósticas, así que la web posterior no obliga a tocar el backend.
- **D2 — Los repartidores nuevos nacen en `PENDING_REVIEW`; los clientes, `ACTIVE`.** Un cliente que
  pide un mandado no manipula la carga de nadie. Un repartidor sí, y el DS 006-2025-MTC exige
  comprobar sus papeles antes. Los 7 usuarios actuales quedan `ACTIVE` por el `DEFAULT`, para no
  dejar fuera al piloto que ya está andando.
- **D3 — Un documento vencido devuelve la cuenta a `PENDING_REVIEW`, no la suspende.** Suspender
  suena a castigo y esto no lo es: se le pide que suba el SOAT nuevo y sigue. La diferencia importa
  para quien vive de esto.
- **D4 — El panel no sanciona solo.** Con siete repartidores, apagar a alguien automáticamente por
  dos abandonos es apagar el 14% de la flota por un mal día. El panel **muestra** los incidentes; la
  decisión es de una persona, y queda firmada en `admin_audit`.
- **D5 — Toda escritura exige motivo.** Sin excepciones. Un panel que concentra el poder de suspender
  y cancelar necesita dejar por qué, o el día que haya una disputa la única versión será la del que
  apretó el botón.
- **D6 — Suspender invalida la sesión.** Subir `token_version`, que es el mecanismo que el ciclo 31
  ya construyó para el reseteo de contraseña. Sin eso, el suspendido opera una semana más.

## 6. Lo que NO entra

- **La web.** Las rutas quedan listas para ella.
- **Exportar informes.** Cuando alguien lo pida de verdad.
- **Métricas en vivo** por socket: el panel refresca al abrir y con un gesto de arrastrar.
- **Gestión de tarifas o comisiones**: depende del ciclo 21, en standby.
