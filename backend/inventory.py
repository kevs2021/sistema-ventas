from uuid import UUID,uuid4
import base64
import binascii
from decimal import Decimal
from typing import Literal
from fastapi import APIRouter,Depends,HTTPException
from pydantic import Field,model_validator,field_validator
from common import *

router=APIRouter()
class IngredientInput(Model):
    name: Name
    unit_code: Literal['g','ml','unit']
    category_code: Literal['PROTEIN','PRODUCE','BEVERAGE','PACKAGING','CLEANING','OTHER']='OTHER'
    minimum_stock: Decimal=Field(default=Decimal(0),ge=0,max_digits=18,decimal_places=6,allow_inf_nan=False)
    initial_stock: Decimal=Field(default=Decimal(0),ge=0,max_digits=18,decimal_places=6,allow_inf_nan=False)

class RecipeLine(Model):
    ingredient_id: UUID
    quantity: Quantity

class ProductInput(Model):
    name: Name
    price: PositiveMoney
    category_code: Literal['FOOD','DRINK','OTHER']='FOOD'
    active: bool=True
    available_for_sale: bool=True
    image_url: str|None=Field(default=None,max_length=1400000)
    @field_validator('image_url')
    @classmethod
    def valid_image(cls,value):
        if value is None: return value
        if value.startswith('https://') and len(value)<=500: return value
        prefix='data:image/webp;base64,'
        if not value.startswith(prefix): raise ValueError('La imagen debe ser HTTPS o una foto WebP cargada desde el equipo')
        try: content=base64.b64decode(value[len(prefix):],validate=True)
        except (binascii.Error,ValueError): raise ValueError('La imagen WebP no tiene un formato válido')
        if len(content)>1024*1024 or content[:4]!=b'RIFF' or content[8:12]!=b'WEBP':
            raise ValueError('La imagen debe ser WebP válida y no superar 1 MB después de comprimirla')
        return value
    recipe: list[RecipeLine]=Field(default_factory=list,max_length=40)
    @model_validator(mode='after')
    def unique_lines(self):
        if len({l.ingredient_id for l in self.recipe})!=len(self.recipe): raise ValueError('No repitas insumos en la receta')
        return self

class Adjustment(Model):
    ingredient_id: UUID
    quantity: Decimal=Field(max_digits=18,decimal_places=6,allow_inf_nan=False)
    note: str=Field(min_length=4,max_length=300)
    @model_validator(mode='after')
    def nonzero(self):
        if self.quantity==0: raise ValueError('El ajuste no puede ser cero')
        return self

class Item(Model):
    product_id: UUID
    quantity: int=Field(gt=0,le=1000,strict=True)

class Prepare(Model):
    sale_id: UUID
    reservation_id: UUID
    items:list[Item]=Field(min_length=1,max_length=100)

def display_factor(unit_code):
    return Decimal(1000) if unit_code in ('g','ml') else Decimal(1)

