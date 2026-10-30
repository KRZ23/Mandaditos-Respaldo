# Auditoría — el comercio dado de alta desde el panel no puede entrar a "comercios"

**Rama:** `auditoria/acceso-comercio-alta-admin`
**Fecha:** 2026-10-30
**Alcance:** causa raíz. No se cambió código de la app ni del backend.

---

## 1. Síntoma

Un comercio se da de alta desde la app de Play Store (pestaña Comercios del panel
admin) y **el alta responde 201**. La cuenta creada, en cambio, no puede entrar a
**`https://comercios.mandaditos.codigma.pe`**.

---

## 2. Causa raíz

> **La base de datos de producción está detrás del backend desplegado. La migración
> `79_grupos_cartas_locales.sql` no está aplicada, y `GET /my-merchants` depende de
> una tabla que esa migración crea.**

`GET /my-merchants` es la **primera** consulta que hace el panel después de
autenticar, y es un `INNER JOIN` sobre una tabla de la migración 79:

```sql
-- backend/src/routes/merchants.ts:315-323
FROM merchants m
JOIN merchant_groups g ON g.id = m.group_id          -- ← migración 79
LEFT JOIN merchant_users mu ON mu.merchant_id = m.id AND mu.user_id = $1
LEFT JOIN group_users gu ON gu.group_id = g.id AND gu.user_id = $1  -- ← migración 79
WHERE mu.user_id IS NOT NULL OR gu.user_id IS NOT NULL
```

Sin `merchant_groups`, esa consulta lanza un error de SQL y la ruta responde
`500 "No pudimos cargar tus comercios"` (`merchants.ts:340-343`).

Y el login del panel **no tolera ese fallo**:

```ts
// Restaurante-mandaditos/lib/auth.tsx:83-92
const login = useCallback(async (email, password) => {
  const res = await api.post('/auth/login', { email, password })  // ← 200, todo bien
  setToken(res.token)
  setUser(res.user)
  refreshSocketToken()
  const mRes = await api.get('/my-merchants')                     // ← 500, lanza
  ...
}, [])
```

No hay `try/catch` alrededor de `/my-merchants`. El `500` rechaza `login()` entero,
`app/login/page.tsx` lo captura y se queda en la pantalla de login mostrando
*"No pudimos cargar tus comercios"*.

**Resultado:** el login contra `/auth/login` funciona perfectamente, pero el
comercio nunca llega al panel. Ese es exactamente el síntoma reportado.

---

## 3. Por qué el alta sí funciona (y engaña)

`POST /admin/merchants/create-with-user` (`routes/adminMerchants.ts:228-325`) corre
en una sola transacción y toca **cuatro** tablas:

| Paso | Tabla | ¿Toca la migración 79? |
|---|---|---|
| 1. Usuario `MERCHANT` | `users` | No |
| 2. Comercio `ACTIVE` | `merchants` | **No** — no nombra `group_id` |
| 3. Vínculo `OWNER` | `merchant_users` | No |
| 4. Horarios | `merchant_hours` | No |

Ninguna columna de la migración 79 aparece en el `INSERT`. Si los **triggers**
`trg_grupo_por_defecto` / `trg_carta_por_defecto` no existen —que es justo lo que
pasa si la migración no se aplicó—, tampoco se interpone nadie.

Por eso **el alta responde 201 y el comercio aparece en la base**, pero nadie puede
verlo: le falta el grupo que `/my-merchants` exige para devolverlo.

---

## 4. Evidencia recogida

### Lo que está confirmado

| # | Hecho | Cómo se comprobó |
|---|---|---|
| 1 | **El código del backend no tiene el bug** | Flujo completo reproducido en local contra `mandaditos-pg-local`: `POST /admin/merchants/create-with-user` → 201, `POST /auth/login` → 200 (rol `MERCHANT`), `GET /my-merchants` → 200 con el comercio, `GET /merchant/:id` → 200, `GET /merchant/:id/orders` → 200 |
| 2 | **El backend desplegado en producción es el código actual** | Los logs de producción emiten `[Admin] users error: error: column u.invited_at does not exist`. Ese string solo lo produce `routes/adminActions.ts:281`, con la query de la línea 259 que selecciona `u.invited_at`. Si el backend estuviera desplegado con un commit viejo, ese error no existiría |
| 3 | **Producción no tiene la migración 82** | Misma fuente: `users.invited_at` no existe. La crea `82_alta_repartidores.sql` |
| 4 | **CORS no es el problema** | Preflight contra producción: `access-control-allow-origin: https://comercios.mandaditos.codigma.pe` + `access-control-allow-credentials: true`. Correcto |
| 5 | **La config del panel no es el problema** | `panel-comercios` tiene `NEXT_PUBLIC_API_URL=https://api.mandaditos.codigma.pe` |
| 6 | **Las rutas existen en producción** | `/my-merchants`, `/merchant/:id`, `/admin/merchants` responden 401 sin token (pasa el middleware, no 404) |
| 7 | **El rol `MERCHANT` no está bloqueado** | `LoginScreen.tsx` no filtra; `RootNavigator.tsx` sí tiene la rama `MERCHANT → MerchantDrawer`; el login del panel no filtra rol |
| 8 | **Nada lo frena por verificación ni términos** | `email_verification_required` tiene `DEFAULT false` y las altas del admin quedan exentas; `account_status` se escribe `'ACTIVE'`; el panel web no tiene compuerta de términos |
| 9 | **El `merchants` vacío no muestra error** | `dashboard.tsx:248` imprime *"Tienes 0 negocios registrados"*, no bloquea. Así que si `/my-merchants` devolviera 200 vacío se vería eso, no un fallo de acceso |

### Lo que no se pudo confirmar

