import logging
from uuid import UUID
from typing import Literal
from fastapi import APIRouter,Depends,HTTPException
from fastapi.responses import JSONResponse
from pydantic import model_validator
from inventory import Item
from common import *

router=APIRouter(); log=logging.getLogger('usnack.sales')
class Checkout(Model):
    items:list[Item]=Field(min_length=1,max_length=100)
    payment_method:Literal['CASH','QR','CARD']
    @model_validator(mode='after')
    def unique(self):
        if len({i.product_id for i in self.items})!=len(self.items): raise ValueError('Productos repetidos')
        return self

def operation(id):
    return one('SELECT operation_id,status,result,last_error,created_at FROM app.operation WHERE operation_id=%s',(id,))

def process(id):
    # Session lock belongs only to this attempt; no long SQL transaction spans HTTP.
    with psycopg.connect(DATABASE_URL,autocommit=True,row_factory=dict_row,connect_timeout=5) as lock:
        locked=lock.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,42)) AS ok',(str(id),)).fetchone()['ok']
        if not locked: return operation(id)
        try:
            op=one('SELECT * FROM app.operation WHERE operation_id=%s',(id,))
            if not op or op['status'] in ('COMPLETED','REJECTED'): return operation(id)
            p=op['payload']; sale=stable_id(id,'sale'); reservation=stable_id(id,'reservation'); stage='reserve'
            try:
                quote=remote('inventory','POST','/internal/prepare',{'sale_id':str(sale),'reservation_id':str(reservation),'items':p['items']})
                stage='sale'
                with db() as c: execute_fn(c,'create_sale',stable_id(id,'create'),sale,UUID(p['actor']),reservation,quote['lines'])
                stage='payment'
                with db() as c: execute_fn(c,'record_payment',stable_id(id,'pay'),stable_id(id,'payment'),sale,p['payment_method'],Decimal(quote['total']),str(sale))
                if quote.get('reservation_id'):
                    stage='consume'
                    remote('inventory','POST','/internal/consume',{'reservation_id':str(reservation),'actor_id':p['actor']})
                stage='confirm'
                with db() as c: execute_fn(c,'finish_sale',stable_id(id,'confirm'),sale,True)
                stage='receipt'
                receipt=remote('billing','POST','/internal/issue',{'sale_id':str(sale),'receipt_id':str(stable_id(id,'receipt')),
                         'lines':[{'description':l['product_name'],'quantity':l['quantity'],'unit_price':l['unit_price']} for l in quote['lines']]})
                result={'sale_id':str(sale),'receipt_id':receipt['receipt_id'],'total':quote['total']}
                with db() as c: c.execute("UPDATE app.operation SET status='COMPLETED',result=%s,last_error=NULL,updated_at=now() WHERE operation_id=%s",(Jsonb(result),id))
            except Exception as exc:
                rejected=isinstance(exc,HTTPException) and exc.status_code in (409,422,404) and stage=='reserve'
                message=(str(exc.detail) if isinstance(exc,HTTPException) else 'Dependencia no disponible; la operación se reintentará')[:400]
                with db() as c: c.execute('UPDATE app.operation SET status=%s,last_error=%s,attempts=attempts+1,updated_at=now() WHERE operation_id=%s',
                                         ('REJECTED' if rejected else 'PENDING',message,id))
                log.warning('Checkout %s pendiente/rechazado en %s: %s',id,stage,type(exc).__name__)
            return operation(id)
        finally: lock.execute('SELECT pg_advisory_unlock(hashtextextended(%s,42))',(str(id),))

@router.post('/sales/checkout')
def checkout(body:Checkout,key=Depends(command_key),user=Depends(permitted('CASHIER'))):
    p={**body.model_dump(mode='json'),'actor':user['sub']}
    with db() as c:
        c.execute('INSERT INTO app.operation(operation_id,payload,actor_ref) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',(key,Jsonb(p),user['sub']))
        old=c.execute('SELECT payload FROM app.operation WHERE operation_id=%s',(key,)).fetchone()
        if old['payload']!=p: raise HTTPException(409,'La clave ya pertenece a otra venta. Conserva la clave al reintentar la misma compra.')
    result=process(key)
    return JSONResponse(jsonable(result),status_code=201 if result['status']=='COMPLETED' else 409 if result['status']=='REJECTED' else 202)

def authorize_operation(id,user):
    op=one('SELECT actor_ref FROM app.operation WHERE operation_id=%s',(id,))
    if not op: raise HTTPException(404,'Operación no encontrada')
    if user['role']!='ADMIN' and str(op['actor_ref'])!=user['sub']: raise HTTPException(403,'Operación de otro usuario')

@router.get('/sales/operations/{id}')
def get_operation(id:UUID,user=Depends(permitted('CASHIER'))):
    authorize_operation(id,user); return operation(id)

@router.post('/sales/operations/{id}/retry')
def retry(id:UUID,user=Depends(permitted('CASHIER'))):
    authorize_operation(id,user); return process(id)

@router.get('/sales')
def list_sales(user=Depends(permitted('CASHIER'))):
    return {'sales':report_sales(),'pending':rows("SELECT operation_id,status,last_error,created_at FROM app.operation WHERE status='PENDING' ORDER BY created_at")}

@router.get('/internal/report-sales',dependencies=[Depends(internal)])
def report_sales():
    return rows("""SELECT s.*,t.total,
      (SELECT string_agg(method_code,',') FROM app.payment p WHERE p.sale_id=s.sale_id) AS payment_method,
      (SELECT result->>'receipt_id' FROM app.operation op
       WHERE op.result->>'sale_id'=s.sale_id::text LIMIT 1) AS receipt_id,
      (SELECT jsonb_agg(jsonb_build_object('product_name',l.product_name_at_sale,'quantity',l.quantity,
        'unit_price',l.unit_price,'subtotal',l.quantity*l.unit_price) ORDER BY l.line_no)
       FROM app.sale_line l WHERE l.sale_id=s.sale_id) AS items
      FROM app.sale s JOIN app.sale_total t USING(sale_id) ORDER BY created_at DESC""")

def recover():
    for op in rows("SELECT operation_id FROM app.operation WHERE status='PENDING' AND updated_at<now()-interval '5 seconds' ORDER BY created_at LIMIT 20"):
        process(op['operation_id'])
