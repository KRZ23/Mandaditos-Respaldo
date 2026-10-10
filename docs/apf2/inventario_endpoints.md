# Inventario de endpoints y control de acceso

Generado desde `backend/src/routes/*.ts` con `backend/scripts/apf2/inventario_rutas.py`.

- **Acceso**: quién puede llamar al endpoint según las guardas que tiene delante (`requireAuth`, `requireRole`, `requireMerchantMember/Owner`).
- **403 en el handler**: además de las guardas, el handler rechaza con 403 según el recurso o la cuenta: pedido de otro cliente, repartidor no asignado, cuenta suspendida, etc.
- `GET /health` (monitoreo, público) se define en `index.ts` y no aparece en la tabla.

Total: **151 endpoints**, 10 públicos, 67 con rol exigido, 30 con 403 adicional en el handler.

| Método | Ruta | Acceso | 403 en el handler | Archivo |
|---|---|---|---|---|
| GET | `/admin/account-deletions` | PLATFORM_ADMIN |  | `accountDeletion.ts` |
| POST | `/admin/account-deletions/:id/resolve` | PLATFORM_ADMIN |  | `accountDeletion.ts` |
| POST | `/admin/documents/:id/approve` | PLATFORM_ADMIN |  | `documents.ts` |
| POST | `/admin/documents/:id/reject` | PLATFORM_ADMIN |  | `documents.ts` |
| GET | `/admin/documents/pending` | PLATFORM_ADMIN |  | `documents.ts` |
| GET | `/admin/driver-shifts` | PLATFORM_ADMIN |  | `adminShifts.ts` |
| POST | `/admin/driver-shifts` | PLATFORM_ADMIN |  | `adminShifts.ts` |
| DELETE | `/admin/driver-shifts/:id` | PLATFORM_ADMIN |  | `adminShifts.ts` |
| GET | `/admin/drivers/:id/incidents` | PLATFORM_ADMIN |  | `adminActions.ts` |
| GET | `/admin/merchants` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| GET | `/admin/merchants/:id` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| PUT | `/admin/merchants/:id` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:id/approve` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| GET | `/admin/merchants/:id/documents` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:id/documents` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:id/restore` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:id/suspend` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:merchantId/documents/:docId/approve` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/:merchantId/documents/:docId/reject` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| POST | `/admin/merchants/create-with-user` | PLATFORM_ADMIN |  | `adminMerchants.ts` |
| GET | `/admin/orders` | PLATFORM_ADMIN |  | `adminActions.ts` |
| POST | `/admin/orders/:id/cancel` | PLATFORM_ADMIN |  | `adminActions.ts` |
| POST | `/admin/orders/:id/release` | PLATFORM_ADMIN |  | `adminActions.ts` |
| GET | `/admin/reports/auditoria/:orderId` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/categorias` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/conductores` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/demanda-perdida` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/destinatarios` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/financiero` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/hora-pico` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/ofertas` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/resumen-diario` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/reports/ubicaciones` | PLATFORM_ADMIN |  | `admin.ts` |
| GET | `/admin/users` | PLATFORM_ADMIN |  | `adminActions.ts` |
| POST | `/admin/users/:id/restore` | PLATFORM_ADMIN |  | `adminActions.ts` |
| POST | `/admin/users/:id/suspend` | PLATFORM_ADMIN |  | `adminActions.ts` |
| GET | `/attachments/:id` | Cualquier usuario con sesión | sí | `attachments.ts` |
| POST | `/auth/accept-terms` | Cualquier usuario con sesión |  | `auth.ts` |
| POST | `/auth/forgot-password` | Público |  | `auth.ts` |
| POST | `/auth/login` | Público | sí | `auth.ts` |
| GET | `/auth/me` | Cualquier usuario con sesión |  | `auth.ts` |
| PUT | `/auth/me` | Cualquier usuario con sesión |  | `auth.ts` |
| PUT | `/auth/public-key` | Cualquier usuario con sesión |  | `auth.ts` |
| POST | `/auth/refresh` | Público | sí | `auth.ts` |
| POST | `/auth/register` | Público |  | `auth.ts` |
| POST | `/auth/reset-password` | Público |  | `auth.ts` |
| GET | `/bids/mine` | DRIVER |  | `bids.ts` |
| GET | `/borrar-cuenta` | Público |  | `accountDeletion.ts` |
| POST | `/borrar-cuenta` | Público |  | `accountDeletion.ts` |
| GET | `/claims` | PLATFORM_ADMIN |  | `claims.ts` |
| POST | `/claims` | Público |  | `claims.ts` |
| GET | `/claims/:code` | PLATFORM_ADMIN |  | `claims.ts` |
| PUT | `/claims/:code/resolve` | PLATFORM_ADMIN |  | `claims.ts` |
| POST | `/documents` | DRIVER |  | `documents.ts` |
| GET | `/documents/:id/file` | Cualquier usuario con sesión | sí | `documents.ts` |
| GET | `/documents/mine` | DRIVER |  | `documents.ts` |
| GET | `/driver/shifts/active` | DRIVER |  | `driverShifts.ts` |
| GET | `/driver/shifts/config` | DRIVER |  | `driverShifts.ts` |
| GET | `/driver/shifts/history` | DRIVER |  | `driverShifts.ts` |
| GET | `/drivers/:id/profile` | Cualquier usuario con sesión |  | `drivers.ts` |
| GET | `/drivers/me/stats` | Cualquier usuario con sesión | sí | `drivers.ts` |
| GET | `/gps/drivers` | PLATFORM_ADMIN |  | `gps.ts` |
| GET | `/gps/me` | DRIVER |  | `gps.ts` |
| POST | `/gps/online` | DRIVER | sí | `gps.ts` |
| GET | `/gps/track/:driverId` | Cualquier usuario con sesión | sí | `gps.ts` |
| GET | `/menu-items/:id/options` | Cualquier usuario con sesión |  | `menu.ts` |
| GET | `/merchant/:merchantId` | MERCHANT (miembro) |  | `merchants.ts` |
| PUT | `/merchant/:merchantId` | MERCHANT (OWNER) |  | `merchants.ts` |
| POST | `/merchant/:merchantId/categories` | MERCHANT (miembro) |  | `menu.ts` |
| DELETE | `/merchant/:merchantId/categories/:categoryId` | MERCHANT (miembro) |  | `menu.ts` |
| PUT | `/merchant/:merchantId/categories/:categoryId` | MERCHANT (miembro) |  | `menu.ts` |
| GET | `/merchant/:merchantId/hours` | MERCHANT (miembro) |  | `merchants.ts` |
| PUT | `/merchant/:merchantId/hours` | MERCHANT (OWNER) |  | `merchants.ts` |
| POST | `/merchant/:merchantId/items` | MERCHANT (miembro) |  | `menu.ts` |
| DELETE | `/merchant/:merchantId/items/:itemId` | MERCHANT (miembro) |  | `menu.ts` |
| PUT | `/merchant/:merchantId/items/:itemId` | MERCHANT (miembro) |  | `menu.ts` |
| PUT | `/merchant/:merchantId/items/:itemId/availability` | MERCHANT (miembro) |  | `menu.ts` |
| POST | `/merchant/:merchantId/items/:itemId/option-groups` | MERCHANT (miembro) |  | `menu.ts` |
| GET | `/merchant/:merchantId/menu` | MERCHANT (miembro) |  | `menu.ts` |
| PUT | `/merchant/:merchantId/open` | MERCHANT (miembro) |  | `merchants.ts` |
| DELETE | `/merchant/:merchantId/option-groups/:groupId` | MERCHANT (miembro) |  | `menu.ts` |
| POST | `/merchant/:merchantId/option-groups/:groupId/options` | MERCHANT (miembro) |  | `menu.ts` |
| DELETE | `/merchant/:merchantId/options/:optionId` | MERCHANT (miembro) |  | `menu.ts` |
| GET | `/merchant/:merchantId/orders` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| POST | `/merchant/:merchantId/orders/:orderId/incident` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| POST | `/merchant/:merchantId/orders/:orderId/pickup-code` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| PUT | `/merchant/:merchantId/orders/:orderId/prep-time` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| POST | `/merchant/:merchantId/orders/:orderId/ready` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| POST | `/merchant/:merchantId/orders/:orderId/review` | MERCHANT (miembro) | sí | `merchantOrders.ts` |
| POST | `/merchant/:merchantId/pause` | MERCHANT (miembro) |  | `merchants.ts` |
| GET | `/merchant/:merchantId/promotions` | MERCHANT (miembro) |  | `menu.ts` |
| POST | `/merchant/:merchantId/promotions` | MERCHANT (miembro) |  | `menu.ts` |
| DELETE | `/merchant/:merchantId/promotions/:promoId` | MERCHANT (miembro) |  | `menu.ts` |
| PUT | `/merchant/:merchantId/promotions/:promoId` | MERCHANT (miembro) |  | `menu.ts` |
| PATCH | `/merchant/:merchantId/promotions/:promoId/toggle` | MERCHANT (miembro) |  | `menu.ts` |
| GET | `/merchant/:merchantId/reviews` | MERCHANT (miembro) |  | `merchantOrders.ts` |
| GET | `/merchants` | Cualquier usuario con sesión |  | `merchants.ts` |
| GET | `/merchants/:id` | Cualquier usuario con sesión |  | `merchants.ts` |
| POST | `/merchants/:id/checkout` | Cualquier usuario con sesión |  | `merchantOrders.ts` |
| GET | `/merchants/:id/fee-suggestion` | Cualquier usuario con sesión |  | `merchants.ts` |
| GET | `/merchants/:id/menu` | Cualquier usuario con sesión |  | `menu.ts` |
| GET | `/merchants/:id/reviews` | Cualquier usuario con sesión |  | `merchants.ts` |
| GET | `/messages/unread` | Cualquier usuario con sesión |  | `messages.ts` |
| GET | `/my-merchants` | Cualquier usuario con sesión |  | `merchants.ts` |
| POST | `/offline/sync` | Cualquier usuario con sesión | sí | `offline.ts` |
| GET | `/orders` | Cualquier usuario con sesión |  | `orders.ts` |
| POST | `/orders` | CLIENT |  | `orders.ts` |
| GET | `/orders/:id` | Cualquier usuario con sesión | sí | `orders.ts` |
| POST | `/orders/:id/attachments` | Cualquier usuario con sesión |  | `attachments.ts` |
| GET | `/orders/:id/bids` | Cualquier usuario con sesión | sí | `bids.ts` |
| POST | `/orders/:id/bids` | DRIVER |  | `bids.ts` |
| POST | `/orders/:id/bids/:bidId/accept` | Cualquier usuario con sesión | sí | `bids.ts` |
| DELETE | `/orders/:id/bids/mine` | DRIVER |  | `bids.ts` |
| GET | `/orders/:id/contact` | Cualquier usuario con sesión | sí | `orders.ts` |
| POST | `/orders/:id/delivery-code` | CLIENT | sí | `orders.ts` |
| POST | `/orders/:id/delivery-code/verify` | DRIVER | sí | `orders.ts` |
| PUT | `/orders/:id/delivery-status` | DRIVER | sí | `orders.ts` |
| POST | `/orders/:id/driver-location` | DRIVER | sí | `orders.ts` |
| PUT | `/orders/:id/fee` | Cualquier usuario con sesión | sí | `orders.ts` |
| GET | `/orders/:id/fee-suggestion` | Cualquier usuario con sesión | sí | `orders.ts` |
| POST | `/orders/:id/handoff-code` | DRIVER | sí | `handoff.ts` |
| PUT | `/orders/:id/handoff-point` | DRIVER | sí | `handoff.ts` |
| POST | `/orders/:id/handoff-verify` | DRIVER | sí | `handoff.ts` |
| GET | `/orders/:id/messages` | Cualquier usuario con sesión |  | `messages.ts` |
| POST | `/orders/:id/messages` | Cualquier usuario con sesión |  | `messages.ts` |
| PUT | `/orders/:id/messages/read` | Cualquier usuario con sesión |  | `messages.ts` |
| GET | `/orders/:id/nearby-drivers` | Cualquier usuario con sesión | sí | `orders.ts` |
| POST | `/orders/:id/pickup-code/verify` | DRIVER | sí | `merchantOrders.ts` |
| GET | `/orders/:id/receipt` | Cualquier usuario con sesión | sí | `orders.ts` |
| POST | `/orders/:id/receipt` | DRIVER | sí | `orders.ts` |
| POST | `/orders/:id/release` | DRIVER |  | `handoff.ts` |
| POST | `/orders/:id/review` | CLIENT | sí | `orders.ts` |
| PUT | `/orders/:id/status` | Cualquier usuario con sesión | sí | `orders.ts` |
| GET | `/orders/available` | DRIVER |  | `orders.ts` |
| GET | `/orders/custody` | DRIVER |  | `handoff.ts` |
| GET | `/orders/driver/active` | DRIVER |  | `orders.ts` |
| GET | `/orders/driver/earnings` | DRIVER |  | `orders.ts` |
| GET | `/payments/:orderId/status` | Cualquier usuario con sesión | sí | `payments.ts` |
| POST | `/payments/checkout` | Cualquier usuario con sesión | sí | `payments.ts` |
| POST | `/pricing/quote` | Cualquier usuario con sesión |  | `pricing.ts` |
| GET | `/privacidad` | Público |  | `accountDeletion.ts` |
| POST | `/push/register` | Cualquier usuario con sesión |  | `push.ts` |
| POST | `/push/unregister` | Cualquier usuario con sesión |  | `push.ts` |
| GET | `/users/:id/photo` | Cualquier usuario con sesión |  | `profilePhoto.ts` |
| GET | `/users/:id/public-key` | Cualquier usuario con sesión |  | `messages.ts` |
| DELETE | `/users/me` | Cualquier usuario con sesión |  | `accountDeletion.ts` |
| GET | `/users/me/deletion` | Cualquier usuario con sesión |  | `accountDeletion.ts` |
| DELETE | `/users/me/photo` | Cualquier usuario con sesión |  | `profilePhoto.ts` |
| POST | `/users/me/photo` | Cualquier usuario con sesión |  | `profilePhoto.ts` |
| POST | `/webhooks/culqi` | Público |  | `payments.ts` |
