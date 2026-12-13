import hashlib
from decimal import Decimal, InvalidOperation
import json
import os
import time
import urllib.request
import urllib.error
from pathlib import Path

base = 'https://pdgsystems.bg/'
def read(path):
    separator = '&' if '?' in path else '?'
    url = base + path + separator + 'release=' + os.environ['GITHUB_SHA']
    for attempt in range(3):
        try:
            return urllib.request.urlopen(url, timeout=40)
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 2:
                error.add_note('Production check: ' + path)
                raise
            delay = error.headers.get('Retry-After', '30')
            error.close()
            time.sleep(max(30, int(delay)) if delay.isdigit() else 60)

for path in dict.fromkeys(json.loads(Path('scripts/growth-files.json').read_text()) + ['solax-support.html','assets/solax-partner-certificate-2026.webp','index.html','assets/solax-power-logo.png','shopping-tools.html','admin-growth.html','help-center.html','panel-projects.html',
             'auth.html','admin-preview.html','profile-preview.html','shopping-tools.js','admin-growth.js','cad-document.js','cad-shopping.js','store.js']):
    # PHP endpoints and rewritten catalog templates are verified by HTTP behavior below.
    if path.endswith('.php') or path in {'product.html', 'catalog.html'}:
        continue
    with read(path) as response:
        assert response.status == 200
        assert hashlib.sha256(response.read()).digest() == hashlib.sha256(Path(path).read_bytes()).digest(), path
    print('Verified exact production file:', path)
for path in ['api/customer-tools.php','api/admin-growth.php','api/admin-backup.php','api/request-files.php?id=1']:
    try:
        read(path)
        raise AssertionError('Anonymous access unexpectedly accepted: ' + path)
    except urllib.error.HTTPError as error:
        assert error.code == 401, (path, error.code)
    print('Verified authenticated boundary:', path)
with read('api/products.php') as response:
    data = json.load(response)
    assert len(data['products']) >= 905
    assert data['prices_visible'] is True
    assert all(p['description'] for p in data['products'])
    priced = []
    for product in data['products']:
        if product['price'] is None:
            continue
        try:
            price = Decimal(str(product['price']))
        except InvalidOperation as error:
            raise AssertionError(('Invalid public price', product['id'])) from error
        assert price.is_finite() and price > 0, ('Invalid public price', product['id'])
        priced.append(product['id'])
    assert priced, 'Expected visible public prices'
    product_id = priced[0]
    print('Verified public descriptions and visible prices:', len(data['products']))
with read('catalog.html') as response:
    assert 'text/html' in response.headers['Content-Type']
    assert b'rel="canonical"' in response.read()
with read('product.html?id=' + str(product_id)) as response:
    assert 'text/html' in response.headers['Content-Type']
    assert '&slug=' in response.geturl()
    assert b'property="og:title"' in response.read()
with read('api/commerce.php') as response:
    data = json.load(response)
    assert 'cost_cents' not in str(data) and 'min_margin_bp' not in str(data)
    print('Verified private operational fields stay private')
