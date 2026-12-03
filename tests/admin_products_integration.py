from subprocess import run
from admin_overview_security import admin, client, customer, login, request

for account, destination in [(admin, 'admin-dashboard.html'), (customer, 'my-projects.php'),
                             (client(), 'auth.html?next=my-projects.php')]:
    with account.open('http://127.0.0.1:8199/my-projects.php') as page:
        assert page.geturl() == 'http://127.0.0.1:8199/' + destination
endpoint = 'api/admin-products-draft.php'
assert request(client(), endpoint)[0] == 401
assert request(customer, endpoint)[0] == 403
_, session = request(admin, 'api/account-draft.php?action=session')
csrf = session['csrf']

draft = {
    'id': 0, 'active': False, 'name': 'Тестов соларен панел', 'brand': 'PDG Test',
    'category': 'Соларни панели', 'code': 'PDG-TEST-001', 'price': '87.15',
    'image_url': 'https://example.test/panel.webp',
    'fields': [
        {'label': 'Описание', 'value': 'Продуктово описание.'},
        {'label': 'Мощност', 'value': '585 W'},
    ],
}
assert request(admin, endpoint, draft)[0] == 403
assert request(admin, endpoint, {**draft, 'image_url': 'javascript:alert(1)'}, csrf)[0] == 422
status, saved = request(admin, endpoint, draft, csrf)
assert status == 200, saved
product_id = saved['id']
detail = endpoint + '?id=' + str(product_id)
status, original = request(admin, detail)
assert status == 200 and int(original['product']['active']) == 0, original
assert original['fields'] == draft['fields'], original
assert request(client(), 'api/product-details.php?id=' + str(product_id))[0] == 404

published = {**draft, 'id': product_id, 'active': True, 'version': original['version']}
published['fields'] = [{**draft['fields'][0], 'value': 'Ново описание.'}, draft['fields'][1]]
assert request(admin, endpoint, published, csrf)[0] == 200
assert request(admin, endpoint, {**published, 'active': False}, csrf)[0] == 409
_, changed = request(admin, detail)
assert int(changed['product']['active']) == 1 and changed['fields'] == published['fields']
status, public = request(client(), 'api/product-details.php?id=' + str(product_id))
assert status == 200 and public['product']['description'] == 'Ново описание.', public
print('PASS: authenticated catalog writes, drafts, publishing, fields and concurrent edit protection')

price_overview = 'api/admin-price-history.php?view=overview'
assert request(client(), price_overview)[0] == 401
assert request(customer, price_overview)[0] == 403
status, overview = request(admin, price_overview)
assert status == 200 and overview['run'] is None and not overview['positions'], overview
assert overview['pilot']['products'] == 3, overview

run(['php', '-r', r"""
$db=new PDO('mysql:host=127.0.0.1;dbname=pdg_test;charset=utf8mb4','root','test-root-password',
    [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec(file_get_contents('api/migrations/price-monitor.sql'));
$product=$db->query("SELECT id FROM products WHERE code='PDG-TEST-001'")->fetchColumn();
$db->exec('INSERT INTO pdg_price_run(id) VALUES (1),(2)');
$db->exec("INSERT INTO pdg_price_job(id,run_id,product_id,own_price,currency,status,assigned_to,lease_expires_at,completed_at)
    VALUES (1,1,$product,87.15,'EUR','done',NULL,NULL,UTC_TIMESTAMP()),
           (2,2,$product,87.15,'EUR','running','Асистент 1',UTC_TIMESTAMP()+INTERVAL 1 MINUTE,NULL)");
$offer=$db->prepare("INSERT INTO pdg_price_offer(job_id,source_hash,merchant,source_url,price,currency,
    availability,match_status,evidence,found_by,observed_at)
    VALUES (1,UNHEX(SHA2(?,256)),?,'https://example.test/',?,'EUR','in_stock',?,'Fixture','Асистент 1',UTC_TIMESTAMP())");
foreach ([['A1','A','96.00','confirmed'],['A2','A','98.40','confirmed'],
          ['B1','B','104.58','confirmed'],['C1','C','10.00','review']] as $row) $offer->execute($row);
"""], check=True)
status, overview = request(admin, price_overview)
assert status == 200 and int(overview['run']['running']) == 1, overview
assert overview['workers'][0]['assigned_to'] == 'Асистент 1', overview
assert len(overview['positions']) == 1, overview
position = overview['positions'][0]
assert (int(position['position']), int(position['competitors']), int(position['tied'])) == (2, 2, 1), position
assert float(position['competitor_price']) == 80.0, position
print('PASS: price progress, private access, rank, tied prices and one offer per merchant')

