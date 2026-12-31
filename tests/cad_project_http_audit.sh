#!/bin/bash
set -euo pipefail
export PDG_AUDIT_ISOLATED=1
root=$(mktemp -d)
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$root"
}
trap cleanup EXIT
mkdir "$root/site" "$root/sessions"
cp -R api database "$root/site/"
cp roof-cad.php electrical-cad.php "$root/site/"
cp tests/cad_project_http_audit_seed.php "$root/site/seed.php"
cp tests/cad_project_http_audit_test.mjs "$root/site/test.mjs"
cat > "$root/pdg-shop-db.php" <<'PHP'
<?php return ['host'=>'127.0.0.1;port=33306','database'=>'pdg_cad_stage9','username'=>'pdg_audit','password'=>'synthetic_ci_only'];
PHP
cat > "$root/site/router.php" <<'PHP'
<?php
if (!in_array(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH), ['/api/account-draft.php','/api/my-projects.php','/api/cad-projects.php','/roof-cad.php','/electrical-cad.php'],true)) {http_response_code(404); exit;}
$_SERVER['HTTPS']='on';
return false;
PHP
cd "$root/site"
php seed.php
php -d "session.save_path=$root/sessions" -d sendmail_path=/bin/true -S 127.0.0.1:18766 router.php > "$root/php.log" 2>&1 &
pid=$!
for i in {1..20}; do
  if curl -sSf 'http://127.0.0.1:18766/api/account-draft.php?action=session' >/dev/null; then break; fi
  sleep 1
done
if ! node test.mjs; then cat "$root/php.log"; exit 1; fi
