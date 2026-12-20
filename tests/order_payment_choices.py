"""Isolated MySQL checkout tests. No real bank sessions or production orders."""
import subprocess
from pathlib import Path
exec(open('tests/my_projects_security.py').read().split('a,ac=login')[0])
admin,_=login('admin@example.test','Admin-test-123456')
user,_=login('customer@example.test','Customer-test-123456')
guest=client()
product=int(subprocess.check_output(['php','-r',r'$s=require dirname(getcwd())."/pdg-shop-db.php";$d=new PDO("mysql:host=".$s["host"].";dbname=".$s["database"],$s["username"],$s["password"]);echo $d->query("SELECT id FROM products WHERE code=\"CART-CI-TEST\"")->fetchColumn();']))
mail=Path('/tmp/pdg-captured-mail.txt')
def verify(receipt,method,label):
    assert 'financing' not in receipt,receipt
    text=mail.read_text(encoding='utf-8')
    assert 'Начин на плащане: '+label in text and 'Плащането не е потвърдено' in text,text
    mail.unlink()
    code,body=req(admin,'api/admin-orders.php?payment='+method)
    assert code==200,body
    row=next(o for o in body['orders'] if o['order_number']==receipt['order_number'])
    assert row['payment_method']==method and row['bank_order_no'] is None,row
    code,detail=req(admin,'api/admin-orders.php?id='+str(row['id']))
    assert code==200 and detail['order']['payment_method']==method,detail
    assert any(r['method']==method and int(r['total'])>0 for r in body['payment_stats'])
invalid=[{'payment_method':'unknown'},{'payment_method':''},{'payment_method':'unicredit'},
         {'payment_method':'bank_transfer','financingMonths':12},{'payment_method':'unicredit','financingMonths':12}]
for method,label in [('cash_on_delivery','Плащане при доставка'),('bank_transfer','Банков превод')]:
    code,cart=req(user,'api/cart.php')
    assert code==200
    code,cart=req(user,'api/cart.php',{'action':'add','id':product,'quantity':2},cart['csrf'])
    assert code==200 and not cart['financingApplications'],cart
    payload=dict(name='Payment CI',email='customer@example.test',phone='+359888123456',city='Sofia',address='Test',acknowledge=True,checkout_key=cart['checkout_key'],revision=cart['revision'])
    for bad in invalid:
        assert req(user,'api/checkout.php',dict(payload,**bad),cart['csrf'])[0]==422,bad
    payload['payment_method']=method
    code,receipt=req(user,'api/checkout.php',payload,cart['csrf'])
    assert code==200 and receipt['total_cents']==2400,receipt
    verify(receipt,method,label)
    assert req(user,'api/checkout.php',payload,cart['csrf'])==(200,receipt)
    assert not mail.exists()
    code,session=req(guest,'api/quick-order.php')
    assert code==200 and not session['financingApplications'],session
    payload=dict(request_key=session['request_key'],product_id=product,quantity=1,unit_cents=1000,name='Guest payment CI',phone='+359888123456',acknowledge=True)
    for bad in invalid:
        assert req(guest,'api/quick-order.php',dict(payload,**bad),session['csrf'])[0]==422,bad
    payload['payment_method']=method
    code,receipt=req(guest,'api/quick-order.php',payload,session['csrf'])
    assert code==201 and receipt['total_cents']==1200,receipt
    verify(receipt,method,label)
    assert req(guest,'api/quick-order.php',payload,session['csrf'])==(200,receipt)
    assert not mail.exists()
print('PASS: all direct payment choices, cart and guest, persisted admin filters, emails, retries, invalid methods and no unintended financing')

g=client()
code,cart=req(g,'api/cart.php?guest=1')
assert code==200
code,cart=req(g,'api/cart.php?guest=1',{'action':'add','id':product,'quantity':2},cart['csrf'])
assert code==200 and cart['total_cents']==2400
payload=dict(name='Guest cart CI',email='guest@example.test',phone='+359888123456',city='Sofia',address='Test',acknowledge=True,checkout_key=cart['checkout_key'],revision=cart['revision'],payment_method='bank_transfer')
assert req(g,'api/checkout.php',payload,cart['csrf'])[0]==401
assert req(g,'api/checkout.php?guest=1',payload)[0]==403
code,receipt=req(g,'api/checkout.php?guest=1',payload,cart['csrf'])
assert code==200 and receipt['total_cents']==2400
verify(receipt,'bank_transfer','Банков превод')
assert req(g,'api/checkout.php?guest=1',payload,cart['csrf'])==(200,receipt)
assert not mail.exists()
print('PASS: guest cart checkout uses public totals, CSRF, isolated access and idempotent order')
