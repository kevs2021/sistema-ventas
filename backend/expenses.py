from datetime import datetime
from uuid import UUID
from fastapi import APIRouter,Depends,HTTPException
from pydantic import AwareDatetime
from common import *

router=APIRouter()
class Category(Model):
    code:str=Field(min_length=1,max_length=40)
    name:Name
class Expense(Model):
    category_id:UUID
    description:str=Field(min_length=3,max_length=300)
    amount:PositiveMoney
    occurred_at:AwareDatetime

@router.get('/expenses/categories')
def categories(user=Depends(permitted())): return rows('SELECT * FROM app.expense_category WHERE active ORDER BY name')
@router.post('/expenses/categories',status_code=201)
def category(body:Category,user=Depends(permitted())):
    with db() as c: return c.execute('INSERT INTO app.expense_category(code,name) VALUES(%s,%s) RETURNING *',(body.code,body.name)).fetchone()
@router.get('/expenses')
def expenses(user=Depends(permitted())): return report_expenses()
@router.post('/expenses',status_code=201)
def expense(body:Expense,key=Depends(command_key),user=Depends(permitted())):
    with db() as c: return execute_fn(c,'record_expense',key,stable_id(key,'expense'),body.category_id,body.description,body.amount,UUID(user['sub']),body.occurred_at)
@router.get('/internal/report-expenses',dependencies=[Depends(internal)])
def report_expenses():
    return rows('SELECT e.*,c.name AS category_name FROM app.expense e JOIN app.expense_category c USING(category_id) ORDER BY occurred_at DESC')
