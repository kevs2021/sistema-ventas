# Revisión funcional

Registro de pruebas del sistema y la actualización de Carta, inventario y reportes.

## Resultado comprobado

- En la revisión inicial pasaron 10 grupos HTTP: autenticación/roles, validaciones, ventas y compras, idempotencia, concurrencia por última unidad, gastos, reportes y rechazo de precios enviados por el cliente.
- Con Billing detenido, el checkout quedó pendiente (HTTP 202); al reactivarlo, terminó sin volver a descontar inventario.
- La réplica PostgreSQL tenía los datos y rechazó escrituras.
- El rol de ventas no pudo acceder a identidad ni modificar o borrar el historial directamente.
- Se verificó SHA256 del respaldo y se restauró ventas en una base QA nueva.
- Swagger respondió 200 en los siete servicios. El resumen autenticado y el endpoint BI de ventas también respondieron 200. Los siete contenedores backend principales están healthy.

## Cambios nuevos y validación

- Carta permite comida, bebida u otro; las recetas son opcionales. Sin receta, el producto puede estar disponible, agotado manualmente o pausado. Con receta, se valida y descuenta stock de insumos.
- Ventas ahora expone artículos, cantidades, precio, subtotal y comprobante para buscarlos en Historial.
- Mongo conserva la proyección por venta y agrega detalle; Resumen calcula siete días, pagos y productos destacados.
- Se añadieron escenarios de prueba de producto manual, pedido mixto, detalle, stock consumido y producto pausado en `tests/test_live.py`.
- El build de frontend pasó con `tsc -b` y `vite build` dentro de Docker.
- Pasaron 11 grupos de pruebas HTTP en `sistema-ventas-test`: autenticación/roles, validaciones, checkout, idempotencia, stock insuficiente, concurrencia, compra, gastos/reportes y precio de servidor, más producto manual, pedido mixto y detalle de artículos.
- El stack principal se reconstruyó con `docker compose up -d --build`; la migración agregó `category_code` y `available_for_sale` en `app.product` sin reiniciar datos.
- La primera corrida encontró una referencia accidental a la tabla de Billing desde la base de Ventas y luego nombres de columnas del detalle equivocados. Se corrigió la consulta para usar el resultado de la operación y las columnas reales del esquema. La corrida final pasó 11/11.

## Reproducir la batería integrada

Desde Ubuntu en `/home/kevin/sistema-ventas`:

```sh
docker compose up -d --build
APP_PORT=8099 docker compose -p sistema-ventas-test up -d --build
docker run --rm --network sistema-ventas-test_app --env-file .env \
  -v "$PWD/tests:/tests:ro" -v "$PWD/test-results:/results" --user 0 \
  usnack-backend:local pytest /tests/test_live.py -q -p no:cacheprovider
docker compose -p sistema-ventas-test down
```

Las pruebas anteriores cubren flujos principales, no todos los endpoints, carga alta ni todos los casos posibles. La réplica sigue siendo asíncrona y local, sin failover automático, y no sustituye respaldos externos. El conjunto de reportes se sincroniza completo cada cinco segundos; para historiales grandes se necesitará paginación/carga incremental.

## Swagger

Abre http://localhost:8088/docs/identity, /docs/inventory, /docs/sales, /docs/purchasing, /docs/billing, /docs/expenses o /docs/reports. Especificaciones JSON: http://localhost:8088/openapi/{servicio}.json. Swagger usa el prefijo correcto /api/{servicio} (identidad usa /api/auth). Las rutas internas no se publican.