price_start = 'api/admin-price-history.php?view=start'
assert request(client(), price_start, {'scope':'all'})[0] == 401
assert request(admin, price_start, {'scope':'all'})[0] == 403
assert request(admin, price_start, {'scope':'unknown'}, csrf)[0] == 422
assert request(admin, price_start, {'scope':'all'}, csrf)[0] == 409
run(['php', '-r', r"""
$db=new PDO('mysql:host=127.0.0.1;dbname=pdg_test;charset=utf8mb4','root','test-root-password',
    [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("UPDATE pdg_price_job SET status='failed',lease_expires_at=NULL WHERE id=2");
"""], check=True)
status, queued = request(admin, price_start, {'scope':'one','product_id':product_id}, csrf)
assert status == 202 and queued['total'] == 1, queued
assert request(admin, price_start, {'scope':'all'}, csrf)[0] == 409
print('PASS: authenticated manual run, CSRF and duplicate run protection')

filters = 'api/admin-catalog-filters.php'
assert request(client(), filters)[0] == 401
assert request(customer, filters)[0] == 403
category = 'Соларни панели'
settings = {'category': category, 'facet_keys': ['bifacial', 'panel_power', 'availability']}
assert request(admin, filters, settings)[0] == 403
assert request(admin, filters, settings, csrf)[0] == 200
status, public = request(client(), 'api/catalog-facets.php')
assert status == 200 and public['filter_settings'][category] == settings['facet_keys'], public
assert request(admin, filters, {**settings, 'facet_keys': []}, csrf)[0] == 200
assert request(client(), 'api/catalog-facets.php')[1]['filter_settings'][category] == []
assert request(admin, filters, {**settings, 'facet_keys': None}, csrf)[0] == 200
assert category not in request(client(), 'api/catalog-facets.php')[1]['filter_settings']
print('PASS: private filter settings, public ordering metadata and restoring defaults')

account = 'api/account-draft.php'
change = account + '?action=change_password'
session_path = account + '?action=session'
old_password = 'Admin-test-123456'
new_password = 'short-test-24'
credentials = {'password': old_password, 'new_password': new_password}
guest = client()
_, guest_session = request(guest, session_path)
_, customer_session = request(customer, session_path)
assert request(guest, change, credentials, guest_session['csrf'])[0] == 401
assert request(customer, change, credentials, customer_session['csrf'])[0] == 403
assert request(admin, change, credentials)[0] == 403
assert request(admin, change, {**credentials, 'new_password': ''}, csrf)[0] == 422
assert request(admin, change, {**credentials, 'password': 'wrong'}, csrf) == (
    422, {'error': 'invalid_current_password'}
)
assert request(admin, change, credentials, csrf) == (200, {'ok': True})
assert request(admin, 'api/admin-overview.php')[0] == 200

_, guest_session = request(guest, session_path)
assert request(guest, account + '?action=login', {
    'email': 'admin@example.test', 'password': old_password,
}, guest_session['csrf'])[0] == 401
updated_admin = login('admin@example.test', new_password)
_, updated_session = request(updated_admin, session_path)
assert request(updated_admin, change, {
    'password': new_password, 'new_password': old_password,
}, updated_session['csrf'])[0] == 200
print('PASS: administrator password change requires CSRF and current password, and updates login')

