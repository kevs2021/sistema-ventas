from uuid import UUID
from fastapi import APIRouter,Depends,HTTPException
from common import *

router=APIRouter()
class ReceiptLine(Model):
    description:Name
    quantity:int=Field(gt=0,le=1000)
    unit_price:Money
class Receipt(Model):
    receipt_id:UUID
    sale_id:UUID
    lines:list[ReceiptLine]=Field(min_length=1,max_length=100)
@router.post('/internal/issue',dependencies=[Depends(internal)])
def issue(body:Receipt):
    with db() as c: return execute_fn(c,'issue_receipt',stable_id(body.receipt_id,'issue'),body.receipt_id,body.sale_id,body.model_dump(mode='json')['lines'])
@router.get('/billing/receipts')
def receipts(user=Depends(permitted('CASHIER'))):
    return rows('SELECT r.*,t.total FROM app.receipt r JOIN app.receipt_total t USING(receipt_id) ORDER BY issued_at DESC LIMIT 500')
@router.get('/billing/receipts/{id}')
def receipt(id:UUID,user=Depends(permitted('CASHIER'))):
    r=one('SELECT r.*,t.total FROM app.receipt r JOIN app.receipt_total t USING(receipt_id) WHERE receipt_id=%s',(id,))
    if not r: raise HTTPException(404,'Comprobante no encontrado')
    r['lines']=rows('SELECT *,quantity*unit_price AS subtotal FROM app.receipt_line WHERE receipt_id=%s ORDER BY line_no',(id,))
    return r
