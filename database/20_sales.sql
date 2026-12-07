BEGIN;
CREATE TABLE app.payment_method(code text PRIMARY KEY);
INSERT INTO app.payment_method VALUES ('CASH'),('QR'),('CARD');
CREATE TABLE app.sale (
  sale_id uuid PRIMARY KEY,
  actor_ref uuid NOT NULL,
  reservation_ref uuid NOT NULL UNIQUE,
  currency text NOT NULL DEFAULT 'BOB' CHECK(currency='BOB'),
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE app.sale_line (
  sale_id uuid NOT NULL REFERENCES app.sale,
  line_no integer NOT NULL CHECK(line_no>0),
  product_ref uuid NOT NULL,
  product_name_at_sale app.nonblank NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0),
  unit_price app.money NOT NULL,
  PRIMARY KEY(sale_id,line_no)
);
CREATE INDEX sale_line_product ON app.sale_line(product_ref);
CREATE TABLE app.payment (
  payment_id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES app.sale,
  method_code text NOT NULL REFERENCES app.payment_method,
  amount app.money NOT NULL CHECK(amount>0),
  external_ref app.nonblank NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(method_code,external_ref)
);
CREATE INDEX payment_sale ON app.payment(sale_id);
CREATE VIEW app.sale_total AS
 SELECT s.sale_id,COALESCE(sum(l.quantity*l.unit_price),0) AS total
 FROM app.sale s LEFT JOIN app.sale_line l USING(sale_id) GROUP BY s.sale_id;
CREATE VIEW app.sale_line_total AS SELECT *, quantity*unit_price AS subtotal FROM app.sale_line;
CREATE FUNCTION app.create_sale(k uuid, sale uuid, actor uuid, reservation uuid, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; line record; number integer:=0;
BEGIN
  p:=jsonb_build_object('sale',sale,'actor',actor,'reservation',reservation,'lines',lines);
  r:=app.begin_command(k,'create_sale',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF lines IS NULL OR jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)=0 THEN
    RAISE EXCEPTION 'Venta sin lineas' USING ERRCODE='22023'; END IF;
  INSERT INTO app.sale(sale_id,actor_ref,reservation_ref) VALUES(sale,actor,reservation);
  FOR line IN SELECT * FROM jsonb_to_recordset(lines)
     AS x(product_ref uuid,product_name text,quantity numeric,unit_price numeric) LOOP
    number:=number+1;
    IF line.quantity<>trunc(line.quantity) OR line.unit_price<>round(line.unit_price,2) THEN
      RAISE EXCEPTION 'Precision de cantidad/precio invalida' USING ERRCODE='22023'; END IF;
    INSERT INTO app.sale_line VALUES(sale,number,line.product_ref,line.product_name,line.quantity,line.unit_price);
  END LOOP;
  r:=jsonb_build_object('sale_id',sale,'status','PENDING','total',(SELECT total FROM app.sale_total WHERE sale_id=sale));
  RETURN app.end_command(k,'create_sale',p,r,sale,'sales.created');
END $$;
CREATE FUNCTION app.record_payment(k uuid, payment uuid, sale uuid, method text, amount numeric, reference text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; state text; due numeric;
BEGIN
  p:=jsonb_build_object('payment',payment,'sale',sale,'method',method,'amount',amount,'reference',reference);
  r:=app.begin_command(k,'record_payment',p); IF r IS NOT NULL THEN RETURN r; END IF;
  UPDATE app.sale AS s SET status=s.status WHERE s.sale_id=record_payment.sale RETURNING s.status INTO state;
  IF NOT FOUND OR state<>'PENDING' THEN RAISE EXCEPTION 'Venta no admite pagos' USING ERRCODE='22023'; END IF;
  IF amount<>round(amount,2) THEN RAISE EXCEPTION 'Precision monetaria invalida' USING ERRCODE='22023'; END IF;
  SELECT total-(SELECT COALESCE(sum(p.amount),0) FROM app.payment p WHERE p.sale_id=sale)
    INTO due FROM app.sale_total WHERE sale_id=sale;
  IF amount>due THEN RAISE EXCEPTION 'Pago excede saldo; el cambio no es ingreso' USING ERRCODE='23514'; END IF;
  INSERT INTO app.payment VALUES(payment,sale,method,amount,reference,clock_timestamp());
  r:=jsonb_build_object('sale_id',sale,'payment_id',payment,'amount',amount);
  RETURN app.end_command(k,'record_payment',p,r,sale,'sales.payment_recorded');
END $$;
CREATE FUNCTION app.finish_sale(k uuid, sale uuid, confirm boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; state text; paid numeric; total numeric;
BEGIN
  p:=jsonb_build_object('sale',sale,'confirm',confirm);
  r:=app.begin_command(k,'finish_sale',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF confirm IS NULL THEN RAISE EXCEPTION 'Accion obligatoria' USING ERRCODE='22023'; END IF;
  UPDATE app.sale AS s SET status=s.status WHERE s.sale_id=finish_sale.sale RETURNING s.status INTO state;
  IF NOT FOUND OR state<>'PENDING' THEN RAISE EXCEPTION 'Venta inexistente o finalizada' USING ERRCODE='22023'; END IF;
  SELECT COALESCE(sum(amount),0) INTO paid FROM app.payment WHERE sale_id=sale;
  SELECT t.total INTO total FROM app.sale_total t WHERE sale_id=sale;
  IF (confirm AND paid<>total) OR (NOT confirm AND paid<>0) THEN
    RAISE EXCEPTION 'Saldo incompatible con confirmacion/anulacion; requiere resolver cobros' USING ERRCODE='23514'; END IF;
  state:=CASE WHEN confirm THEN 'CONFIRMED' ELSE 'CANCELLED' END;
  UPDATE app.sale AS s SET status=state WHERE s.sale_id=finish_sale.sale;
  r:=jsonb_build_object('sale_id',sale,'status',state);
  RETURN app.end_command(k,'finish_sale',p,r,sale,'sales.'||lower(state));
END $$;
CREATE TRIGGER sale_line_immutable BEFORE UPDATE OR DELETE ON app.sale_line
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON app.payment
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
COMMIT;
