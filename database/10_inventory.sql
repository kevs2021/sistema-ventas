BEGIN;
CREATE TABLE app.unit (
  code text PRIMARY KEY CHECK (code IN ('g','ml','unit')),
  name app.nonblank NOT NULL UNIQUE
);
INSERT INTO app.unit VALUES ('g','gramo'),('ml','mililitro'),('unit','unidad');
CREATE TABLE app.ingredient (
  ingredient_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name app.nonblank NOT NULL,
  unit_code text NOT NULL REFERENCES app.unit(code),
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ingredient_name ON app.ingredient(lower(name));
CREATE TABLE app.product (
  product_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name app.nonblank NOT NULL,
  description text,
  current_price app.money NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX product_name ON app.product(lower(name));
CREATE TABLE app.recipe (
  product_id uuid NOT NULL REFERENCES app.product,
  ingredient_id uuid NOT NULL REFERENCES app.ingredient,
  quantity app.quantity NOT NULL,
  PRIMARY KEY(product_id,ingredient_id)
);
CREATE INDEX recipe_ingredient ON app.recipe(ingredient_id);
CREATE TABLE app.reservation (
  reservation_id uuid PRIMARY KEY,
  sale_ref uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'HELD' CHECK(status IN ('HELD','CONSUMED','RELEASED')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE app.reservation_line (
  reservation_id uuid NOT NULL REFERENCES app.reservation,
  ingredient_id uuid NOT NULL REFERENCES app.ingredient,
  quantity app.quantity NOT NULL,
  PRIMARY KEY(reservation_id,ingredient_id)
);
CREATE INDEX reservation_line_ingredient ON app.reservation_line(ingredient_id);
CREATE TABLE app.stock_movement (
  movement_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  command_id uuid NOT NULL,
  ingredient_id uuid NOT NULL REFERENCES app.ingredient,
  quantity numeric(18,6) NOT NULL CHECK(quantity <> 0 AND abs(quantity) < 'Infinity'::numeric),
  reason text NOT NULL CHECK(reason IN ('OPENING','RECEIPT','ADJUSTMENT','CONSUMPTION')),
  reference_id uuid NOT NULL,
  actor_ref uuid NOT NULL,
  note app.nonblank NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(command_id,ingredient_id),
  CHECK ((reason IN ('OPENING','RECEIPT') AND quantity > 0) OR
         (reason='CONSUMPTION' AND quantity < 0) OR reason='ADJUSTMENT')
);
-- Evita duplicar una recepcion aun con otra clave de comando.
CREATE UNIQUE INDEX stock_source_once ON app.stock_movement(reason,reference_id,ingredient_id)
  WHERE reason IN ('OPENING','RECEIPT','CONSUMPTION');
CREATE INDEX movement_ingredient ON app.stock_movement(ingredient_id);
CREATE VIEW app.stock AS
  SELECT i.ingredient_id, i.name, i.unit_code,
    COALESCE(m.on_hand,0) AS on_hand, COALESCE(r.held,0) AS reserved,
    COALESCE(m.on_hand,0)-COALESCE(r.held,0) AS available
  FROM app.ingredient i
  LEFT JOIN (SELECT ingredient_id,sum(quantity) on_hand FROM app.stock_movement GROUP BY 1) m USING(ingredient_id)
  LEFT JOIN (SELECT l.ingredient_id,sum(l.quantity) held FROM app.reservation_line l
             JOIN app.reservation r USING(reservation_id) WHERE r.status='HELD' GROUP BY 1) r USING(ingredient_id);
CREATE FUNCTION app.move_stock(k uuid, ingredient uuid, qty numeric, reason text,
                              reference uuid, actor uuid, note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; available numeric;
BEGIN
  p:=jsonb_build_object('ingredient',ingredient,'qty',qty,'reason',reason,'reference',reference,'actor',actor,'note',note);
  r:=app.begin_command(k,'move_stock',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF reason IS NULL OR reason NOT IN ('OPENING','RECEIPT','ADJUSTMENT') THEN
    RAISE EXCEPTION 'Tipo de movimiento manual invalido' USING ERRCODE='22023'; END IF;
  IF qty IS NULL OR qty=0 OR abs(qty)>='Infinity'::numeric OR qty<>round(qty,6) THEN
    RAISE EXCEPTION 'Cantidad invalida o precision superior a seis decimales' USING ERRCODE='22023'; END IF;
  -- UPDATE sin cambio logico: ademas del lock provoca conflicto seguro en REPEATABLE READ.
  UPDATE app.ingredient AS i SET active=i.active WHERE i.ingredient_id=move_stock.ingredient AND i.active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Insumo inexistente o inactivo' USING ERRCODE='22023'; END IF;
  SELECT s.available INTO available FROM app.stock s WHERE s.ingredient_id=ingredient;
  IF available+qty < 0 THEN RAISE EXCEPTION 'Stock disponible insuficiente' USING ERRCODE='23514'; END IF;
  INSERT INTO app.stock_movement(command_id,ingredient_id,quantity,reason,reference_id,actor_ref,note)
    VALUES(k,ingredient,qty,reason,reference,actor,note);
  r:=jsonb_build_object('ingredient_id',ingredient,'reference_id',reference,'quantity',qty);
  RETURN app.end_command(k,'move_stock',p,r,ingredient,'inventory.moved');
END $$;
-- lines = [{"ingredient_id":"uuid", "quantity":12.500000}]. Siempre unidad base.
CREATE FUNCTION app.reserve(k uuid, reservation uuid, sale uuid, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; line record; n integer;
BEGIN
  p:=jsonb_build_object('reservation',reservation,'sale',sale,'lines',lines);
  r:=app.begin_command(k,'reserve',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF lines IS NULL OR jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)=0 THEN
    RAISE EXCEPTION 'Reserva sin lineas' USING ERRCODE='22023'; END IF;
  INSERT INTO app.reservation(reservation_id,sale_ref) VALUES(reservation,sale);
  -- Toma los bloqueos en orden estable antes de validar, evitando carreras entre recetas.
  UPDATE app.ingredient i SET active=i.active
    FROM (SELECT x.ingredient_id FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric) ORDER BY x.ingredient_id) ordered_lines
    WHERE i.ingredient_id=ordered_lines.ingredient_id AND i.active;
  IF (SELECT count(DISTINCT x.ingredient_id) FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric)) <>
     jsonb_array_length(lines) THEN RAISE EXCEPTION 'Ingrediente repetido' USING ERRCODE='22023'; END IF;
  FOR line IN SELECT * FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric) ORDER BY ingredient_id LOOP
    IF line.quantity IS NULL OR line.quantity<=0 OR line.quantity>='Infinity'::numeric OR line.quantity<>round(line.quantity,6) THEN
      RAISE EXCEPTION 'Cantidad de reserva invalida' USING ERRCODE='22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM app.ingredient WHERE ingredient_id=line.ingredient_id AND active) THEN RAISE EXCEPTION 'Insumo inexistente o inactivo' USING ERRCODE='22023'; END IF;
    IF (SELECT available FROM app.stock WHERE ingredient_id=line.ingredient_id) < line.quantity THEN
      RAISE EXCEPTION 'Stock disponible insuficiente' USING ERRCODE='23514'; END IF;
    INSERT INTO app.reservation_line VALUES(reservation,line.ingredient_id,line.quantity);
  END LOOP;
  r:=jsonb_build_object('reservation_id',reservation,'sale_ref',sale,'status','HELD');
  RETURN app.end_command(k,'reserve',p,r,reservation,'inventory.reserved');
END $$;
CREATE FUNCTION app.finish_reservation(k uuid, reservation uuid, consume boolean, actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; state text; line record;
BEGIN
  p:=jsonb_build_object('reservation',reservation,'consume',consume,'actor',actor);
  r:=app.begin_command(k,'finish_reservation',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF consume IS NULL OR actor IS NULL THEN RAISE EXCEPTION 'Parametros obligatorios' USING ERRCODE='22023'; END IF;
  SELECT status INTO state FROM app.reservation AS r WHERE r.reservation_id=finish_reservation.reservation FOR UPDATE;
  IF NOT FOUND OR state<>'HELD' THEN RAISE EXCEPTION 'Reserva inexistente o ya finalizada' USING ERRCODE='22023'; END IF;
  FOR line IN SELECT * FROM app.reservation_line WHERE reservation_id=reservation ORDER BY ingredient_id LOOP
    UPDATE app.ingredient SET active=active WHERE ingredient_id=line.ingredient_id;
    IF consume THEN
      INSERT INTO app.stock_movement(command_id,ingredient_id,quantity,reason,reference_id,actor_ref,note)
        VALUES(k,line.ingredient_id,-line.quantity,'CONSUMPTION',reservation,actor,'Consumo de reserva');
    END IF;
  END LOOP;
  state:=CASE WHEN consume THEN 'CONSUMED' ELSE 'RELEASED' END;
  UPDATE app.reservation AS r SET status=state WHERE r.reservation_id=finish_reservation.reservation;
  r:=jsonb_build_object('reservation_id',reservation,'status',state);
  RETURN app.end_command(k,'finish_reservation',p,r,reservation,'inventory.'||lower(state));
END $$;
-- El ledger y las lineas historicas no se reescriben, ni siquiera por DML accidental.
CREATE FUNCTION app.deny_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Registro historico inmutable' USING ERRCODE='55000'; END $$;
CREATE TRIGGER movement_immutable BEFORE UPDATE OR DELETE ON app.stock_movement
  FOR EACH ROW EXECUTE FUNCTION app.deny_change();
CREATE TRIGGER reservation_line_immutable BEFORE UPDATE OR DELETE ON app.reservation_line
  FOR EACH ROW EXECUTE FUNCTION app.deny_change();
CREATE FUNCTION app.immutable_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit_code IS DISTINCT FROM OLD.unit_code THEN
    RAISE EXCEPTION 'Unidad base inmutable; crear otro insumo o migracion explicita' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ingredient_unit_immutable BEFORE UPDATE OF unit_code ON app.ingredient
  FOR EACH ROW EXECUTE FUNCTION app.immutable_unit();
COMMIT;
