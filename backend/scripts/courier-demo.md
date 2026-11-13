# Courier local de prueba

Cargar o restaurar los datos desde `backend/`:

```sh
node --import tsx scripts/seed-courier-local.ts
```

El script exige que `.env` coincida con `.env.docker`. No es una migración y no se ejecuta al desplegar.

Los locales y las direcciones son ficticios. Cada punto permanece fijo en Paita:

| Local | Latitud | Longitud |
|---|---:|---:|
| Brasa del Puerto | -5.0888 | -81.1138 |
| Pizza Faro | -5.0855 | -81.1118 |
| Bodega La Esquina | -5.0912 | -81.1151 |
| Dulce Marea | -5.0872 | -81.1161 |
| Botica Costa Salud | -5.0899 | -81.1103 |
| Licorería Faro Nocturno | -5.0864 | -81.1132 |

Al crear un pedido, el checkout copia `merchants.address/lat/lng` a `orders.pickup_address/pickup_lat/pickup_lng`. El destino de entrega es el que el cliente elige. La ficha del local muestra el punto de recojo en el mapa.

Cuenta que administra estos seis locales: `courier.demo@mandaditos.test`, contraseña `password123`. El pago manual muestra una imagen “DEMO — NO PAGAR”, sin un QR bancario. Los productos de alcohol requieren verificar mayoría de edad. Sus franjas son de demostración para probarlos a cualquier hora, no horarios comerciales reales.

Las imágenes de muestra se descargan de Unsplash y se guardan en `backend/uploads/`; el catálogo utiliza el servidor local. Los IDs de foto están en el script. Hay 30 productos y seis promociones. Las tarjetas de producto calculan el descuento con las mismas reglas del menú; las promociones de pedido se muestran aparte porque dependen del total del carrito.

## Flujo nuevo de cocina y reparto

Compra sin dirección → pago de productos → preparación → listo y notificación → confirmar
entrega en el mapa y ofrecer tarifa → recibir y elegir contraofertas → recojo y entrega como
Mandaditos. El punto de recojo y la descripción vienen del comercio y del carrito.

Prueba local del flujo y negociación:
`node --env-file=.env --import tsx --test test/courierDestination.test.ts test/courierStages.test.ts`.
Los datos de estas pruebas son temporales; no se envían pagos reales.
