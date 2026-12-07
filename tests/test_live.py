"""Pruebas HTTP contra servicios y bases REALES de Docker.
Ejecutar en entorno de pruebas separado; crea registros identificados QA.
No elimina datos de negocio ni utiliza el respaldo original.
"""
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
import httpx
import pytest

BASE=os.environ.get('TEST_BASE_URL','http://gateway/api')
ADMIN=os.environ.get('ADMIN_USERNAME','admin')
PASSWORD=os.environ['ADMIN_PASSWORD']
RUN=uuid.uuid4().hex[:8]

def client(): return httpx.Client(base_url=BASE,timeout=40,trust_env=False)
@pytest.fixture(scope='module')
def auth():
    with client() as c:
        r=c.post('/auth/login',json={'username':ADMIN,'password':PASSWORD})
        assert r.status_code==200,r.text
        return {'Authorization':'Bearer '+r.json()['access_token']}

def request(method,path,auth,body=None,key=None):
    with client() as c:
        return c.request(method,path,headers={**auth,**({'Idempotency-Key':str(key)} if key else {})},json=body)

def create_product(auth,stock=10):
    r=request('POST','/inventory/ingredients',auth,{'name':'QA insumo '+uuid.uuid4().hex[:12],'unit_code':'unit'})
    assert r.status_code==201,r.text
    ingredient=r.json()['ingredient_id']
    if stock:
        r=request('POST','/inventory/adjustments',auth,{'ingredient_id':ingredient,'quantity':str(stock),'note':'Apertura QA'},uuid.uuid4())
        assert r.status_code==200,r.text
    r=request('POST','/inventory/products',auth,{'name':'QA producto '+uuid.uuid4().hex[:12],'price':'12.50','recipe':[{'ingredient_id':ingredient,'quantity':'1'}]})
    assert r.status_code==201,r.text
    return ingredient,r.json()['product_id']

def wait_operation(auth,key):
    for _ in range(30):
        r=request('GET',f'/sales/operations/{key}',auth)
        assert r.status_code==200,r.text
        if r.json()['status']!='PENDING': return r.json()
        time.sleep(1)
    pytest.fail('Operación no finalizada')

def balance(auth,ingredient):
    rows=request('GET','/inventory/ingredients',auth).json()
    return Decimal(next(r['available'] for r in rows if r['ingredient_id']==ingredient))

def test_auth_and_internal_routes(auth):
    assert request('GET','/inventory/products',{}).status_code==401
    assert request('GET','/inventory/products',{'Authorization':'Bearer invalid'}).status_code==401
    assert request('POST','/inventory/internal/prepare',auth,{}).status_code==404
    assert request('GET','/auth/me',auth).json()['role']=='ADMIN'
    assert all('password_hash' not in u for u in request('GET','/auth/users',auth).json())

def test_rbac(auth):
    password='QA-'+uuid.uuid4().hex
    username='qa_'+RUN
    r=request('POST','/auth/users',auth,{'username':username,'display_name':'QA cajero','password':password,'role':'CASHIER'})
    assert r.status_code==201,r.text
    login=request('POST','/auth/login',{}, {'username':username,'password':password}).json()
    cashier={'Authorization':'Bearer '+login['access_token']}
    assert request('GET','/expenses',cashier).status_code==403
    assert request('GET','/auth/users',cashier).status_code==403
    assert request('GET','/reports/summary',cashier).status_code==403
    assert request('POST','/inventory/ingredients',cashier,{'name':'No debe crearse','unit_code':'g'}).status_code==403
    assert request('GET','/inventory/products',cashier).status_code==200

def test_invalid_inputs(auth):
    assert request('POST','/inventory/ingredients',auth,{'name':' ','unit_code':'kg'}).status_code==422
    for quantity in [0,-1,1.5]:
        r=request('POST','/sales/checkout',auth,{'items':[{'product_id':str(uuid.uuid4()),'quantity':quantity}],'payment_method':'CASH'},uuid.uuid4())
        assert r.status_code==422,r.text
    assert request('POST','/sales/checkout',auth,{'items':[],'payment_method':'CASH'},uuid.uuid4()).status_code==422
    assert request('POST','/sales/checkout',auth,{'items':[{'product_id':str(uuid.uuid4()),'quantity':1}],'payment_method':'CASH'}).status_code==422


def test_inventory_units_threshold_and_physical_count(auth):
    r=request('POST','/inventory/ingredients',auth,{'name':'QA inventario '+uuid.uuid4().hex[:10],'unit_code':'g','category_code':'PRODUCE','minimum_stock':'0.5','initial_stock':'1.25'})
    assert r.status_code==201,r.text
    ingredient=r.json()['ingredient_id']
    assert Decimal(r.json()['available'])==Decimal('1250.000000')
    assert Decimal(r.json()['minimum_stock'])==Decimal('500.000000')
    assert r.json()['category_code']=='PRODUCE' and not r.json()['low_stock']
    count=request('POST','/inventory/counts',auth,{'ingredient_id':ingredient,'counted_quantity':'0.7','note':'Conteo físico QA'},uuid.uuid4())
    assert count.status_code==200,count.text
    assert Decimal(count.json()['difference'])==Decimal('-550.000000')
    assert balance(auth,ingredient)==Decimal('700.000000')
    assert request('GET','/inventory/summary',auth).status_code==200
    assert len(request('GET','/inventory/summary',auth).json()['weekly_movements'])>=13


