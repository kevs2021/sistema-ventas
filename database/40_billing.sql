-- Comprobantes INTERNOS. No implementa facturacion fiscal/SIN.
BEGIN;
CREATE TABLE app.receipt (
  receipt_id uuid PRIMARY KEY,
  receipt_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  sale_ref uuid NOT NULL UNIQUE,
  currency text NOT NULL DEFAULT 'BOB' CHECK(currency='BOB'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE app.receipt_line (
  receipt_id uuid NOT NULL REFERENCES app.receipt,
  line_no integer NOT NULL CHECK(line_no>0),
  description_at_issue app.nonblank NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0),
  unit_price app.money NOT NULL,
  PRIMARY KEY(receipt_id,line_no)
);
CREATE VIEW app.receipt_total AS SELECT r.receipt_id,sum(l.quantity*l.unit_price) total
 FROM app.receipt r JOIN app.receipt_line l USING(receipt_id) GROUP BY r.receipt_id;
CREATE FUNCTION app.issue_receipt(k uuid, receipt uuid, sale uuid, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; line record; number integer:=0;
BEGIN
  p:=jsonb_build_object('receipt',receipt,'sale',sale,'lines',lines);
  r:=app.begin_command(k,'issue_receipt',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF lines IS NULL OR jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)=0 THEN
    RAISE EXCEPTION 'Comprobante sin lineas' USING ERRCODE='22023'; END IF;
  INSERT INTO app.receipt(receipt_id,sale_ref) VALUES(receipt,sale);
  FOR line IN SELECT * FROM jsonb_to_recordset(lines) AS x(description text,quantity numeric,unit_price numeric) LOOP
    number:=number+1;
    IF line.quantity<>trunc(line.quantity) OR line.unit_price<>round(line.unit_price,2) THEN
      RAISE EXCEPTION 'Precision invalida' USING ERRCODE='22023'; END IF;
    INSERT INTO app.receipt_line VALUES(receipt,number,line.description,line.quantity,line.unit_price);
  END LOOP;
  r:=jsonb_build_object('receipt_id',receipt,'sale_ref',sale);
  RETURN app.end_command(k,'issue_receipt',p,r,receipt,'billing.issued');
END $$;
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON app.receipt
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
CREATE TRIGGER receipt_line_immutable BEFORE UPDATE OR DELETE ON app.receipt_line
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
COMMIT;
