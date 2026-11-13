# Cancelación de Courier por el cliente — 2026-11-12

El dueño puede cancelar un Courier pagado en PREPARING, PENDING_ASSIGNMENT,
ASSIGNED, PICKED_UP o IN_TRANSIT. Debe elegir un motivo personal: ya no lo necesita,
se equivocó en los datos, lo resolvió de otra forma u otro motivo personal.
OTRO exige explicación (mínimo 10 caracteres). Debe escribir CANCELAR y aceptar el aviso:
el dinero pagado por la comida no será reembolsado. No se cancela lo entregado.

La app reutiliza la hoja de seguridad de Mandados, con texto específico para
Courier y acceso desde Mis pedidos, seguimiento y destino/ofertas. Los pedidos
de Courier no muestran motivos por demoras o problemas con el repartidor, ni avisos
que lo mencionen dentro de la hoja. El backend rechaza esos dos motivos para Courier.
Los pedidos sin pagar mantienen su cancelación sin cobro; un comprobante en revisión espera
la resolución del comercio.

El backend valida dueño y confirmación. Una transacción bloquea el pedido,
cancela cocina y pedido, libera reparto/custodia y retira ofertas pendientes.
Conserva el pedido y su cobro, sin crear reembolso ni contactar la pasarela.
La auditoría conserva motivo, aceptación, fecha y versión del aviso. Tras el
commit se avisa al comercio, al repartidor y a las pantallas del cliente.
Las cancelaciones por incidente del local o administración conservan sus reglas.

Verificación: tipos de backend y app; pruebas HTTP en Docker local con usuarios
propios sin push tokens. Cubrir estados, dueño, confirmaciones omitidas, motivos,
liberación del repartidor, conservación del cobro, ausencia de reembolso,
auditoría, repetición y rechazo tras entrega. No cancelar pedidos reales de prueba.
