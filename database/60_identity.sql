BEGIN;
CREATE TABLE app.app_user (
  user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username app.nonblank NOT NULL,
  display_name app.nonblank NOT NULL,
  password_hash text NOT NULL CHECK(length(password_hash) BETWEEN 40 AND 255 AND
    (password_hash LIKE '$argon2id$%' OR password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX username_normalized ON app.app_user(lower(username));
CREATE TABLE app.app_role (
  role_code app.nonblank PRIMARY KEY,
  description app.nonblank NOT NULL
);
CREATE TABLE app.user_role (
  user_id uuid NOT NULL REFERENCES app.app_user,
  role_code text NOT NULL REFERENCES app.app_role,
  PRIMARY KEY(user_id,role_code)
);
CREATE INDEX user_role_role ON app.user_role(role_code);
INSERT INTO app.app_role VALUES('ADMIN','Administracion'),('CASHIER','Ventas'),('STOCK','Inventario y compras');
-- La autenticacion y hashing seguro corresponden al servicio, no a este CHECK de formato.
COMMIT;
