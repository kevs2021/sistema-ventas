BEGIN;
CREATE TABLE app.expense_category (
  category_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code app.nonblank NOT NULL UNIQUE,
  name app.nonblank NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX expense_category_name ON app.expense_category(lower(name));
CREATE TABLE app.expense (
  expense_id uuid PRIMARY KEY,
  category_id uuid NOT NULL REFERENCES app.expense_category,
  description app.nonblank NOT NULL,
  amount app.money NOT NULL CHECK(amount>0),
  actor_ref uuid NOT NULL,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  currency text NOT NULL DEFAULT 'BOB' CHECK(currency='BOB')
);
CREATE INDEX expense_category_idx ON app.expense(category_id);
CREATE INDEX expense_date_idx ON app.expense(occurred_at);
CREATE FUNCTION app.record_expense(k uuid, expense uuid, category uuid, description text,
                                   amount numeric, actor uuid, occurred timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $$
DECLARE p jsonb; r jsonb;
BEGIN
  p:=jsonb_build_object('expense',expense,'category',category,'description',description,'amount',amount,'actor',actor,'occurred',occurred);
  r:=app.begin_command(k,'record_expense',p); IF r IS NOT NULL THEN RETURN r; END IF;
  PERFORM 1 FROM app.expense_category WHERE category_id=category AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inexistente o inactiva' USING ERRCODE='22023'; END IF;
  IF amount<>round(amount,2) THEN RAISE EXCEPTION 'Precision monetaria invalida' USING ERRCODE='22023'; END IF;
  INSERT INTO app.expense(expense_id,category_id,description,amount,actor_ref,occurred_at)
    VALUES(expense,category,description,amount,actor,occurred);
  r:=jsonb_build_object('expense_id',expense);
  RETURN app.end_command(k,'record_expense',p,r,expense,'expenses.recorded');
END $$;
CREATE TRIGGER expense_immutable BEFORE UPDATE OR DELETE ON app.expense
 FOR EACH ROW EXECUTE FUNCTION app.deny_history_change();
COMMIT;
