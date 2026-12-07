"""Privilegios, réplica de solo lectura y restauración en base desechable aislada."""
import os,subprocess,time,json
from pathlib import Path

root=Path(__file__).resolve().parents[1]
os.chdir(root)
dc=['docker','compose','-p','sistema-ventas-test']
def sql(service,database,query):
    return subprocess.run(dc+['exec','-T',service,'psql','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-Atc',query],capture_output=True,text=True)
primary=sql('postgres','usnack_sales','SELECT count(*) FROM app.sale').stdout.strip()
for _ in range(20):
    replica=sql('postgres-replica','usnack_sales','SELECT count(*) FROM app.sale').stdout.strip()
    if primary==replica: break
    time.sleep(1)
assert primary==replica
assert sql('postgres-replica','postgres','SELECT pg_is_in_recovery()').stdout.strip()=='t'
assert sql('postgres-replica','usnack_sales','CREATE TABLE replica_write_test(id int)').returncode!=0
print('PASS: réplica contiene las ventas y rechaza escrituras.')
q="SELECT has_database_privilege('sales_runtime','usnack_identity','CONNECT'),has_table_privilege('sales_runtime','app.sale','DELETE'),has_table_privilege('sales_runtime','app.sale','UPDATE')"
assert sql('postgres','usnack_sales',q).stdout.strip()=='f|f|f'
print('PASS: ventas no accede a identidad ni modifica o elimina directamente su historial.')
# Unique database name in TEST cluster only; no overwrite/drop of existing databases.
import uuid
name='restore_qa_'+uuid.uuid4().hex[:12]
assert sql('postgres','postgres',f'CREATE DATABASE {name}').returncode==0
backups=root/'.local/backups/sistema-ventas-test'
backup=sorted(backups.iterdir())[-1]
manifest=json.loads((backup/'manifest.json').read_text())
import hashlib
for filename,digest in manifest['files'].items():
    assert hashlib.sha256((backup/filename).read_bytes()).hexdigest()==digest
with (backup/'usnack_sales.dump').open('rb') as stream:
    subprocess.run(dc+['exec','-T','postgres','pg_restore','-U','postgres','--no-owner','--no-privileges','--exit-on-error','-d',name],stdin=stream,check=True)
assert sql('postgres',name,'SELECT count(*) FROM app.sale').stdout.strip()==primary
print('PASS: respaldo verificado por SHA256 y ventas restauradas en base QA independiente.')
