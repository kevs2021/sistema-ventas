# USnack · sistema de ventas

Aplicación local funcional para un negocio de comida: React + TypeScript, siete servicios FastAPI, gateway Nginx, PostgreSQL con réplica y MongoDB para reportes. Todos ejecutados en contenedores Docker.

## Abrir el sistema

URL: **http://localhost:8088**. Usuario y contraseña generados en **`.local/ACCESO_LOCAL.txt`**. No publicar ese archivo ni `.env`.

En Ubuntu/WSL, desde `/home/kevin/sistema-ventas`:

```sh
python3 infra/setup.py
docker compose up -d --build
docker compose ps
```

Para aplicar mejoras de esquema sin reinicializar las bases, el contenedor `init` ejecuta migraciones idempotentes al iniciar; los datos de catálogo y ventas se conservan.

En PowerShell se puede entrar con:

```powershell
wsl -d Ubuntu --cd /home/kevin/sistema-ventas
```

El primer inicio crea seis bases privadas, usuarios con permisos limitados, el administrador y un catálogo de demostración. Los siguientes inicios conservan la información. Los volúmenes almacenan los datos; `docker compose down` detiene los contenedores conservándolos. **No usar `down -v` para detener normalmente el sistema.**

## Funciones disponibles

| Área | Implementado |
|---|---|
| Acceso | Contraseñas Argon2, sesión JWT, roles administrador/cajero/inventario |
| Punto de venta | Catálogo, búsqueda, carrito, precios desde servidor, cobro efectivo/QR/tarjeta registrado por operador |
| Carta | Alta sin límite fijo de platos y bebidas, categorías, precios, disponible/agotado/pausado y receta opcional |
| Inventario | Stock físico de insumos, unidades base, conteos, mermas y movimientos inmutables; receta opcional descuenta consumos estimados |
| Reposiciones | Proveedores, documento recibido, suma de insumos al inventario y rechazo de documentos duplicados |
| Ventas | Historial con búsqueda, detalle de artículos/cantidades/pago, operaciones pendientes y recuperación sin duplicar |
| Comprobantes | Comprobante interno imprimible por venta; **sin validez fiscal** |
| Gastos | Categorías, importes y fecha del gasto |
| Reportes | Resumen con gráficas nativas de ventas por día, métodos de pago y productos más vendidos; CSV opcional |
| Usuarios | Creación y asignación de un rol operativo |

La carta permite productos con disponibilidad manual, sin receta obligatoria. Si se configura una receta estándar, el sistema usa esa estimación para validar y descontar ingredientes; no es una instrucción para pesar cada plato al prepararlo. Las cantidades físicas se corrigen con conteos y mermas.

## Arquitectura y datos

Ver [arquitectura](docs/arquitectura.md), [contrato de APIs](contracts/api-contract.md) y [Power BI](docs/power-bi.md). Los scripts normalizados están en `database/`. El dump original no se modifica ni se importa automáticamente: la conversión de datos históricos necesita validar equivalencias y conciliación de saldos. El análisis previo está en `/home/kevin/sitio-web/usnack-redesign`.

Las bases operativas usan claves, restricciones, cantidades decimales, historial inmutable e idempotencia. Cada servicio es dueño de sus tablas. Los identificadores entre servicios se comprueban por API, sin claves foráneas entre bases. Los nombres y precios de líneas históricas son fotografías del momento de la operación; preservan la historia cuando cambia el catálogo. MongoDB es una proyección deliberadamente desnormalizada para lectura.

La réplica es asíncrona y de solo lectura. Sirve para demostrar continuidad de datos y permitir futuras consultas; esta versión lee reportes de MongoDB. **No tiene conmutación automática ni reemplaza los respaldos**. Ambos PostgreSQL están en el mismo equipo: una falla física del equipo afecta a ambos.

## Respaldo y pruebas

```sh
# Pausa brevemente los servicios escritores y los reactiva al terminar.
python3 infra/backup.py

# Pruebas en proyecto aislado; nunca usan las bases del sistema principal.
APP_PORT=8099 docker compose -p sistema-ventas-test up -d --build
mkdir -p test-results
docker run --rm --network sistema-ventas-test_app --env-file .env \
  -v "$PWD/tests:/tests:ro" -v "$PWD/test-results:/results" --user 0 \
  usnack-backend:local pytest /tests/test_live.py -q -p no:cacheprovider --junitxml=/results/api.xml
sh tests/recovery.sh
python3 infra/backup.py --project sistema-ventas-test
python3 tests/storage_check.py
docker compose -p sistema-ventas-test down
```

