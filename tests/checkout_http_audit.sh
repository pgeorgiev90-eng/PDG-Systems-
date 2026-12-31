#!/bin/bash
set -euo pipefail
export PDG_AUDIT_ISOLATED=1
export SMARTUCF_SYSTEMS_ENABLED=false SMARTUCF_SYSTEMS_MODE=disabled SMARTUCF_SYSTEMS_PREVIEW=false SMARTUCF_SYSTEMS_APPLICATIONS=false
root=$(mktemp -d)
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$root"
}
trap cleanup EXIT
mkdir "$root/site" "$root/sessions"
cp -R api database "$root/site/"
cp tests/checkout_http_audit_fixture.php "$root/site/fixture.php"
cp tests/checkout_http_audit_test.mjs "$root/site/test.mjs"
cat > "$root/pdg-shop-db.php" <<'PHP'
<?php return ['host'=>'127.0.0.1;port=33306','database'=>'pdg_audit_stage9','username'=>'pdg_audit','password'=>'synthetic_ci_only'];
PHP
cat > "$root/site/router.php" <<'PHP'
<?php
if (!in_array(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), ['/api/cart.php','/api/checkout.php'], true)) {http_response_code(404); exit;}
$_SERVER['HTTPS']='on'; // synthetic loopback transport adapter, not production TLS test
return false;
PHP
cd "$root/site"
php fixture.php seed
php -d "session.save_path=$root/sessions" -d sendmail_path=/bin/true -S 127.0.0.1:18765 router.php > "$root/php.log" 2>&1 &
pid=$!
for i in {1..20}; do
  if curl -sSf 'http://127.0.0.1:18765/api/cart.php?guest=1' >/dev/null; then break; fi
  sleep 1
done
if ! node test.mjs; then cat "$root/php.log"; exit 1; fi
