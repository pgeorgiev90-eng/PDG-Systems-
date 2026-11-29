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