El respaldo incluye seis dumps PostgreSQL, roles y verificación SHA256 en `.local/backups/`. Los roles contienen hashes de contraseñas: conservarlos cifrados fuera del equipo, junto con una copia protegida de `.env`. MongoDB se reconstruye desde las bases operativas. La prueba de restauración crea una base nueva solo en el proyecto de pruebas y comprueba el conteo de ventas; no sobrescribe datos existentes.

Ver [evidencia y alcance de las pruebas](docs/pruebas.md). Ninguna batería finita demuestra ausencia total de fallos.

## Alcance de esta entrega

Es una primera versión funcional local. No incluye conexión bancaria, integración SIAT, devoluciones/anulaciones con reintegros, múltiples sucursales, turnos/cierre de caja ni facturación electrónica. Los cobros QR/tarjeta son confirmaciones manuales del operador, no comprobaciones de un banco.

Power BI requiere crear/publicar el informe con la cuenta correspondiente. Se entregan consultas M y medidas DAX, no un informe publicado ni un archivo PBIX verificado en Power BI Desktop.

Antes de exponerlo en Internet se necesita HTTPS, administración de secretos, respaldo externo automatizado, monitoreo, pruebas de carga según concurrencia real y definición de recuperación ante desastre. JWT e identificación interna comparten secretos entre servicios en este entorno local; una instalación con mayor aislamiento debe usar firma asimétrica e identidades de servicio. No hay revocación inmediata de sesiones: duran ocho horas. Los reportes sincronizan conjuntos completos cada cinco segundos, apropiado para esta demostración; para un gran historial debe implementarse carga incremental paginada.


## Swagger / OpenAPI

Con el sistema encendido, abre `http://localhost:8088/docs/sales` para explorar ventas. Cambia `sales` por `identity`, `inventory`, `purchasing`, `billing`, `expenses` o `reports` para ver cada servicio. Cada especificación OpenAPI también está en `http://localhost:8088/openapi/sales.json`. Las rutas internas protegidas no pasan por el gateway.


## Explorador web de MongoDB

Abre `http://localhost:8081`. Las credenciales están en `.local/ACCESO_LOCAL.txt`.
DbGate conecta a `usnack_reports` con permisos de solo lectura; MongoDB conserva su puerto privado en Docker.
El contenedor de interfaz se inicia con `docker compose up -d dbgate`.

### Inventario y carta

Las existencias se capturan en kg, L o unidades y se convierten internamente a g/ml/unidad para que recetas y compras sean consistentes. Inventario separa existencias, movimientos y tendencia semanal por insumo; el conteo físico compara lo contado con el saldo calculado. La carta admite URL HTTPS opcional por producto y usa la ilustración integrada cuando no se configura una foto. Los gráficos ofrecen una serie real de 7 días/13 semanas y un ejemplo de demostración claramente rotulado que no crea operaciones.

## Trasladar el proyecto con todos sus datos a otra PC

En la PC que contiene los datos, desde Ubuntu/WSL:

~~~sh
cd ~/sistema-ventas
python3 infra/backup.py
~~~

El comando imprime la ruta del respaldo. Incluye las seis bases operativas, la base de control de PostgreSQL, los roles y MongoDB. Detiene brevemente los servicios escritores mientras crea una copia consistente.

Para subir el proyecto y el respaldo a un repositorio GitHub vacío (reemplaza USUARIO, REPOSITORIO y la carpeta de fecha por los valores reales):

~~~sh
cd ~/sistema-ventas
git init
git add .
git add -f .env .local/ACCESO_LOCAL.txt .local/backups/sistema-ventas/FECHA_DEL_RESPALDO
git commit -m "Proyecto USnack con respaldo de bases"
git branch -M main
git remote add origin https://github.com/USUARIO/REPOSITORIO.git
git push -u origin main
~~~

En la otra PC, con Docker y Git instalados:

~~~sh
git clone https://github.com/USUARIO/REPOSITORIO.git
cd REPOSITORIO
docker compose up -d postgres mongo
python3 infra/restore.py --backup .local/backups/sistema-ventas/FECHA_DEL_RESPALDO
docker compose up -d --build
docker compose ps
~~~

restore.py comprueba hashes y solo restaura si encuentra bases vacías; cancela para proteger datos si detecta contenido existente. Al terminar, la aplicación queda en http://localhost:8088, pgAdmin en http://localhost:5050 y DbGate en http://localhost:8081.