def product_list():
    products=rows('SELECT * FROM app.product ORDER BY name')
    recipes=rows('SELECT r.*,i.name,i.unit_code,s.available FROM app.recipe r JOIN app.ingredient i USING(ingredient_id) JOIN app.stock s USING(ingredient_id)')
    for p in products:
        p['recipe']=[r for r in recipes if r['product_id']==p['product_id']]
        p['availability_mode']='RECIPE' if p['recipe'] else 'MANUAL'
        p['available']=int(min((r['available']//r['quantity'] for r in p['recipe']),default=0)) if p['recipe'] else None
        p['sellable']=p['active'] and p['available_for_sale'] and (p['available'] is None or p['available']>0)
    return products

@router.get('/inventory/summary')
def inventory_summary(user=Depends(permitted('STOCK'))):
    totals=one('''SELECT count(*) AS item_count,count(*) FILTER(WHERE s.available<=i.minimum_stock) AS low_stock,
      count(*) FILTER(WHERE s.available<=0) AS out_of_stock FROM app.ingredient i JOIN app.stock s USING(ingredient_id)''')
    categories=rows('''SELECT i.category_code,count(*) AS count FROM app.ingredient i GROUP BY i.category_code ORDER BY i.category_code''')
    weeks=rows('''WITH periods AS (SELECT date_trunc('week',now())-make_interval(weeks=>n) AS week_start FROM generate_series(12,0,-1) n),
      ingredients AS (SELECT ingredient_id,name,unit_code FROM app.ingredient WHERE active),
      moves AS (SELECT m.ingredient_id,date_trunc('week',m.occurred_at) AS week_start,
        sum(m.quantity) FILTER(WHERE m.reason='RECEIPT') AS received,
        sum(abs(m.quantity)) FILTER(WHERE m.reason='CONSUMPTION') AS consumed,
        sum(abs(m.quantity)) FILTER(WHERE m.reason='ADJUSTMENT') AS adjusted
        FROM app.stock_movement m WHERE m.occurred_at>=date_trunc('week',now())-interval '12 weeks' GROUP BY 1,2)
      SELECT p.week_start,i.ingredient_id,i.name,i.unit_code,coalesce(m.received,0) AS received,
        coalesce(m.consumed,0) AS consumed,coalesce(m.adjusted,0) AS adjusted
      FROM periods p CROSS JOIN ingredients i LEFT JOIN moves m ON m.week_start=p.week_start AND m.ingredient_id=i.ingredient_id
      ORDER BY p.week_start,i.name''')
    return {**totals,'categories':categories,'weekly_movements':weeks}

@router.get('/inventory/products')
def products(user=Depends(current_user)): return product_list()

@router.post('/inventory/products',status_code=201)
def add_product(body:ProductInput,user=Depends(permitted('STOCK'))):
    with db() as c:
        p=c.execute('INSERT INTO app.product(name,current_price,category_code,active,available_for_sale,image_url) VALUES(%s,%s,%s,%s,%s,%s) RETURNING *',(body.name,body.price,body.category_code,body.active,body.available_for_sale,body.image_url)).fetchone()
        for line in body.recipe:
            c.execute('INSERT INTO app.recipe VALUES(%s,%s,%s)',(p['product_id'],line.ingredient_id,line.quantity))
    return p

@router.patch('/inventory/products/{product_id}')
def update_product(product_id:UUID,body:ProductInput,user=Depends(permitted('STOCK'))):
    with db() as c:
        if 'image_url' in body.model_fields_set:
            p=c.execute('UPDATE app.product SET name=%s,current_price=%s,category_code=%s,active=%s,available_for_sale=%s,image_url=%s WHERE product_id=%s RETURNING *',
                        (body.name,body.price,body.category_code,body.active,body.available_for_sale,body.image_url,product_id)).fetchone()
        else:
            p=c.execute('UPDATE app.product SET name=%s,current_price=%s,category_code=%s,active=%s,available_for_sale=%s WHERE product_id=%s RETURNING *',
                        (body.name,body.price,body.category_code,body.active,body.available_for_sale,product_id)).fetchone()
        if not p: raise HTTPException(404,'Producto no encontrado')
        c.execute('DELETE FROM app.recipe WHERE product_id=%s',(product_id,))
        for line in body.recipe: c.execute('INSERT INTO app.recipe VALUES(%s,%s,%s)',(product_id,line.ingredient_id,line.quantity))
    return p

@router.get('/inventory/ingredients')
def ingredients(user=Depends(current_user)):
    return rows('SELECT s.*,i.active,i.category_code,i.minimum_stock,(s.available<=i.minimum_stock) AS low_stock FROM app.stock s JOIN app.ingredient i USING(ingredient_id) ORDER BY i.category_code,i.name')

@router.post('/inventory/ingredients',status_code=201)
def add_ingredient(body:IngredientInput,user=Depends(permitted('STOCK'))):
    factor=display_factor(body.unit_code)
    with db() as c:
        item=c.execute('INSERT INTO app.ingredient(name,unit_code,category_code,minimum_stock) VALUES(%s,%s,%s,%s) RETURNING *',
                       (body.name,body.unit_code,body.category_code,body.minimum_stock*factor)).fetchone()
        if body.initial_stock>0:
            execute_fn(c,'move_stock',uuid4(),item['ingredient_id'],body.initial_stock*factor,'OPENING',uuid4(),UUID(user['sub']),'Conteo inicial')
        return c.execute('SELECT s.*,i.active,i.category_code,i.minimum_stock,(s.available<=i.minimum_stock) AS low_stock FROM app.stock s JOIN app.ingredient i USING(ingredient_id) WHERE s.ingredient_id=%s',(item['ingredient_id'],)).fetchone()


class StockCount(Model):
    ingredient_id:UUID
    counted_quantity:Decimal=Field(ge=0,max_digits=18,decimal_places=6,allow_inf_nan=False)
    note:str=Field(min_length=4,max_length=300)

@router.post('/inventory/counts')
def count_stock(body:StockCount,key=Depends(command_key),user=Depends(permitted('STOCK'))):
    with db() as c:
        item=c.execute('SELECT unit_code FROM app.ingredient WHERE ingredient_id=%s AND active FOR UPDATE',(body.ingredient_id,)).fetchone()
        if not item: raise HTTPException(404,'Insumo no encontrado o inactivo')
        counted=body.counted_quantity*display_factor(item['unit_code'])
        current=c.execute('SELECT on_hand FROM app.stock WHERE ingredient_id=%s',(body.ingredient_id,)).fetchone()['on_hand']
        difference=counted-current
        if difference==0: return {'ingredient_id':str(body.ingredient_id),'difference':'0','status':'UNCHANGED'}
        result=execute_fn(c,'move_stock',key,body.ingredient_id,difference,'ADJUSTMENT',key,UUID(user['sub']),body.note)
        return {'ingredient_id':str(body.ingredient_id),'difference':str(difference),'status':'COUNTED','movement':result}

@router.get('/inventory/movements')
def movements(user=Depends(permitted('STOCK'))):
    return rows('SELECT m.*,i.name,i.unit_code FROM app.stock_movement m JOIN app.ingredient i USING(ingredient_id) ORDER BY occurred_at DESC LIMIT 300')

@router.post('/inventory/adjustments')
def adjust(body:Adjustment,key=Depends(command_key),user=Depends(permitted('STOCK'))):
    with db() as c:
        item=c.execute('SELECT unit_code FROM app.ingredient WHERE ingredient_id=%s AND active FOR SHARE',(body.ingredient_id,)).fetchone()
        if not item: raise HTTPException(404,'Insumo no encontrado o inactivo')
        return execute_fn(c,'move_stock',key,body.ingredient_id,body.quantity*display_factor(item['unit_code']),'ADJUSTMENT',key,UUID(user['sub']),body.note)

@router.post('/internal/prepare',dependencies=[Depends(internal)])
def prepare(body:Prepare):
    payload=body.model_dump(mode='json')
    with db() as c:
        c.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,55))',(str(body.reservation_id),))
        previous=c.execute('SELECT * FROM app.checkout_quote WHERE reservation_id=%s',(body.reservation_id,)).fetchone()
        if previous:
            if previous['request']!=payload: raise HTTPException(409,'Reserva utilizada para otra operación')
            return previous['quote']
        if len({i.product_id for i in body.items})!=len(body.items): raise HTTPException(422,'Productos repetidos')
        needed={}; sale_lines=[]
        reserved_recipe_stock={}
        for item in sorted(body.items,key=lambda i:str(i.product_id)):
            product=c.execute('SELECT * FROM app.product WHERE product_id=%s AND active AND available_for_sale FOR SHARE',(item.product_id,)).fetchone()
            if not product: raise HTTPException(409,'Producto no disponible')
            recipe=c.execute('SELECT * FROM app.recipe WHERE product_id=%s',(item.product_id,)).fetchall()
            if recipe:
                stock_rows=c.execute('''SELECT i.name,s.available,r.quantity
                  FROM app.recipe r JOIN app.ingredient i USING(ingredient_id) JOIN app.stock s USING(ingredient_id)
                  WHERE r.product_id=%s AND s.available < r.quantity * %s''',(item.product_id,item.quantity)).fetchall()
                if stock_rows: raise HTTPException(409,'Insumos insuficientes para '+product['name'])
            for line in recipe:
                needed[line['ingredient_id']]=needed.get(line['ingredient_id'],Decimal(0))+line['quantity']*item.quantity
            sale_lines.append({'product_ref':str(item.product_id),'product_name':product['name'],
                               'quantity':item.quantity,'unit_price':str(product['current_price'])})
        if needed:
            execute_fn(c,'reserve',stable_id(body.reservation_id,'reserve'),body.reservation_id,body.sale_id,
                       [{'ingredient_id':str(k),'quantity':str(v)} for k,v in sorted(needed.items(),key=lambda v:str(v[0]))])
        quote={'lines':sale_lines,'total':str(sum(Decimal(l['unit_price'])*l['quantity'] for l in sale_lines)),
               'reservation_id':str(body.reservation_id) if needed else None}
        c.execute('INSERT INTO app.checkout_quote VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',(body.reservation_id,Jsonb(payload),Jsonb(quote)))
        return quote

class Finish(Model):
    reservation_id:UUID
    actor_id:UUID

@router.post('/internal/consume',dependencies=[Depends(internal)])
def consume(body:Finish):
    with db() as c: return execute_fn(c,'finish_reservation',stable_id(body.reservation_id,'consume'),body.reservation_id,True,body.actor_id)

@router.get('/internal/ingredients',dependencies=[Depends(internal)])
def internal_ingredients(): return rows('SELECT ingredient_id,name,unit_code FROM app.ingredient WHERE active')

class ReceiveLine(Model):
    ingredient_id:UUID
    quantity:Quantity
class Receive(Model):
    purchase_id:UUID
    actor_id:UUID
    lines:list[ReceiveLine]=Field(min_length=1,max_length=100)

@router.post('/internal/receive',dependencies=[Depends(internal)])
def receive(body:Receive):
    with db() as c:
        for line in sorted(body.lines,key=lambda l:str(l.ingredient_id)):
            execute_fn(c,'move_stock',stable_id(body.purchase_id,str(line.ingredient_id)),line.ingredient_id,line.quantity,
                       'RECEIPT',body.purchase_id,body.actor_id,'Recepción de compra')
    return {'purchase_id':str(body.purchase_id),'status':'RECEIVED'}
