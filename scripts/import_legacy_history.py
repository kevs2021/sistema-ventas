from __future__ import annotations
import os
import re
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

NS = uuid.UUID("82e7e3ac-38f6-4ccd-8c55-08915362aac0")
SOURCE_KEY = "bdUSnack-v1"
ZONE = ZoneInfo("America/La_Paz")

def stable(kind: str, old_id: int) -> uuid.UUID:
    return uuid.uuid5(NS, f"{SOURCE_KEY}:{kind}:{old_id}")

def local_time(value: datetime) -> datetime:
    return value.replace(tzinfo=ZONE) if value.tzinfo is None else value.astimezone(ZONE)

def key_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())

def connect(db: str, host: str = "postgres"):
    return psycopg.connect(host=host, port=os.getenv("PGPORT", "5432"), user="postgres",
        password=os.environ["POSTGRES_PASSWORD"], dbname=db, row_factory=dict_row)

def prepare_source():
    host=os.getenv("LEGACY_PGHOST", "usnack-legacy")
    with psycopg.connect(host=host, port="5432", user="postgres", password=os.environ["LEGACY_POSTGRES_PASSWORD"], dbname="postgres", row_factory=dict_row) as conn:
        sales=conn.execute("""SELECT v.id_venta,v.fecha,v.total,mp.nombre AS payment_method
          FROM public.ventas v JOIN public.metodos_pago mp USING(id_metodo_pago) ORDER BY v.id_venta""").fetchall()
        lines=conn.execute("""SELECT d.id_venta,d.id_detalle,d.id_plato,d.cantidad,d.precio_unitario,
          p.nombre AS product_name FROM public.detalle_venta d JOIN public.platos p USING(id_plato)
          ORDER BY d.id_venta,d.id_detalle""").fetchall()
        expenses=conn.execute("""SELECT e.id_egreso,e.fecha,e.descripcion,e.monto,c.nombre AS category_name,c.id_categoria
          FROM public.egresos e JOIN public.categorias_egreso c USING(id_categoria) ORDER BY e.id_egreso""").fetchall()
        purchases=conn.execute("SELECT count(*) AS count FROM public.compras_insumos").fetchone()["count"]
    if not sales:
        raise RuntimeError("El respaldo no contiene ventas; no se realizaron cambios.")
    by_sale={}
    for line in lines:
        by_sale.setdefault(line["id_venta"], []).append(line)
    if set(by_sale) != {sale["id_venta"] for sale in sales}:
        raise RuntimeError("Hay ventas sin detalle; importa cancelado para proteger la integridad.")
    for sale in sales:
        total=sum((line["cantidad"]*line["precio_unitario"] for line in by_sale[sale["id_venta"]]), start=0)
        if round(total,2) != round(sale["total"],2):
            raise RuntimeError(f"El total de la venta {sale['id_venta']} no coincide con sus detalles.")
    return sales,by_sale,expenses,purchases

def admin_actor():
    with connect("usnack_identity") as conn:
        row=conn.execute("SELECT user_id FROM app.app_user WHERE username=%s",(os.getenv("ADMIN_USERNAME","admin"),)).fetchone()
        if not row:
            raise RuntimeError("No se encontró el usuario administrador local para atribuir la importación.")
        return row["user_id"]

def apply_marker(conn, source_hash: str) -> bool:
    conn.execute("CREATE TABLE IF NOT EXISTS app.legacy_import (source_key text PRIMARY KEY, imported_at timestamptz NOT NULL DEFAULT now(), row_counts jsonb NOT NULL)")
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 914))",(SOURCE_KEY,))
    return conn.execute("SELECT 1 FROM app.legacy_import WHERE source_key=%s",(source_hash,)).fetchone() is None

