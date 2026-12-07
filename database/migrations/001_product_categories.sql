BEGIN;
ALTER TABLE app.product ADD COLUMN IF NOT EXISTS category_code text NOT NULL DEFAULT 'FOOD';
ALTER TABLE app.product ADD COLUMN IF NOT EXISTS available_for_sale boolean NOT NULL DEFAULT true;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='product_category_code_check') THEN
    ALTER TABLE app.product ADD CONSTRAINT product_category_code_check CHECK (category_code IN ('FOOD','DRINK','OTHER'));
  END IF;
END $$;
UPDATE app.product SET category_code='DRINK' WHERE category_code='FOOD' AND lower(name) ~ '(coca|agua|jugo|bebida|refresco)';
GRANT UPDATE (name,current_price,category_code,active,available_for_sale) ON app.product TO inventory_runtime;
CREATE OR REPLACE FUNCTION app.reserve(k uuid, reservation uuid, sale uuid, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb; line record;
BEGIN
  p:=jsonb_build_object('reservation',reservation,'sale',sale,'lines',lines);
  r:=app.begin_command(k,'reserve',p); IF r IS NOT NULL THEN RETURN r; END IF;
  IF lines IS NULL OR jsonb_typeof(lines)<>'array' OR jsonb_array_length(lines)=0 THEN
    RAISE EXCEPTION 'Reserva sin lineas' USING ERRCODE='22023'; END IF;
  INSERT INTO app.reservation(reservation_id,sale_ref) VALUES(reservation,sale);
  -- Lock every affected ingredient in the same global order before checking balances.
  UPDATE app.ingredient i SET active=i.active
    FROM (SELECT x.ingredient_id FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric) ORDER BY x.ingredient_id) ordered_lines
    WHERE i.ingredient_id=ordered_lines.ingredient_id AND i.active;
  IF (SELECT count(DISTINCT x.ingredient_id) FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric)) <>
     jsonb_array_length(lines) THEN RAISE EXCEPTION 'Ingrediente repetido' USING ERRCODE='22023'; END IF;
  FOR line IN SELECT * FROM jsonb_to_recordset(lines) AS x(ingredient_id uuid,quantity numeric) ORDER BY ingredient_id LOOP
    IF line.quantity IS NULL OR line.quantity<=0 OR line.quantity>='Infinity'::numeric OR line.quantity<>round(line.quantity,6) THEN
      RAISE EXCEPTION 'Cantidad de reserva invalida' USING ERRCODE='22023'; END IF;
    IF (SELECT available FROM app.stock WHERE ingredient_id=line.ingredient_id) < line.quantity THEN
      RAISE EXCEPTION 'Stock disponible insuficiente' USING ERRCODE='23514'; END IF;
    INSERT INTO app.reservation_line VALUES(reservation,line.ingredient_id,line.quantity);
  END LOOP;
  r:=jsonb_build_object('reservation_id',reservation,'sale_ref',sale,'status','HELD');
  RETURN app.end_command(k,'reserve',p,r,reservation,'inventory.reserved');
END $$;
COMMIT;

