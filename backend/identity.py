import time
from collections import defaultdict,deque
from threading import Lock
from typing import Literal
from uuid import UUID
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError,InvalidHashError,VerificationError
from fastapi import APIRouter,Depends,HTTPException,Request
from common import *

router=APIRouter(); hasher=PasswordHasher(); attempts=defaultdict(deque); throttle_lock=Lock()
dummy_hash=hasher.hash(secrets.token_urlsafe(32))

class Login(Model):
    username:str=Field(min_length=1,max_length=50)
    password:str=Field(min_length=1,max_length=128)
class NewUser(Model):
    username:str=Field(min_length=3,max_length=50,pattern=r'^[A-Za-z0-9_.-]+$')
    display_name:Name
    password:str=Field(min_length=12,max_length=128)
    role:Literal['ADMIN','CASHIER','STOCK']

@router.post('/auth/login')
def login(body:Login,request:Request):
    key=body.username.casefold(); now=time.monotonic()
    with throttle_lock:
        q=attempts[key]
        while q and now-q[0]>60: q.popleft()
        if len(q)>=10: raise HTTPException(429,'Demasiados intentos. Espera un minuto.')
        q.append(now)
    user=one('SELECT u.*,r.role_code AS role FROM app.app_user u JOIN app.user_role r USING(user_id) WHERE lower(username)=lower(%s) AND active',(body.username,))
    try: valid=hasher.verify(user['password_hash'] if user else dummy_hash,body.password)
    except (VerifyMismatchError,InvalidHashError,VerificationError): valid=False
    if not user or not valid: raise HTTPException(401,'Usuario o contraseña incorrectos')
    safe={k:user[k] for k in ['user_id','username','display_name','role']}
    with throttle_lock: attempts.pop(key,None)
    return {'access_token':issue_token(user),'token_type':'bearer','user':safe}

@router.get('/auth/me')
def me(user=Depends(current_user)):
    current=one('SELECT u.user_id,u.username,u.display_name,r.role_code AS role FROM app.app_user u JOIN app.user_role r USING(user_id) WHERE user_id=%s AND active',(user['sub'],))
    if not current: raise HTTPException(401,'Usuario desactivado')
    return current

@router.get('/auth/users')
def users(user=Depends(permitted())):
    return rows('SELECT u.user_id,u.username,u.display_name,u.active,r.role_code AS role FROM app.app_user u JOIN app.user_role r USING(user_id) ORDER BY username')

@router.post('/auth/users',status_code=201)
def create_user(body:NewUser,user=Depends(permitted())):
    with db() as c:
        new=c.execute('INSERT INTO app.app_user(username,display_name,password_hash) VALUES(%s,%s,%s) RETURNING user_id,username,display_name,active',
                      (body.username,body.display_name,hasher.hash(body.password))).fetchone()
        c.execute('INSERT INTO app.user_role VALUES(%s,%s)',(new['user_id'],body.role))
    return {**new,'role':body.role}
