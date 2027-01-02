#!/usr/bin/env bash
set -euo pipefail
: "${DB_PORT:?fixture database port required}"
[[ "$DB_PORT" =~ ^[0-9]+$ ]]
tmp="$(mktemp -d)"
pid=''
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
mkdir -p "$tmp/site/api" "$tmp/sessions"
cp api/{admin-promotions-v2,admin-common,demo-account-bootstrap,promotion-draft,promotion-dates}.php "$tmp/site/api/"
cat > "$tmp/pdg-shop-db.php" <<PHP
<?php return ['host'=>'127.0.0.1;port=$DB_PORT','database'=>'promotions_test','username'=>'root','password'=>'fixture'];
PHP
php -r '$db=new PDO("mysql:host=127.0.0.1;port=".getenv("DB_PORT").";dbname=promotions_test","root","fixture");$db->exec("CREATE TABLE pdg_users(id INT PRIMARY KEY,email VARCHAR(128),role VARCHAR(32),is_active INT)");$db->exec("INSERT INTO pdg_users VALUES(1,\x27admin@example.invalid\x27,\x27admin\x27,1),(2,\x27customer@example.invalid\x27,\x27customer\x27,1)");'
for id in 1 2; do
  php -d "session.save_path=$tmp/sessions" -r 'session_name("PDGSESSION");session_id("fixture-user-".$argv[1]);session_start();$_SESSION=["user"=>["id"=>(int)$argv[1]],"login_at"=>time(),"last_activity"=>time(),"csrf"=>"fixture-csrf"];session_write_close();' "$id"
done
cat > "$tmp/router.php" <<'PHP'
<?php
$_SERVER['HTTPS']='on'; // fixture-only loopback transport
require __DIR__.'/site/api/admin-promotions-v2.php';
PHP
run_server(){
  PDG_PROMOTIONS_V2="$1" php -d "session.save_path=$tmp/sessions" -S 127.0.0.1:18764 "$tmp/router.php" >"$tmp/server.log" 2>&1 &
  pid=$!
  for _ in {1..50}; do
    if curl -s -o /dev/null http://127.0.0.1:18764/; then return; fi
    sleep .1
  done
  cat "$tmp/server.log"; exit 1
}
check(){
  local want="$1"; shift
  local code
  code=$(curl -sS -o "$tmp/reply" -w '%{http_code}' "$@" http://127.0.0.1:18764/)
  if [[ "$code" != "$want" ]]; then cat "$tmp/reply" "$tmp/server.log"; echo "expected $want got $code"; exit 1; fi
}
admin=(-H 'Cookie: PDGSESSION=fixture-user-1')
csrf=(-H 'X-CSRF-Token: fixture-csrf')
json=(-H 'Content-Type: application/json')
run_server 0
check 404 "${admin[@]}"
kill "$pid"; wait "$pid" || true; pid=''
run_server 1
check 401
check 403 -H 'Cookie: PDGSESSION=fixture-user-2'
check 200 "${admin[@]}"
python -c 'import json,sys; assert isinstance(json.load(open(sys.argv[1]))["campaigns"],list)' "$tmp/reply"
payload=$(python -c 'import json,datetime; d=datetime.date.today()+datetime.timedelta(days=2); print(json.dumps(dict(title="fixture API",mode="percent",value=1000,productIds=[1,2],**{"from":str(d),"until":str(d+datetime.timedelta(days=2))})))')
check 403 "${admin[@]}" "${json[@]}" -d "$payload"
check 415 "${admin[@]}" "${csrf[@]}" -H 'Content-Type: text/plain' -d "$payload"
check 400 "${admin[@]}" "${csrf[@]}" "${json[@]}" -d '{'
check 201 "${admin[@]}" "${csrf[@]}" "${json[@]}" -d "$payload"
python -c 'import json,sys; assert json.load(open(sys.argv[1]))["id"]>0' "$tmp/reply"
check 200 "${admin[@]}"
python -c 'import json,sys; assert any(x["title"]=="fixture API" and int(x["item_count"])==2 and x["status"]=="draft" for x in json.load(open(sys.argv[1]))["campaigns"])' "$tmp/reply"
echo ADMIN_PROMOTIONS_API_OK
