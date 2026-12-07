-- Extensiones específicas del servicio; init_db.py aplica solo las sentencias correspondientes.
-- El contrato de operación durable es igual en ventas/compras, pero sus datos están separados.
CREATE TABLE app.operation (
 operation_id uuid PRIMARY KEY,
 actor_ref uuid NOT NULL,
 payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','REJECTED')),
 result jsonb,
 last_error text,
 attempts integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pending_operations ON app.operation(updated_at) WHERE status='PENDING';
