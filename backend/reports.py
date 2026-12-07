import csv
import io
from decimal import Decimal
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
from typing import Literal
from pymongo import MongoClient,UpdateOne
from fastapi import APIRouter,Depends,HTTPException
from fastapi.responses import Response
from fastapi.security import HTTPBasic,HTTPBasicCredentials
from common import *

router=APIRouter(); basic=HTTPBasic()
mongo=MongoClient(os.environ['MONGO_URL'],serverSelectionTimeoutMS=3000)
store=mongo.get_database('usnack_reports')
Dataset=Literal['sales','purchases','expenses']

def sync():
    for dataset,service,path,key in [('sales','sales','report-sales','sale_id'),('purchases','purchasing','report-purchases','purchase_id'),('expenses','expenses','report-expenses','expense_id')]:
        data=remote(service,'GET',f'/internal/{path}')
        if data:
            # Field updates preserve newly added optional fields on old projections.
            store[dataset].bulk_write([UpdateOne({'_id':row[key]},{'$set':row,'$setOnInsert':{'_id':row[key]}},upsert=True) for row in data],ordered=False)
        store.metadata.update_one({'_id':dataset},{'$set':{'synced_at':datetime.now(timezone.utc),'count':len(data)}},upsert=True)

def dataset_rows(dataset):
    return list(store[dataset].find({}, {'_id':0}).sort('created_at',-1))

@router.get('/reports/summary')
def summary(user=Depends(permitted())):
    sales=[s for s in dataset_rows('sales') if s['status']=='CONFIRMED']
    purchases=dataset_rows('purchases'); expenses=dataset_rows('expenses')
    today=datetime.now(ZoneInfo('America/La_Paz')).date()
    zone=ZoneInfo('America/La_Paz')
    today_sales=[s for s in sales if datetime.fromisoformat(s['created_at']).astimezone(zone).date()==today]
    daily=[]
    for offset in range(6,-1,-1):
        day=today.fromordinal(today.toordinal()-offset)
        rows_for_day=[s for s in sales if datetime.fromisoformat(s['created_at']).astimezone(zone).date()==day]
        daily.append({'date':day.isoformat(),'sales':sum((Decimal(str(s['total'])) for s in rows_for_day),Decimal(0)),'count':len(rows_for_day)})
    monday=today-timedelta(days=today.weekday())
    weekly=[]
    for offset in range(12,-1,-1):
        start=monday-timedelta(weeks=offset); end=start+timedelta(days=7)
        rows_for_week=[sale for sale in sales if start<=datetime.fromisoformat(sale['created_at']).astimezone(zone).date()<end]
        weekly.append({'week_start':start.isoformat(),'sales':sum((Decimal(str(sale['total'])) for sale in rows_for_week),Decimal(0)),'count':len(rows_for_week)})
    payment_totals={}
    product_totals={}
    for sale in sales:
        method=sale.get('payment_method') or 'OTHER'
        payment_totals[method]=payment_totals.get(method,Decimal(0))+Decimal(str(sale['total']))
        for line in sale.get('items') or []:
            name=line.get('product_name','Producto')
            key=name.strip().casefold()
            total=product_totals.setdefault(key,{'name':name.strip(),'quantity':0,'sales':Decimal(0)})
            total['quantity']+=int(line.get('quantity',0)); total['sales']+=Decimal(str(line.get('subtotal',0)))
    sum_sales=sum((Decimal(str(s['total'])) for s in sales),Decimal(0))
    sum_purchases=sum((Decimal(str(s['total'])) for s in purchases),Decimal(0))
    sum_expenses=sum((Decimal(str(s['amount'])) for s in expenses),Decimal(0))
    return {'today_sales':sum((Decimal(str(s['total'])) for s in today_sales),Decimal(0)),
            'today_count':len(today_sales),'total_sales':sum_sales,'total_purchases':sum_purchases,'total_expenses':sum_expenses,
            'operating_difference':sum_sales-sum_purchases-sum_expenses,'sales_count':len(sales),
            'recent_sales':sales[:8],'sync':list(store.metadata.find({}, {'_id':1,'synced_at':1})),
            'daily_sales':daily,'weekly_sales':weekly,'payment_totals':[{'method':k,'total':v} for k,v in payment_totals.items()],
            'top_products':sorted(product_totals.values(),key=lambda r:(r['quantity'],r['sales']),reverse=True)[:5]}

@router.get('/reports/export/{dataset}')
def export(dataset:Dataset,user=Depends(permitted())):
    data=dataset_rows(dataset)
    default={'sales':['sale_id','created_at','status','total','currency','payment_method'],
             'purchases':['purchase_id','created_at','supplier_name','total','currency'],
             'expenses':['expense_id','occurred_at','description','category_name','amount','currency']}
    columns=list(data[0]) if data else default[dataset]
    out=io.StringIO(); writer=csv.DictWriter(out,fieldnames=columns); writer.writeheader()
    for row in data:
        # Avoid spreadsheet formula injection in user-controlled descriptions.
        writer.writerow({k: ("'"+str(v) if isinstance(v,str) and v.startswith(('=','+','-','@','\t','\r')) else v) for k,v in row.items()})
    return Response('\ufeff'+out.getvalue(),media_type='text/csv',headers={'Content-Disposition':f'attachment; filename="{dataset}.csv"'})

@router.get('/reports/bi/{dataset}')
def powerbi(dataset:Dataset,credentials:HTTPBasicCredentials=Depends(basic)):
    if not (secrets.compare_digest(credentials.username,'powerbi') and secrets.compare_digest(credentials.password,os.environ['POWERBI_PASSWORD'])):
        raise HTTPException(401,'Credencial de reportes inválida',headers={'WWW-Authenticate':'Basic'})
    return dataset_rows(dataset)
