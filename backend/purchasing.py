from uuid import UUID
from fastapi import APIRouter,Depends,HTTPException
from fastapi.responses import JSONResponse
from pydantic import model_validator
from common import *

router=APIRouter()
class Supplier(Model):
    code: str=Field(min_length=1,max_length=40)
    name:Name
    tax_id:str|None=Field(default=None,max_length=30)
class Line(Model):
    ingredient_id:UUID
    quantity:Quantity
    unit_price:Cost
class Purchase(Model):
    supplier_id:UUID
    document:str=Field(min_length=1,max_length=100)
    lines:list[Line]=Field(min_length=1,max_length=100)
    @model_validator(mode='after')
    def unique(self):
        if len({i.ingredient_id for i in self.lines})!=len(self.lines): raise ValueError('Insumos repetidos')
        return self

@router.get('/purchasing/suppliers')
def suppliers(user=Depends(permitted('STOCK'))): return rows('SELECT * FROM app.supplier ORDER BY name')

@router.post('/purchasing/suppliers',status_code=201)
def supplier(body:Supplier,user=Depends(permitted('STOCK'))):
    with db() as c: return c.execute('INSERT INTO app.supplier(code,name,tax_id) VALUES(%s,%s,%s) RETURNING *',(body.code,body.name,body.tax_id or None)).fetchone()

def process(id):
    with psycopg.connect(DATABASE_URL,autocommit=True,row_factory=dict_row,connect_timeout=5) as lock:
        if not lock.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,43)) AS ok',(str(id),)).fetchone()['ok']:
            return one('SELECT operation_id,status,result,last_error FROM app.operation WHERE operation_id=%s',(id,))
        try:
            op=one('SELECT * FROM app.operation WHERE operation_id=%s',(id,))
            if op['status']!='PENDING': return {k:op[k] for k in ['operation_id','status','result','last_error']}
            p=op['payload']; purchase=stable_id(id,'purchase'); stored=False
            try:
                existing=one('SELECT purchase_id FROM app.purchase WHERE purchase_id=%s',(purchase,))
                if not existing:
                    ingredients={i['ingredient_id']:i for i in remote('inventory','GET','/internal/ingredients')}
                    if any(l['ingredient_id'] not in ingredients for l in p['lines']): raise HTTPException(409,'Insumo inexistente o inactivo')
                    lines=[{'ingredient_ref':l['ingredient_id'],'quantity':l['quantity'],'unit_price':l['unit_price'],
                            'unit_code':ingredients[l['ingredient_id']]['unit_code']} for l in p['lines']]
                    with db() as c: execute_fn(c,'receive_purchase',stable_id(id,'create'),purchase,UUID(p['supplier_id']),p['document'],UUID(p['actor']),lines)
                stored=True
                remote('inventory','POST','/internal/receive',{'purchase_id':str(purchase),'actor_id':p['actor'],
                       'lines':[{'ingredient_id':l['ingredient_id'],'quantity':l['quantity']} for l in p['lines']]})
                with db() as c: c.execute("UPDATE app.operation SET status='COMPLETED',result=%s,last_error=NULL,updated_at=now() WHERE operation_id=%s",(Jsonb({'purchase_id':str(purchase)}),id))
            except Exception as exc:
                reject=not stored and ((isinstance(exc,HTTPException) and exc.status_code in (404,409,422)) or isinstance(exc,psycopg.IntegrityError))
                msg=str(exc.detail) if isinstance(exc,HTTPException) else 'Documento duplicado o datos inválidos' if reject else 'Recepción pendiente; se reintentará automáticamente'
                with db() as c: c.execute('UPDATE app.operation SET status=%s,last_error=%s,attempts=attempts+1,updated_at=now() WHERE operation_id=%s',('REJECTED' if reject else 'PENDING',msg[:400],id))
            return one('SELECT operation_id,status,result,last_error FROM app.operation WHERE operation_id=%s',(id,))
        finally: lock.execute('SELECT pg_advisory_unlock(hashtextextended(%s,43))',(str(id),))

@router.post('/purchasing/purchases')
def create_purchase(body:Purchase,key=Depends(command_key),user=Depends(permitted('STOCK'))):
    p={**body.model_dump(mode='json'),'actor':user['sub']}
    with db() as c:
        c.execute('INSERT INTO app.operation(operation_id,payload,actor_ref) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',(key,Jsonb(p),user['sub']))
        if c.execute('SELECT payload FROM app.operation WHERE operation_id=%s',(key,)).fetchone()['payload']!=p: raise HTTPException(409,'Clave utilizada con otros datos')
    result=process(key)
    return JSONResponse(jsonable(result),status_code=201 if result['status']=='COMPLETED' else 409 if result['status']=='REJECTED' else 202)

@router.get('/purchasing/purchases')
def purchases(user=Depends(permitted('STOCK'))):
    return {'purchases':report_purchases(),'pending':rows("SELECT operation_id,status,last_error,created_at FROM app.operation WHERE status='PENDING'")}

@router.get('/internal/report-purchases',dependencies=[Depends(internal)])
def report_purchases():
    return rows('SELECT p.*,s.name AS supplier_name,t.total FROM app.purchase p JOIN app.supplier s USING(supplier_id) JOIN app.purchase_total t USING(purchase_id) ORDER BY created_at DESC')

def recover():
    for op in rows("SELECT operation_id FROM app.operation WHERE status='PENDING' AND updated_at<now()-interval '5 seconds' ORDER BY created_at LIMIT 20"): process(op['operation_id'])
