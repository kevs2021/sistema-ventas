import os
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from contextlib import contextmanager
import httpx
import jwt
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from fastapi import Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field
from typing import Annotated

SERVICE=os.environ['SERVICE']
DATABASE_URL=os.environ.get('DATABASE_URL','')
JWT_SECRET=os.environ['JWT_SECRET']
INTERNAL_TOKEN=os.environ['INTERNAL_TOKEN']
bearer=HTTPBearer(auto_error=False)
Money=Annotated[Decimal, Field(ge=0,max_digits=18,decimal_places=2,allow_inf_nan=False)]
PositiveMoney=Annotated[Decimal, Field(gt=0,max_digits=18,decimal_places=2,allow_inf_nan=False)]
Quantity=Annotated[Decimal, Field(gt=0,max_digits=18,decimal_places=6,allow_inf_nan=False)]
Cost=Annotated[Decimal, Field(ge=0,max_digits=18,decimal_places=6,allow_inf_nan=False)]
Name=Annotated[str,Field(min_length=1,max_length=150)]

class Model(BaseModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=True)

@contextmanager
def db():
    with psycopg.connect(DATABASE_URL,row_factory=dict_row,connect_timeout=5) as connection:
        connection.execute("SET LOCAL statement_timeout='10s'")
        yield connection

def rows(query,params=()):
    with db() as c: return c.execute(query,params).fetchall()

def one(query,params=()):
    with db() as c: return c.execute(query,params).fetchone()

def execute_fn(c,name,*args):
    # Function names are internal constants, never request input.
    adapted=[Jsonb(a) if isinstance(a,(dict,list)) else a for a in args]
    placeholders=','.join(['%s']*len(args))
    return c.execute(f'SELECT app.{name}({placeholders}) AS result',adapted).fetchone()['result']

def issue_token(user):
    now=datetime.now(timezone.utc)
    return jwt.encode({'sub':str(user['user_id']),'name':user['display_name'],'role':user['role'],
                       'iat':now,'exp':now+timedelta(hours=8),'iss':'usnack','aud':'usnack-api'},JWT_SECRET,algorithm='HS256')

def current_user(credentials: HTTPAuthorizationCredentials|None=Depends(bearer)):
    if not credentials: raise HTTPException(401,'Inicia sesión para continuar',headers={'WWW-Authenticate':'Bearer'})
    try:
        claims=jwt.decode(credentials.credentials,JWT_SECRET,algorithms=['HS256'],issuer='usnack',audience='usnack-api',
                          options={'require':['exp','iat','sub','role']})
        uuid.UUID(claims['sub'])
        if claims['role'] not in ['ADMIN','CASHIER','STOCK']: raise ValueError()
        return claims
    except (jwt.PyJWTError,ValueError,KeyError): raise HTTPException(401,'Sesión vencida o inválida')

def permitted(*roles):
    def dependency(user=Depends(current_user)):
        if user['role']!='ADMIN' and user['role'] not in roles: raise HTTPException(403,'No tienes permiso para esta operación')
        return user
    return dependency

def internal(x_service_token: str=Header(default='')):
    if not secrets.compare_digest(x_service_token,INTERNAL_TOKEN): raise HTTPException(403,'Credencial de servicio inválida')

def command_key(idempotency_key: uuid.UUID=Header(alias='Idempotency-Key')):
    return idempotency_key

def stable_id(key,part): return uuid.uuid5(uuid.NAMESPACE_URL,f'usnack:{key}:{part}')

def remote(service,method,path,payload=None):
    url=os.environ.get(f'{service.upper()}_URL',f'http://{service}:8000')
    with httpx.Client(timeout=httpx.Timeout(10,connect=3),trust_env=False) as client:
        response=client.request(method,url+path,json=payload,headers={'X-Service-Token':INTERNAL_TOKEN})
    if response.status_code>=400:
        try: message=response.json().get('detail','Servicio no disponible')
        except ValueError: message='Servicio no disponible'
        raise HTTPException(response.status_code,str(message))
    return response.json()

def jsonable(value):
    if isinstance(value,(uuid.UUID,Decimal)): return str(value)
    if isinstance(value,datetime): return value.isoformat()
    if isinstance(value,dict): return {k:jsonable(v) for k,v in value.items()}
    if isinstance(value,(list,tuple)): return [jsonable(v) for v in value]
    return value