def test_product_image_https_and_patch_preserves_when_omitted(auth):
    image='https://example.com/qa-product.jpg'
    created=request('POST','/inventory/products',auth,{'name':'QA imagen '+uuid.uuid4().hex[:10],'price':'9.00','image_url':image})
    assert created.status_code==201,created.text
    product_id=created.json()['product_id']
    assert created.json()['image_url']==image
    updated=request('PATCH',f'/inventory/products/{product_id}',auth,{'name':created.json()['name'],'price':'9.00','category_code':'FOOD','active':True,'available_for_sale':True,'recipe':[]})
    assert updated.status_code==200,updated.text
    assert updated.json()['image_url']==image
    invalid=request('POST','/inventory/products',auth,{'name':'QA imagen inválida '+uuid.uuid4().hex[:8],'price':'9.00','image_url':'http://example.com/image.jpg'})
    assert invalid.status_code==422

def test_checkout_idempotency_and_receipt(auth):
    ingredient,product=create_product(auth,10); key=uuid.uuid4()
    body={'items':[{'product_id':product,'quantity':2}],'payment_method':'CASH'}
    r=request('POST','/sales/checkout',auth,body,key)
    assert r.status_code in (201,202),r.text
    result=wait_operation(auth,key)
    assert result['status']=='COMPLETED',result
    assert Decimal(result['result']['total'])==Decimal('25')
    assert balance(auth,ingredient)==8
    r=request('POST','/sales/checkout',auth,body,key)
    assert r.status_code==201,r.text
    assert r.json()['result']==result['result']
    assert balance(auth,ingredient)==8
    receipt=request('GET','/billing/receipts/'+result['result']['receipt_id'],auth)
    assert receipt.status_code==200,receipt.text
    assert Decimal(receipt.json()['total'])==25
    for _ in range(20):
        listing=request('GET','/sales',auth)
        sale=next((s for s in listing.json()['sales'] if s['sale_id']==result['result']['sale_id']),None)
        if sale and sale.get('items'): break
        time.sleep(1)
    assert sale and sale['items'][0]['product_name'].startswith('QA producto')
    assert sale['items'][0]['quantity']==2
    changed={**body,'payment_method':'QR'}
    assert request('POST','/sales/checkout',auth,changed,key).status_code==409
    assert balance(auth,ingredient)==8

def test_manual_and_mixed_recipe_checkout(auth):
    ingredient,recipe_product=create_product(auth,5)
    manual=request('POST','/inventory/products',auth,{'name':'QA manual '+uuid.uuid4().hex[:10],'price':'7.25','category_code':'DRINK','recipe':[]})
    assert manual.status_code==201,manual.text
    listed=request('GET','/inventory/products',auth).json()
    manual_product=next(p for p in listed if p['product_id']==manual.json()['product_id'])
    assert manual_product['availability_mode']=='MANUAL' and manual_product['available'] is None
    assert manual_product['category_code']=='DRINK'
    body={'items':[{'product_id':recipe_product,'quantity':2},{'product_id':manual_product['product_id'],'quantity':3}],'payment_method':'QR'}
    key=uuid.uuid4(); response=request('POST','/sales/checkout',auth,body,key)
    assert response.status_code in (201,202),response.text
    result=wait_operation(auth,key)
    assert result['status']=='COMPLETED',result
    assert Decimal(result['result']['total'])==Decimal('46.75')
    assert balance(auth,ingredient)==3
    sales=request('GET','/sales',auth).json()['sales']
    sale=next(s for s in sales if s['sale_id']==result['result']['sale_id'])
    assert sorted(item['quantity'] for item in sale['items'])==[2,3]
    assert any(item['quantity']==3 and item['product_name'].startswith('QA manual') for item in sale['items'])
    assert any(item['quantity']==2 and item['product_name'].startswith('QA producto') for item in sale['items'])
    sold_out=request('PATCH',f"/inventory/products/{manual_product['product_id']}",auth,{'name':manual_product['name'],'price':'7.25','category_code':'DRINK','active':True,'available_for_sale':False,'recipe':[]})
    assert sold_out.status_code==200,sold_out.text
    denied=request('POST','/sales/checkout',auth,{'items':[{'product_id':manual_product['product_id'],'quantity':1}],'payment_method':'CASH'},uuid.uuid4())
    assert denied.status_code==409
    available=request('PATCH',f"/inventory/products/{manual_product['product_id']}",auth,{'name':manual_product['name'],'price':'7.25','category_code':'DRINK','active':True,'available_for_sale':True,'recipe':[]})
    assert available.status_code==200,available.text
    paused=request('PATCH',f"/inventory/products/{manual_product['product_id']}",auth,{'name':manual_product['name'],'price':'7.25','category_code':'DRINK','active':False,'available_for_sale':True,'recipe':[]})
    assert paused.status_code==200,paused.text
    denied=request('POST','/sales/checkout',auth,{'items':[{'product_id':manual_product['product_id'],'quantity':1}],'payment_method':'CASH'},uuid.uuid4())
    assert denied.status_code==409

