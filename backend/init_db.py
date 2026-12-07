"""Bootstrap en volumen NUEVO. No importa el respaldo ni reescribe bases existentes."""
import os
import uuid
from pathlib import Path
from argon2 import PasswordHasher
import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

ROOT=Path(os.environ.get('SCHEMA_DIR','/schema'))
SERVICES={'inventory':'10_inventory.sql','sales':'20_sales.sql','purchasing':'30_purchasing.sql',
          'billing':'40_billing.sql','expenses':'50_expenses.sql','identity':'60_identity.sql'}
FUNCTIONS={'inventory':['move_stock','reserve','finish_reservation'],'sales':['create_sale','record_payment','finish_sale'],
           'purchasing':['receive_purchase'],'billing':['issue_receipt'],'expenses':['record_expense'],'identity':[]}
def admin(database='postgres'):
    return psycopg.connect(host=os.environ.get('PGHOST','postgres'),port=os.environ.get('PGPORT','5432'),
           user='postgres',password=os.environ['POSTGRES_PASSWORD'],dbname=database,autocommit=True)
def id(name): return uuid.uuid5(uuid.NAMESPACE_URL,'usnack-demo:'+name)

def init():
    with admin() as c:
        if c.execute("SELECT to_regclass('public.usnack_bootstrap')").fetchone()[0]:
            # Migrations are idempotent and run on every deployment, without reseeding.
            with admin('usnack_inventory') as d:
                d.execute((ROOT/'migrations/001_product_categories.sql').read_text())
                d.execute((ROOT/'migrations/002_inventory_usability.sql').read_text())
                d.execute((ROOT/'migrations/003_product_image_data.sql').read_text())
            print('Bootstrap previamente completado; se conserva la información.')
            return
        c.execute(sql.SQL('CREATE ROLE replicator LOGIN REPLICATION PASSWORD {}').format(sql.Literal(os.environ['REPLICATION_PASSWORD'])))
        for service,file in SERVICES.items():
            database=f'usnack_{service}'; owner=f'{service}_owner'; role=f'{service}_runtime'
            if c.execute('SELECT 1 FROM pg_database WHERE datname=%s',(database,)).fetchone():
                raise RuntimeError(f'{database} ya existe; no se reinicializa. Usar migraciones.')
            c.execute(sql.SQL('CREATE ROLE {} NOLOGIN').format(sql.Identifier(owner)))
            c.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {}').format(sql.Identifier(role),sql.Literal(os.environ[f'{service.upper()}_PASSWORD'])))
            c.execute(sql.SQL('CREATE DATABASE {} OWNER {}').format(sql.Identifier(database),sql.Identifier(owner)))
            c.execute(sql.SQL('REVOKE ALL ON DATABASE {} FROM PUBLIC').format(sql.Identifier(database)))
            c.execute(sql.SQL('GRANT CONNECT ON DATABASE {} TO {}').format(sql.Identifier(database),sql.Identifier(role)))
            with admin(database) as d:
                d.execute(sql.SQL('SET ROLE {}').format(sql.Identifier(owner)))
                d.execute((ROOT/'00_common.sql').read_text())
                d.execute((ROOT/file).read_text())
                if service=='inventory':
                    d.execute((ROOT/'migrations/001_product_categories.sql').read_text())
                    d.execute((ROOT/'migrations/002_inventory_usability.sql').read_text())
                    d.execute((ROOT/'migrations/003_product_image_data.sql').read_text())
                if service in ('sales','purchasing'): d.execute((ROOT/'70_application.sql').read_text())
                if service=='inventory': d.execute('CREATE TABLE app.checkout_quote(reservation_id uuid PRIMARY KEY REFERENCES app.reservation, request jsonb NOT NULL, quote jsonb NOT NULL)')
                d.execute(sql.SQL('GRANT USAGE ON SCHEMA app TO {}').format(sql.Identifier(role)))
                d.execute(sql.SQL('GRANT SELECT ON ALL TABLES IN SCHEMA app TO {}').format(sql.Identifier(role)))
                for fn in FUNCTIONS[service]:
                    sig=d.execute("SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app' AND p.proname=%s",(fn,)).fetchone()[0]
                    d.execute(sql.SQL('GRANT EXECUTE ON FUNCTION '+sig+' TO {}').format(sql.Identifier(role)))
                writes={'inventory':['ingredient','product','recipe','checkout_quote'],'identity':['app_user','user_role'],
                        'sales':['operation'],'purchasing':['operation','supplier'],'expenses':['expense_category'],'billing':[]}[service]
                for table in writes:
                    d.execute(sql.SQL('GRANT INSERT,UPDATE ON app.{} TO {}').format(sql.Identifier(table),sql.Identifier(role)))
                if service=='inventory': d.execute(sql.SQL('GRANT DELETE ON app.recipe TO {}').format(sql.Identifier(role)))
                if service=='identity':
                    # Single role per user in this application, while original schema permits N:M.
                    d.execute('ALTER TABLE app.user_role ADD CONSTRAINT one_role_per_user UNIQUE(user_id)')
    seed()
    with admin() as c:
        c.execute('CREATE TABLE public.usnack_bootstrap(version integer PRIMARY KEY)')
        c.execute('INSERT INTO public.usnack_bootstrap VALUES(1)')

def seed():
    actor=id('admin')
    with admin('usnack_identity') as d:
        d.execute('INSERT INTO app.app_user(user_id,username,display_name,password_hash) VALUES(%s,%s,%s,%s)',
                  (actor,os.environ.get('ADMIN_USERNAME','admin'),'Administrador',PasswordHasher().hash(os.environ['ADMIN_PASSWORD'])))
        d.execute("INSERT INTO app.user_role VALUES(%s,'ADMIN')",(actor,))
    # El catalogo y las existencias se crean con datos verificados por cada sucursal.
    with admin('usnack_expenses') as d:
        for code,name in [('RENT','Alquiler'),('UTILITIES','Servicios básicos'),('CLEANING','Limpieza e higiene'),('MAINTENANCE','Mantenimiento'),('PAYROLL','Sueldos'),('OTHER','Otros gastos operativos')]:
            d.execute('INSERT INTO app.expense_category(code,name) VALUES(%s,%s)',(code,name))
    print('Bases inicializadas sin ventas, inventario ni proveedores de demostración.')

if __name__=='__main__': init()
