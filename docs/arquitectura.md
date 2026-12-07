# Arquitectura implementada

El dibujo es un diagrama de contenedores de la arquitectura; el modelo entidad-relación describe tablas y relaciones y es un documento distinto.

```mermaid
flowchart TB
  U[Usuario / navegador] --> G[Gateway Nginx :8088]
  G --> F[Frontend React + TypeScript]
  G --> I[Identidad · FastAPI]
  G --> S[Ventas · FastAPI]
  G --> V[Inventario · FastAPI]
  G --> P[Compras · FastAPI]
  G --> B[Comprobantes · FastAPI]
  G --> E[Gastos · FastAPI]
  G --> R[Reportes · FastAPI]
  S -->|reservar y consumir| V
  S -->|emitir| B
  P -->|recibir insumos| V
  subgraph PG[PostgreSQL primario · bases privadas]
    DI[(Identidad)]
    DS[(Ventas)]
    DV[(Inventario)]
    DP[(Compras)]
    DB[(Comprobantes)]
    DE[(Gastos)]
  end
  I --> DI
  S --> DS
  V --> DV
  P --> DP
  B --> DB
  E --> DE
  PG -->|WAL asíncrono| RE[(PostgreSQL réplica / solo lectura)]
  R -->|API interna / lectura| S
  R -->|API interna / lectura| P
  R -->|API interna / lectura| E
  R --> M[(MongoDB / proyección de reportes)]
  BI[Power BI Desktop] -->|API de lectura a través del gateway| G
  PG --> BK[Respaldos fuera de las tablas de negocio]
```

Cada servicio FastAPI corre en su propio contenedor, con una base privada y credenciales diferentes, salvo reportes que usa MongoDB. Las seis bases PostgreSQL comparten instancia física para mantener manejable el proyecto académico. El frontend no se conecta a ninguna base. Solo el gateway publica un puerto en localhost. El gateway de la aplicación y el gateway de datos de Microsoft Power BI son componentes distintos.

Las llamadas internas son HTTP autenticado. Las operaciones pendientes se guardan en PostgreSQL y un trabajador las reintenta. No se añadió un broker ni se afirma usar Kafka/RabbitMQ: la coordinación implementada es una secuencia durable de pasos idempotentes.

## Una venta

1. El servidor valida productos y toma precios del catálogo; el cliente no puede fijarlos.
2. Inventario reserva las cantidades bajo bloqueo. Dos cajeros no pueden consumir la misma última unidad.
3. Ventas registra la venta y el cobro confirmado por el operador.
4. Inventario transforma la reserva en consumo; ventas confirma la operación.
5. Comprobantes emite un único documento interno. Si se cae un servicio, el estado pendiente permite continuar desde los pasos idempotentes.

La consistencia entre servicios es eventual. No existe una transacción SQL que abarque todas las bases. Las restricciones de cada base y los reintentos evitan duplicados; un problema permanente exige atención y corrección, no se borra silenciosamente una operación parcialmente procesada.

## Antes y después

El “antes” solo puede documentarse como **arquitectura referida por el usuario**, porque no se recibió el código PHP original: navegador → aplicación PHP con carpetas de controladores/vistas/páginas → base compartida. La estructura exacta y sus dependencias no pueden deducirse de un dump.

El “después” corresponde al código de esta carpeta y al diagrama anterior. Para el ER y auditoría del dump, consultar los documentos de `usnack-redesign`; aquí los esquemas ejecutables son `database/*.sql`.
