"""Dos fases para comprobar recuperación con billing detenido entre ellas."""
import json,sys,uuid
from pathlib import Path
from test_live import client,ADMIN,PASSWORD,request,create_product,balance,wait_operation

with client() as c:
    r=c.post('/auth/login',json={'username':ADMIN,'password':PASSWORD})
    r.raise_for_status()
    auth={'Authorization':'Bearer '+r.json()['access_token']}
state=Path('/results/recovery-state.json')
if sys.argv[1]=='prepare':
    ingredient,product=create_product(auth,3)
    key=str(uuid.uuid4())
    state.write_text(json.dumps({'ingredient':ingredient,'product':product,'key':key}))
    print('Preparado producto aislado con 3 unidades.')
elif sys.argv[1]=='outage':
    s=json.loads(state.read_text())
    body={'items':[{'product_id':s['product'],'quantity':1}],'payment_method':'CASH'}
    r=request('POST','/sales/checkout',auth,body,s['key'])
    assert r.status_code==202,r.text
    assert r.json()['status']=='PENDING'
    assert balance(auth,s['ingredient'])==2
    print('PASS: caída de comprobantes devuelve 202 y descuenta inventario una sola vez.')
else:
    s=json.loads(state.read_text())
    result=wait_operation(auth,s['key'])
    assert result['status']=='COMPLETED',result
    assert balance(auth,s['ingredient'])==2
    receipt=request('GET','/billing/receipts/'+result['result']['receipt_id'],auth)
    assert receipt.status_code==200,receipt.text
    print('PASS: recuperación automática completó el comprobante sin duplicar el consumo.')
