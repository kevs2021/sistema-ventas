"""Genera secretos distintos para desarrollo y acceso local, sin mostrarlos por consola."""
from pathlib import Path
import secrets

root=Path(__file__).resolve().parents[1]
keys=['POSTGRES_PASSWORD','INVENTORY_PASSWORD','SALES_PASSWORD','PURCHASING_PASSWORD','BILLING_PASSWORD',
      'EXPENSES_PASSWORD','IDENTITY_PASSWORD','REPLICATION_PASSWORD','MONGO_ROOT_PASSWORD','REPORTS_PASSWORD',
      'JWT_SECRET','INTERNAL_TOKEN','ADMIN_PASSWORD','POWERBI_PASSWORD','PGADMIN_DEFAULT_PASSWORD','DBGATE_PASSWORD']
target=root/'.env'
if target.exists():
    print('.env ya existe; se conserva. No se regeneran contraseñas.'); raise SystemExit(0)
values={key:secrets.token_urlsafe(32) for key in keys}
with target.open('x',encoding='utf-8',newline='\n') as f:
    for key,value in values.items(): f.write(f'{key}={value}\n')
    f.write('ADMIN_USERNAME=admin\nPGADMIN_DEFAULT_EMAIL=admin@usnack.com\nDBGATE_LOGIN=admin\nPOWERBI_REPORT_URL=\nAPP_PORT=8088\n')
target.chmod(0o600)
local=root/'.local'; local.mkdir(exist_ok=True)
(local/'ACCESO_LOCAL.txt').write_text('USnack · entorno local\nURL: http://localhost:8088\nUsuario: admin\nContraseña: '+values['ADMIN_PASSWORD']+'\n\nPower BI usuario: powerbi\nPower BI contraseña: '+values['POWERBI_PASSWORD']+'\n\nPgAdmin URL: http://localhost:5050\nPgAdmin usuario: admin@usnack.com\nPgAdmin contraseña: '+values['PGADMIN_DEFAULT_PASSWORD']+'\n\nMongoDB UI URL: http://localhost:8081\nMongoDB UI usuario: admin\nMongoDB UI contraseña: '+values['DBGATE_PASSWORD']+'\n',encoding='utf-8')
(local/'ACCESO_LOCAL.txt').chmod(0o600)
print('Configuración creada. Credenciales privadas en .local/ACCESO_LOCAL.txt.')
