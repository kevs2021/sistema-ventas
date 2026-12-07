BEGIN;
ALTER TABLE app.product DROP CONSTRAINT IF EXISTS product_image_url_https_check;
ALTER TABLE app.product ADD CONSTRAINT product_image_url_https_check CHECK (
 image_url IS NULL
 OR (length(image_url)<=500 AND image_url ~ '^https://[^[:space:]]+$')
 OR (length(image_url)<=1400000 AND image_url ~ '^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$')
);
COMMIT;
