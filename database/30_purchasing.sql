BEGIN;
CREATE TABLE app.supplier (
  supplier_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code app.nonblank NOT NULL UNIQUE,
  name app.nonblank NOT NULL,
  tax_id app.nonblank UNIQUE,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE app.purchase (
  purchase_id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES app.supplier,
  supplier_document app.nonblank NOT NULL,
  actor_ref uuid NOT NULL,
  currency text NOT NULL DEFAULT 'BOB' CHECK(currency='BOB'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(supplier_id,supplier_document)
);
CREATE TABLE app.purchase_line (
  purchase_id uuid NOT NULL REFERENCES app.purchase,
  line_no integer NOT NULL CHECK(line_no>0),
  ingredient_ref uuid NOT NULL,
  unit_code text NOT NULL CHECK(unit_code IN ('g','ml','unit')),
  quantity app.quantity NOT NULL,
  unit_price numeric(18,6) NOT NULL CHECK(unit_price>=0 AND unit_price<'Infinity'::numeric),
  PRIMARY KEY(purchase_id,line_no),
  UNIQUE(purchase_id,ingredient_ref)
);
CREATE INDEX purchase_line_ingredient ON app.purchase_line(ingredient_ref);
CREATE VIEW app.purchase_line_total AS SELECT *, round(quantity*unit_price,2) AS subtotal FROM app.purchase_line;
CREATE VIEW app.purchase_total AS
 SELECT p.purchase_id,COALESCE(sum(l.subtotal),0) AS total FROM app.purchase p
 LEFT JOIN app.purchase_line_total l USING(purchase_id) GROUP BY p.purchase_id;
CREATE FUNCTION app.receive_purchase(k uuid, purchase uuid, supplier uuid, document text, actor uuid, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; line record; number integer:=0;
BEGIN
  p:=jsonb_build_object('purchase',purchase,'supplier',supplier,'document',document,'actor',actor,'lines',lines);
  r:=app.begin_command(k,'receive_purchase',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF lines IS NULL OR jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)=0 THEN
    RAISE EXCEPTION 'Compra sin lineas' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM app.supplier AS s WHERE s.supplier_id=receive_purchase.supplier AND s.active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proveedor inexistente o inactivo' USING ERRCODE='22023'; END IF;
  INSERT INTO app.purchase(purchase_id,supplier_id,supplier_document,actor_ref) VALUES(purchase,supplier,document,actor);
  FOR line IN SELECT * FROM jsonb_to_recordset(lines)
    AS x(ingredient_ref uuid,unit_code text,quantity numeric,unit_price numeric) LOOP
    number:=number+1;
    IF line.quantity<>round(line.quantity,6) OR line.unit_price<>round(line.unit_price,6) THEN
      RAISE EXCEPTION 'Precision invalida' USING ERRCODE='22023'; END IF;
    INSERT INTO app.purchase_line VALUES(purchase,number,line.ingredient_ref,line.unit_code,line.quantity,line.unit_price);
  END LOOP;
  r:=jsonb_build_object('purchase_id',purchase,'lines',lines,'actor_ref',actor);
  RETURN app.end_command(k,'receive_purchase',p,r,purchase,'purchasing.received');
END $$;
CREATE TRIGGER purchase_immutable BEFORE UPDATE OR DELETE ON app.purchase
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
CREATE TRIGGER purchase_line_immutable BEFORE UPDATE OR DELETE ON app.purchase_line
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
COMMIT;
