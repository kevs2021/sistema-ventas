import importlib
import logging
import threading
from contextlib import asynccontextmanager
from decimal import Decimal
from fastapi import FastAPI,Request
from fastapi.encoders import ENCODERS_BY_TYPE
from fastapi.responses import JSONResponse
from psycopg import Error as DatabaseError
from pymongo.errors import PyMongoError
from common import SERVICE,db

logging.basicConfig(level=logging.INFO)
ENCODERS_BY_TYPE[Decimal]=str
modules={'identity':'identity','inventory':'inventory','sales':'sales','purchasing':'purchasing',
         'billing':'billing','expenses':'expenses','reports':'reports'}
module=importlib.import_module(modules[SERVICE])
stop=threading.Event()
def worker():
    while not stop.wait(5):
        try:
            if SERVICE in ('sales','purchasing'): module.recover()
            elif SERVICE=='reports': module.sync()
        except Exception as exc: logging.warning('Worker %s: %s; se reintentará',SERVICE,type(exc).__name__)

@asynccontextmanager
async def lifespan(app):
    thread=None
    if SERVICE in ('sales','purchasing','reports'):
        thread=threading.Thread(target=worker,daemon=True); thread.start()
    yield
    stop.set()

api_name='auth' if SERVICE=='identity' else SERVICE
app=FastAPI(title=f'USnack · {SERVICE}',version='1.0.0',lifespan=lifespan, docs_url=f'/docs/{SERVICE}',openapi_url=f'/openapi/{SERVICE}.json',servers=[{'url':f'/api/{api_name}'}])
app.include_router(module.router)

@app.exception_handler(PyMongoError)
async def report_store_error(request:Request,exc:PyMongoError):
    return JSONResponse({'detail':'Reportes temporalmente no disponibles. Las ventas se conservan en PostgreSQL.'},status_code=503)

@app.get('/health',include_in_schema=False)
def health():
    try:
        if SERVICE=='reports': module.mongo.admin.command('ping')
        else:
            with db() as c: c.execute('SELECT 1')
        return {'status':'ok','service':SERVICE}
    except Exception: return JSONResponse({'status':'unavailable','service':SERVICE},status_code=503)

@app.exception_handler(DatabaseError)
async def database_error(request:Request,exc:DatabaseError):
    code=exc.sqlstate or ''
    if code in ('23505','23503','23514','23502','22023','55000','22003'):
        message={'23505':'Ya existe un registro con esos datos','23503':'La referencia seleccionada no existe',
                 '23502':'Faltan datos obligatorios','22003':'El valor supera el límite permitido'}.get(code)
        if not message: message=exc.diag.message_primary or 'Operación incompatible con las reglas del negocio'
        return JSONResponse({'detail':message},status_code=409)
    logging.error('Database error %s in %s',code,SERVICE)
    return JSONResponse({'detail':'No se pudo completar la operación. Reintenta con la misma clave.'},status_code=503)
