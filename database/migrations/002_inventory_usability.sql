BEGIN;
ALTER TABLE app.ingredient ADD COLUMN IF NOT EXISTS category_code text NOT NULL DEFAULT 'OTHER';
ALTER TABLE app.ingredient ADD COLUMN IF NOT EXISTS minimum_stock numeric(18,6) NOT NULL DEFAULT 0 CHECK(minimum_stock >= 0 AND minimum_stock < 'Infinity'::numeric);
ALTER TABLE app.product ADD COLUMN IF NOT EXISTS image_url text;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ingredient_category_code_check') THEN
  ALTER TABLE app.ingredient ADD CONSTRAINT ingredient_category_code_check CHECK(category_code IN ('PROTEIN','PRODUCE','BEVERAGE','PACKAGING','CLEANING','OTHER'));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='product_image_url_https_check') THEN
  ALTER TABLE app.product ADD CONSTRAINT product_image_url_https_check CHECK(image_url IS NULL OR image_url ~ '^https://[^[:space:]]+$');
 END IF;
END $$;
UPDATE app.ingredient SET category_code=CASE
 WHEN lower(name) ~ '(pollo|carne|salchicha|jamon|queso)' THEN 'PROTEIN'
 WHEN lower(name) ~ '(papa|tomate|cebolla|lechuga|vegetal)' THEN 'PRODUCE'
 WHEN lower(name) ~ '(coca|agua|jugo|bebida|refresco)' THEN 'BEVERAGE'
 WHEN lower(name) ~ '(envase|bolsa|caja|servilleta|vaso)' THEN 'PACKAGING'
 WHEN lower(name) ~ '(limpieza|detergente|lavandina)' THEN 'CLEANING'
 ELSE 'OTHER' END WHERE category_code='OTHER';
UPDATE app.ingredient SET minimum_stock=CASE unit_code WHEN 'g' THEN 2000 WHEN 'ml' THEN 1000 ELSE 6 END WHERE minimum_stock=0;
GRANT UPDATE (image_url) ON app.product TO inventory_runtime;
COMMIT;
