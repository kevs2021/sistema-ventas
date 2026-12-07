-- Ejecutar en CADA base de servicio nueva. Migracion inicial, no idempotente.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA app;
CREATE DOMAIN app.money AS numeric(18,2)
  CHECK (VALUE >= 0 AND VALUE < 'Infinity'::numeric);
CREATE DOMAIN app.quantity AS numeric(18,6)
  CHECK (VALUE > 0 AND VALUE < 'Infinity'::numeric);
CREATE DOMAIN app.nonblank AS text CHECK (VALUE = btrim(VALUE) AND length(VALUE) > 0);
CREATE TABLE app.command_log (
  command_id uuid PRIMARY KEY,
  operation app.nonblank NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE app.outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_id uuid NOT NULL,
  event_type app.nonblank NOT NULL,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  CHECK (published_at IS NULL OR published_at >= created_at)
);
CREATE INDEX outbox_pending ON app.outbox(created_at, event_id) WHERE published_at IS NULL;
-- Un consumidor inserta inbox + efecto local en UNA transaccion.
CREATE TABLE app.inbox (
  consumer app.nonblank NOT NULL,
  event_id uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (consumer, event_id)
);
CREATE FUNCTION app.begin_command(k uuid, op text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, app AS $$
DECLARE old app.command_log;
BEGIN
  IF k IS NULL OR op IS NULL OR p IS NULL THEN
    RAISE EXCEPTION 'command_id, operation y payload obligatorios' USING ERRCODE='22023';
  END IF;
  -- Serializa reintentos concurrentes de la misma clave. Colisiones solo bloquean.
  PERFORM pg_advisory_xact_lock(hashtextextended(k::text, 0));
  SELECT * INTO old FROM app.command_log WHERE command_id=k;
  IF FOUND THEN
    IF old.operation <> op OR old.payload <> p THEN
      RAISE EXCEPTION 'Clave de idempotencia reutilizada con otro contenido' USING ERRCODE='22023';
    END IF;
    RETURN old.result;
  END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION app.end_command(k uuid, op text, p jsonb, r jsonb,
                                aggregate uuid, event_type text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, app AS $$
BEGIN
  INSERT INTO app.command_log(command_id,operation,payload,result) VALUES(k,op,p,r);
  INSERT INTO app.outbox(aggregate_id,event_type,payload) VALUES(aggregate,event_type,r);
  RETURN r;
END $$;
CREATE FUNCTION app.deny_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Historico inmutable: requiere una operacion compensatoria' USING ERRCODE='55000'; END $$;
-- Funciones internas sin permisos publicos. Las APIs reciben solo funciones de negocio.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMIT;
