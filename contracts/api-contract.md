# USnack API v1 — contrato inicial

Gateway /api. JSON UTF-8. Importes y cantidades decimales como cadenas; UUID para IDs. Swagger por servicio en `/docs/{servicio}` y OpenAPI JSON en `/openapi/{servicio}.json`; las APIs usan prefijo `/api/{servicio}` (identidad usa `/api/auth`).
Autenticación Bearer JWT, expiración 8 horas, actor derivado del token. ADMIN tiene todos los permisos;
CASHIER vende y consulta catálogo/comprobantes; STOCK administra inventario/compras. Reportes/gastos: ADMIN.
Errores: {detail: string|array}. 401 sin sesión; 403 sin permiso; 404 inexistente;
409 conflicto de negocio/idempotencia; 422 entrada inválida; 503 dependencia no disponible.
Cada servicio valida token y permisos; el gateway no confía en un actor enviado por el navegador.

| Método y ruta | Entrada | Resultado |
|---|---|---|
| POST /auth/login | username, password | access_token, token_type, user |
| GET /auth/me | Bearer | usuario actual |
| GET/POST /auth/users | ADMIN; username, display_name, password, role | lista / usuario sin hash |
| GET /inventory/products | sesión | productos, categoría, receta opcional, precio, modo y disponibilidad |
| POST /inventory/products | ADMIN/STOCK; name, price, category_code (FOOD/DRINK/OTHER), image_url (HTTPS existente o data URI WebP comprimida de carga local), active, available_for_sale, recipe[] opcional | producto |
| PATCH /inventory/products/{id} | ADMIN/STOCK; name, price, category_code, image_url (HTTPS existente o data URI WebP comprimida de carga local), active, available_for_sale, recipe[] opcional | producto |
| GET/POST /inventory/ingredients | sesión / ADMIN/STOCK; name, unit_code (g/ml/unit como unidades base), category_code, minimum_stock e initial_stock (kg/L/unidad en entrada) | existencias y mínimos / insumo |
| GET /inventory/summary | ADMIN/STOCK | indicadores de existencias y 13 semanas de movimientos por insumo |
| GET /inventory/movements | ADMIN/STOCK | historial |
| POST /inventory/counts | ADMIN/STOCK; ingredient_id, counted_quantity en unidad visible, note; Idempotency-Key UUID | calcula y registra diferencia de conteo físico |
| POST /inventory/adjustments | ADMIN/STOCK; ingredient_id, quantity, note; Idempotency-Key UUID | movimiento |
| GET /sales | ADMIN/CASHIER | ventas, detalles de productos por venta y operaciones en curso |
| POST /sales/checkout | ADMIN/CASHIER; items[{product_id,quantity}], payment_method; Idempotency-Key UUID | 201 completado, 202 en proceso, 409 sin stock |
| GET /sales/operations/{id} | ADMIN o actor | estado y último error recuperable |
| POST /sales/operations/{id}/retry | ADMIN o actor | reintento del mismo proceso |
| GET/POST /purchasing/suppliers | ADMIN/STOCK; code, name, tax_id? | proveedor |
| GET /purchasing/purchases | ADMIN/STOCK | compras con estado de recepción |
| POST /purchasing/purchases | ADMIN/STOCK; supplier_id, document, lines[{ingredient_id,quantity,unit_price}]; Idempotency-Key | compra recibida o recepción pendiente |
| GET/POST /expenses/categories | ADMIN | categorías operativas |
| GET/POST /expenses | ADMIN; category_id, description, amount, occurred_at; Idempotency-Key | gastos |
| GET /billing/receipts | ADMIN/CASHIER | comprobantes internos |
| GET /billing/receipts/{id} | ADMIN/CASHIER | cabecera, líneas, total |
| GET /reports/summary | ADMIN | resumen y series de ventas diarias/semanales (13 semanas), pagos y productos desde proyección MongoDB |
| GET /reports/export/{dataset} | ADMIN | CSV de sales/purchases/expenses |
| GET /reports/bi/{dataset} | Basic específico de lectura | JSON para Power Query |

Imágenes de carta: se puede conservar una URL HTTPS existente o elegir una foto local PNG/JPG/WebP; el navegador la convierte a WebP y el API valida su formato y tamaño antes de guardarla. El POS y la Carta muestran una ilustración de respaldo cuando no se define foto. Conteo mínimo e inicial se capturan en kg/L/unidades y se convierten a g/ml/unidad interna.
No hay clientes reales ni pasarela bancaria: CASH/QR/CARD significan cobros registrados por el operador.
No se afirma confirmación bancaria. Sin facturación fiscal, crédito, devoluciones ni impuestos en esta versión.
Precio y receta se consultan en inventario, nunca se aceptan del navegador al vender.
Un producto sin receta usa disponibilidad manual (disponible/agotado), además de poder pausarse en la carta; la receta es opcional y, cuando existe, calcula unidades vendibles y descuenta insumos según cantidades estándar. No obliga a cocina a pesar cada porción.
El comando completo se guarda antes de contactar otros servicios. Reintentos conservan los IDs de cada paso.
Si una respuesta se pierde tras commit se consulta/reintenta la misma operación; no se crea una venta nueva.
Inventario rechaza falta de stock de forma atómica. La finalización tras un fallo se reintenta por un worker persistente.
Los endpoints /internal/* requieren credencial de servicio y nunca se publican por el gateway.
OpenAPI exportado por servicio y colección de regresión acompañarán la implementación.
