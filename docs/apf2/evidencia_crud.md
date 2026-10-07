# Evidencia del CRUD

Generado el 2026-10-07 02:15 con `backend/scripts/apf2/evidencia_crud.sh` contra el backend de pruebas
(mismo build que producción) y la base `mandaditos_k6`. Cada paso muestra la petición, la respuesta de la API
y la fila tal como quedó en PostgreSQL. Los tokens se omiten.

El backend no usa ORM: habla con Postgres por `pg` (node-postgres) con consultas SQL parametrizadas
(`$1, $2…`). Ver la justificación en el contenido 2.

## 1. Mandado (tabla `orders`)

### Create — `POST /orders`

```json
{
    "itemDescription": "Recoger receta en la farmacia",
    "pickupAddress": "Av. Grau 120, Paita",
    "pickupLat": -5.0892,
    "pickupLng": -81.1144,
    "deliveryAddress": "Malecón 340, Paita",
    "deliveryLat": -5.0858,
    "deliveryLng": -81.1068,
    "deliveryFee": 6,
    "itemCategory": "FARMACIA"
}
```

```json
{
  "id": "d059350d-4daa-4acd-9613-7b73a4e5a9d4",
  "status": "PENDING_ASSIGNMENT",
  "itemDescription": "Recoger receta en la farmacia",
  "deliveryFee": 6,
  "itemCategory": "FARMACIA",
  "createdAt": "2026-10-07T12:15:04.883Z"
}
```
HTTP 201 · 0.014028s

```text
                  id                  |       status       |       item_description        | delivery_fee | item_category |         created_at         
--------------------------------------+--------------------+-------------------------------+--------------+---------------+----------------------------
 d059350d-4daa-4acd-9613-7b73a4e5a9d4 | PENDING_ASSIGNMENT | Recoger receta en la farmacia |         6.00 | FARMACIA      | 2026-10-07 07:15:04.883573
(1 fila)

```

### Read — `GET /orders/:id`

```json
{
  "id": "d059350d-4daa-4acd-9613-7b73a4e5a9d4",
  "status": "PENDING_ASSIGNMENT",
  "pickupAddress": "Av. Grau 120, Paita",
  "deliveryAddress": "Malecón 340, Paita",
  "deliveryFee": 6
}
```
HTTP 200 · 0.003438s

### Update — `PUT /orders/:id/fee` (el cliente sube la tarifa de S/6 a S/8)

```text
{"success":true,"deliveryFee":8}
HTTP 200 · 0.007090s
```

```text
                  id                  |       status       | delivery_fee 
--------------------------------------+--------------------+--------------
 d059350d-4daa-4acd-9613-7b73a4e5a9d4 | PENDING_ASSIGNMENT |         8.00
(1 fila)

```

### Delete — `PUT /orders/:id/status` con `CANCELLED`

Un mandado que nadie tomó se borra al cancelarlo (ciclo 18); su rastro queda en `order_audit`.

```text
{"success":true}
HTTP 200 · 0.012508s
```

```text
 filas_en_orders 
-----------------
               0
(1 fila)

```

```text
     action      |               order_id               |         created_at         
-----------------+--------------------------------------+----------------------------
 ORDER_CANCELLED | d059350d-4daa-4acd-9613-7b73a4e5a9d4 | 2026-10-07 07:15:05.092581
(1 fila)

```

## 2. Carta del comercio (tabla `menu_categories`)

### Create — `POST /merchant/:merchantId/categories`

```text
{"id":"a9fc69f6-3d3c-449f-98ac-aea8f57ffe37"}
HTTP 201 · 0.005949s
```

```text
                  id                  |             merchant_id              |      name       | sort_order | is_visible 
--------------------------------------+--------------------------------------+-----------------+------------+------------
 a9fc69f6-3d3c-449f-98ac-aea8f57ffe37 | 44000000-0000-4000-8000-000000000001 | Bebidas heladas |          0 | t
(1 fila)

```

### Update — `PUT /merchant/:merchantId/categories/:id`

```text
{"ok":true}
HTTP 200 · 0.005000s
```

```text
                  id                  |      name       
--------------------------------------+-----------------
 a9fc69f6-3d3c-449f-98ac-aea8f57ffe37 | Bebidas y jugos
(1 fila)

```

### Read — `GET /merchant/:merchantId/menu` (panel del comercio)

```json
{
  "categorias": [
    "Bebidas y jugos",
    "Pollos a la brasa",
    "Bebidas"
  ]
}
```

### Delete — `DELETE /merchant/:merchantId/categories/:id`

```text
{"ok":true}
HTTP 200 · 0.006275s
```

```text
 filas 
-------
     0
(1 fila)

```