def test_missing_stock_and_duplicate_lines(auth):
    ingredient,product=create_product(auth,1)
    body={'items':[{'product_id':product,'quantity':2}],'payment_method':'CASH'}
    r=request('POST','/sales/checkout',auth,body,uuid.uuid4())
    assert r.status_code==409,r.text
    assert balance(auth,ingredient)==1
    body['items']=[{'product_id':product,'quantity':1}]*2
    assert request('POST','/sales/checkout',auth,body,uuid.uuid4()).status_code==422

def test_concurrent_sales_last_unit(auth):
    ingredient,product=create_product(auth,1)
    body={'items':[{'product_id':product,'quantity':1}],'payment_method':'CASH'}
    keys=[uuid.uuid4() for _ in range(4)]
    with ThreadPoolExecutor(max_workers=4) as executor:
        responses=list(executor.map(lambda k:request('POST','/sales/checkout',auth,body,k),keys))
    assert sum(r.status_code in (201,202) for r in responses)==1,[r.text for r in responses]
    assert sum(r.status_code==409 for r in responses)==3
    for k,r in zip(keys,responses):
        if r.status_code in (201,202): assert wait_operation(auth,k)['status']=='COMPLETED'
    assert balance(auth,ingredient)==0

def test_concurrent_duplicate_checkout(auth):
    ingredient,product=create_product(auth,5); key=uuid.uuid4()
    body={'items':[{'product_id':product,'quantity':1}],'payment_method':'QR'}
    with ThreadPoolExecutor(max_workers=3) as executor:
        responses=list(executor.map(lambda _:request('POST','/sales/checkout',auth,body,key),range(3)))
    assert all(r.status_code in (201,202) for r in responses),[r.text for r in responses]
    assert wait_operation(auth,key)['status']=='COMPLETED'
    assert balance(auth,ingredient)==4

def test_purchase_updates_inventory_once(auth):
    ingredient,product=create_product(auth,0)
    supplier=request('POST','/purchasing/suppliers',auth,{'name':'QA proveedor '+RUN,'code':'QA-'+RUN,'tax_id':None})
    assert supplier.status_code==201,supplier.text
    key=uuid.uuid4(); document='QA-'+str(key)
    body={'supplier_id':supplier.json()['supplier_id'],'document':document,'lines':[{'ingredient_id':ingredient,'quantity':'10','unit_price':'1.235'}]}
    r=request('POST','/purchasing/purchases',auth,body,key)
    assert r.status_code in (201,202),r.text
    for _ in range(15):
        if balance(auth,ingredient)==10: break
        time.sleep(1)
    assert balance(auth,ingredient)==10
    assert request('POST','/purchasing/purchases',auth,body,key).status_code==201
    assert balance(auth,ingredient)==10
    assert request('POST','/purchasing/purchases',auth,body,uuid.uuid4()).status_code==409
    assert balance(auth,ingredient)==10

def test_expenses_and_reports(auth):
    category=request('GET','/expenses/categories',auth).json()[0]['category_id']
    body={'category_id':category,'description':'QA limpieza '+RUN,'amount':'25.50','occurred_at':'2026-12-05T12:00:00-04:00'}
    key=uuid.uuid4()
    a=request('POST','/expenses',auth,body,key); b=request('POST','/expenses',auth,body,key)
    assert a.status_code==b.status_code==201,(a.text,b.text)
    assert a.json()==b.json()
    assert request('POST','/expenses',auth,{**body,'amount':'-1'},uuid.uuid4()).status_code==422
    for _ in range(20):
        r=request('GET','/reports/summary',auth)
        if r.status_code==200 and Decimal(r.json()['total_expenses'])>=Decimal('25.50'): break
        time.sleep(1)
    assert r.status_code==200,r.text
    assert Decimal(r.json()['total_expenses'])>=Decimal('25.50')
    csv=request('GET','/reports/export/sales',auth)
    assert csv.status_code==200 and 'sale_id' in csv.text
    assert request('GET','/reports/bi/sales',{}).status_code==401
    with client() as c:
        r=c.get('/reports/bi/sales',auth=('powerbi',os.environ['POWERBI_PASSWORD']))
    assert r.status_code==200 and isinstance(r.json(),list)

def test_price_is_server_owned(auth):
    ingredient,product=create_product(auth,1)
    r=request('POST','/sales/checkout',auth,{'items':[{'product_id':product,'quantity':1,'price':'0.01'}],'payment_method':'CASH'},uuid.uuid4())
    assert r.status_code==422
    assert balance(auth,ingredient)==1
