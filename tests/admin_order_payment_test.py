"""Integration checks with isolated CI MySQL; never contact the bank or production."""
import json
import subprocess

exec(open('tests/my_projects_security.py').read().split('a,ac=login')[0])
admin, csrf = login('admin@example.test', 'Admin-test-123456')
user, _ = login('customer@example.test', 'Customer-test-123456')

def get(path):
    code, body = req(admin, path)
    assert code == 200, (path, code, body)
    return body

endpoint = 'api/admin-orders.php'
assert req(client(), endpoint + '?payment=unicredit')[0] == 401
assert req(user, endpoint + '?payment=unicredit')[0] == 403
assert req(admin, endpoint + '?payment=unknown')[0] == 422

direct = get(endpoint + '?payment=direct')
assert direct['total'] == 1, direct
order = direct['orders'][0]
assert order['payment_method'] == 'direct' and order['bank_order_no'] is None, order
assert get(endpoint + '?id=' + str(order['id']))['order']['payment_method'] == 'direct'
assert get(endpoint + '?payment=unicredit')['total'] == 0

# Seed a historical order and a linked application as if a bank session failed.
# Only the database is touched: no real bank calls and no real order emails.
php = r'''
$s=require dirname(getcwd())."/pdg-shop-db.php";
$d=new PDO("mysql:host=".$s["host"].";dbname=".$s["database"],$s["username"],$s["password"]);
$d->exec("INSERT INTO pdg_orders(order_number,request_key,customer_name,email,phone,city,address,notes,subtotal_cents,vat_cents,total_cents)
SELECT 'PDG-LEGACY-FINANCE-CI',REPEAT('b',64),customer_name,email,phone,city,address,notes,subtotal_cents,vat_cents,total_cents FROM pdg_orders ORDER BY id LIMIT 1");
$id=(int)$d->lastInsertId();
$q=$d->prepare("INSERT INTO pdg_smartucf_applications(order_id,bank_order_no,status,message) VALUES (?,?,?,?)");
$q->execute([$id,"SCI-test-application","review","Неуспешен старт"]);
echo $id;'''
credit_id = int(subprocess.check_output(['php','-r',php], text=True))
try:
    credit = get(endpoint + '?payment=unicredit')
    assert credit['total'] == 1 and len(credit['orders']) == 1, credit
    row = credit['orders'][0]
    assert int(row['id']) == credit_id and row['payment_method'] == 'unicredit', row
    assert row['bank_order_no'] == 'SCI-test-application' and row['financing_status'] == 'review', row
    assert get(endpoint + '?payment=direct')['total'] == 1
    assert get(endpoint + '?page=99&payment=unicredit')['page'] == 1
    detail = get(endpoint + '?id=' + str(credit_id))
    assert detail['order']['payment_method'] == 'unicredit' and detail['financing']['status'] == 'review', detail
    stats = {r['method']:r for r in credit['payment_stats']}
    assert int(stats['direct']['total']) == 1 and int(stats['direct']['cents']) == 2400
    assert int(stats['unicredit']['total']) == 1 and int(stats['unicredit']['cents']) == 2400 and int(stats['unicredit']['test_total']) == 1
    code, result = req(admin, endpoint, {'id':credit_id,'status':'shipped'}, csrf)
    assert code == 409 and result['error'] == 'financing_contract_required', result
finally:
    cleanup = r'$s=require dirname(getcwd())."/pdg-shop-db.php";$d=new PDO("mysql:host=".$s["host"].";dbname=".$s["database"],$s["username"],$s["password"]);$d->prepare("DELETE FROM pdg_smartucf_applications WHERE order_id=?")->execute([$argv[1]]);$d->prepare("DELETE FROM pdg_orders WHERE id=?")->execute([$argv[1]]);'
    subprocess.run(['php','-r',cleanup,str(credit_id)],check=True)

# Validate credit email template without sending it.
mail_php = r'require "api/shop-common.php";echo json_encode(shop_order_notification("PDG-CI",123,2400,"SCI-test-application",12),JSON_UNESCAPED_UNICODE);'
subject, body = json.loads(subprocess.check_output(['php','-r',mail_php],text=True))
assert 'На изплащане с UniCredit' in body and 'тестова среда' in body and 'SCI-test-application' in body
assert '12 месеца' in body and 'Финансирането не е потвърдено' in body and 'order_id=123' in body
print('PASS: payment classification, legacy financing, filters, stats, permissions, shipping guard and finance email template')