def import_sales(sales,by_sale,products,actor,source_hash):
    methods={"efectivo":"CASH","qr":"QR","tarjeta":"CARD"}
    with connect("usnack_sales") as conn:
        with conn.transaction():
            if not apply_marker(conn,source_hash): return 0
            for sale in sales:
                old=sale["id_venta"]; sid=stable("sale",old); reservation=stable("reservation",old); receipt=stable("receipt",old); op=stable("operation",old)
                created=local_time(sale["fecha"]); method=methods.get(sale["payment_method"].strip().casefold())
                if not method: raise RuntimeError(f"Método de pago no reconocido: {sale['payment_method']}")
                rows=by_sale[old]
                conn.execute("INSERT INTO app.sale(sale_id,actor_ref,reservation_ref,status,created_at) VALUES(%s,%s,%s,'CONFIRMED',%s)",(sid,actor,reservation,created))
                payload_lines=[]
                for number,line in enumerate(rows,1):
                    product_id=products.get(key_name(line["product_name"]))
                    if not product_id: raise RuntimeError(f"Producto del respaldo no existe en Carta: {line['product_name']}")
                    conn.execute("INSERT INTO app.sale_line(sale_id,line_no,product_ref,product_name_at_sale,quantity,unit_price) VALUES(%s,%s,%s,%s,%s,%s)",(sid,number,product_id,line["product_name"],line["cantidad"],line["precio_unitario"]))
                    payload_lines.append({"product_ref":str(product_id),"product_name":line["product_name"],"quantity":line["cantidad"],"unit_price":str(line["precio_unitario"])})
                total=round(float(sale["total"]),2)
                conn.execute("INSERT INTO app.payment(payment_id,sale_id,method_code,amount,external_ref,received_at) VALUES(%s,%s,%s,%s,%s,%s)",(stable("payment",old),sid,method,total,f"legacy-bdUSnack-{old}",created))
                conn.execute("INSERT INTO app.operation(operation_id,actor_ref,payload,status,result,attempts) VALUES(%s,%s,%s,'COMPLETED',%s,1)",(op,actor,Jsonb({"source":SOURCE_KEY,"source_sale_id":old,"items":payload_lines,"payment_method":method}),Jsonb({"sale_id":str(sid),"receipt_id":str(receipt),"status":"COMPLETED","total":f"{total:.2f}"})))
            conn.execute("INSERT INTO app.legacy_import(source_key,row_counts) VALUES(%s,%s)",(source_hash,Jsonb({"sales":len(sales),"sale_lines":sum(map(len,by_sale.values()))})))
    return len(sales)

def import_receipts(sales,by_sale,source_hash):
    with connect("usnack_billing") as conn:
        with conn.transaction():
            if not apply_marker(conn,source_hash): return 0
            for sale in sales:
                old=sale["id_venta"]; receipt=stable("receipt",old); sid=stable("sale",old)
                issued=local_time(sale["fecha"])
                conn.execute("INSERT INTO app.receipt(receipt_id,sale_ref,issued_at) VALUES(%s,%s,%s)",(receipt,sid,issued))
                for number,line in enumerate(by_sale[old],1):
                    conn.execute("INSERT INTO app.receipt_line(receipt_id,line_no,description_at_issue,quantity,unit_price) VALUES(%s,%s,%s,%s,%s)",(receipt,number,line["product_name"],line["cantidad"],line["precio_unitario"]))
            conn.execute("INSERT INTO app.legacy_import(source_key,row_counts) VALUES(%s,%s)",(source_hash,Jsonb({"receipts":len(sales)})))
    return len(sales)

def import_expenses(expenses,actor,source_hash):
    with connect("usnack_expenses") as conn:
        with conn.transaction():
            if not apply_marker(conn,source_hash): return 0
            for expense in expenses:
                category=conn.execute("SELECT category_id FROM app.expense_category WHERE lower(name)=lower(%s)",(expense["category_name"],)).fetchone()
                if category:
                    category_id=category["category_id"]
                else:
                    code=f"LEGACY_{expense['id_categoria']}"
                    category=conn.execute("INSERT INTO app.expense_category(code,name) VALUES(%s,%s) ON CONFLICT(code) DO UPDATE SET name=excluded.name RETURNING category_id",(code,expense["category_name"])).fetchone()
                    category_id=category["category_id"]
                conn.execute("INSERT INTO app.expense(expense_id,category_id,description,amount,actor_ref,occurred_at) VALUES(%s,%s,%s,%s,%s,%s)",(stable("expense",expense["id_egreso"]),category_id,expense["descripcion"],expense["monto"],actor,local_time(expense["fecha"])))
            conn.execute("INSERT INTO app.legacy_import(source_key,row_counts) VALUES(%s,%s)",(source_hash,Jsonb({"expenses":len(expenses)})))
    return len(expenses)

def main():
    sales,by_sale,expenses,purchases=prepare_source()
    with connect("usnack_inventory") as conn:
        rows=conn.execute("SELECT product_id,name FROM app.product WHERE active").fetchall()
    products={key_name(row["name"]):row["product_id"] for row in rows}
    actor=admin_actor()
    source_hash=f"{SOURCE_KEY}:sales-{len(sales)}:expenses-{len(expenses)}"
    inserted_sales=import_sales(sales,by_sale,products,actor,source_hash)
    inserted_receipts=import_receipts(sales,by_sale,source_hash)
    inserted_expenses=import_expenses(expenses,actor,source_hash)
    print({"source":SOURCE_KEY,"imported_sales":inserted_sales,"imported_receipts":inserted_receipts,"imported_expenses":inserted_expenses,"source_purchases":purchases,"first_sale":min(s["fecha"] for s in sales).isoformat(),"last_sale":max(s["fecha"] for s in sales).isoformat(),"note":"No retroactive inventory movements were created."})

if __name__=="__main__": main()