**El estado real de migraciones de la base de producción.** El Postgres de Railway
solo tiene red privada (`RAILWAY_PRIVATE_DOMAIN`, sin URL pública), y
`railway connect` se niega con *"No supported database found in service"* porque
la imagen es custom (`infra/postgres/Dockerfile`), no la del marketplace. El
túnel SSH automático tampoco arranca por esa misma detección.

La conclusión de la sección 2 descansa en la **convergencia** de las evidencias
1-3 más el hecho de que `AGENTS.md` ya lista las migraciones 76, 77 y 78 como
pendientes de aplicar en producción. **Está sin confirmar al 100 % que la 79
específicamente sea la que falta.**

---

## 5. Alcance: no es solo este comercio

Si la 79 no está aplicada, es casi seguro que tampoco lo estén la 76, 77, 78, 80 y
81 — el propio `AGENTS.md` las lista como pendientes, y la 82 ya está comprobada
como ausente. Cada una rompe algo distinto:

| Migración | Qué crea | Qué está roto sin ella |
|---|---|---|
| `76_mercadopago_split.sql` | `merchant_payment_accounts` | `SQL_PUEDE_COBRAR` (`services/merchantAvailability.ts:53-56`) la consulta: **ningún comercio se puede conectar a Mercado Pago y el catálogo de Courier no filtra correctamente** |
| `77_cobro_courier_cierre.sql` | motivo `SIN_PAGO` | El barrido de pedidos sin pagar no puede cancelarlos |
| `78_cobro_qr_manual.sql` | `merchants.payment_mode` + QR de Yape | El modo QR manual no existe |
| **`79_grupos_cartas_locales.sql`** | **`merchant_groups`, `group_users`, `merchants.group_id`, `fn_franjas_hoy`** | **`/my-merchants` → 500. Ningún comercio puede entrar al panel.** El catálogo de Courier también usa `fn_franjas_hoy` (`SQL_COMERCIO_PEDIBLE`) |
| `80_integracion_comandas.sql` | `group_integrations`, `merchant_order_dispatch` | Integración con Comandas |
| `81_carta_sincronizada.sql` | `menu_variant_links`, etc. | Carta sincronizada con Comandas |
| `82_alta_repartidores.sql` | `users.invited_at` / `activated_at` | **`GET /admin/users` → 500. Confirmado en vivo: el panel no carga la lista de personas** |

> **Patrón:** el backend se desplegó con código de ciclos posteriores sin aplicar
> las migraciones que lo acompañan. `AGENTS.md` ya avisa de esto en *Pendientes
> para producción*: *"Aplicar `76`, `77` y `78` antes de desplegar el backend del
> ciclo 81"* — se desplegó igual.

---

## 6. Cómo confirmarlo (paso que falta)

Consulta de **solo lectura** contra producción. Cualquiera de estas dos vías:

**A. La dueña del proyecto lo comprueba** (5 segundos) en el panel de Railway →
servicio **Postgres** → Data explorer, o con un `psql` de solo lectura:

```sql
SELECT 'merchant_groups' AS objeto,
       to_regclass('public.merchant_groups') IS NOT NULL AS existe;
-- AUSENTE  → causa raíz confirmada
-- existe   → la 79 sí está; hay que seguir buscando
```

Ampliando el diagnóstico:

```sql
SELECT t, CASE WHEN to_regclass('public.'||t) IS NULL THEN 'AUSENTE' ELSE 'existe' END
FROM (VALUES ('merchant_payment_accounts'),('mp_oauth_states'),('merchant_groups'),
             ('group_users'),('menu_lists'),('merchant_order_dispatch'),
             ('group_integrations'),('menu_variant_links'),
             ('driver_shift_subscriptions')) AS v(t);

SELECT table_name||'.'||column_name FROM information_schema.columns
WHERE (table_name='merchants' AND column_name='group_id')
   OR (table_name='users' AND column_name='invited_at');
```

**B. Abrir un proxy TCP temporal** siguiendo `infra/postgres/README.md`. Es un
cambio en la infraestructura de producción, así que **no se hizo en esta
auditoría**: requiere el visto bueno de la dueña. Se borra en cuanto termina la
consulta.

---

## 7. Fix recomendado

1. **Aplicar en producción, en orden, las migraciones que falten** empezando por
   la 76 y hasta la 82. Todas están escritas con `IF NOT EXISTS` / `ADD COLUMN IF
   NOT EXISTS`, así que son seguras de re-ejecutar.
2. **Revisar el resto de migraciones** que el código actual asume y que `AGENTS.md`
   no lista, para no descubrir la siguiente pieza faltante en producción.
3. **Endurecer el despliegue:** hoy el backend se puede publicar con código que
   exige un esquema más nuevo que el de la base. Merece un paso de migración
   explícito en el checklist de release, o un chequeo de arranque que compare el
   esquema real contra el que el código espera.
4. **Tolerar el fallo de `/my-merchants` en el panel:** un 500 en esa consulta
   rompe el login entero y deja al comerciante sin diagnosticar. Merece su propio
   `catch` con un mensaje claro, en vez de rechazar el `login()`.
5. **`GET /admin/users`** dejará de fallar al aplicarse la 82; no requiere cambio
   de código.

---

## 8. Limpieza pendiente

Datos de prueba creados **solo en la base local** (`mandaditos-pg-local`), listos
para borrar:

| Tipo | Correo / nombre | Id |
|---|---|---|
| Usuario | `audit-comercio@mandaditos.pe` | `2e1a61cf-d448-4c16-9499-a22fae86c11f` |
| Comercio | "Audit Reproduccion" | `49f85184-e8e0-4f53-9ff7-4e02e813199f` |

En producción **no se escribió nada**.
