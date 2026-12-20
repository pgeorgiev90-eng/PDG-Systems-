<?php
declare(strict_types=1);
require_once __DIR__.'/customer-pricing.php';
require_once __DIR__.'/commerce-common.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function shop_answer(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function shop_db(): PDO {
    $file = dirname(__DIR__, 2) . '/pdg-shop-db.php';
    if (!is_file($file)) throw new RuntimeException('configuration');
    $s = require $file;
    if (!is_array($s)) throw new RuntimeException('configuration');
    return new PDO('mysql:host='.($s['host']??'localhost').';dbname='.($s['database']??'').';charset=utf8mb4', $s['username']??'', $s['password']??'', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES=>false]);
}
function shop_session(): void {
    if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off') shop_answer(400, ['error'=>'https_required']);
    ini_set('session.use_strict_mode','1');
    ini_set('session.use_only_cookies','1');
    session_name('PDGCART');
    session_set_cookie_params(['lifetime'=>0, 'path'=>'/', 'secure'=>true, 'httponly'=>true, 'samesite'=>'Lax']);
    session_start();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf']=bin2hex(random_bytes(32));
    if (!isset($_SESSION['cart'])) $_SESSION['cart']=[];
    if (empty($_SESSION['checkout_key'])) $_SESSION['checkout_key']=bin2hex(random_bytes(32));
}
function shop_input(): array {
    if ($_SERVER['REQUEST_METHOD']!=='POST') shop_answer(405,['error'=>'method_not_allowed']);
    if (!hash_equals($_SESSION['csrf']??'', (string)($_SERVER['HTTP_X_CSRF_TOKEN']??''))) shop_answer(403,['error'=>'invalid_request']);
    if ((int)($_SERVER['CONTENT_LENGTH']??0)>16384) shop_answer(413,['error'=>'request_too_large']);
    $raw=file_get_contents('php://input', false, null, 0, 16385);
    if (strlen($raw)>16384) shop_answer(413,['error'=>'request_too_large']);
    $input=json_decode($raw,true);
    if (!is_array($input)) shop_answer(422,['error'=>'invalid_input']);
    return $input;
}
function shop_cents($price): ?int {
    if (!is_string($price) || !preg_match('/^(\d{1,10})(?:\.(\d{1,2}))?$/D',$price,$m)) return null;
    $cents=(int)$m[1]*100+(int)str_pad($m[2]??'',2,'0');
    return $cents>0 ? $cents : null;
}
function shop_customer_cart(): void {
    $id=(int)$_SESSION['user']['id'];
    if (($_SESSION['cart_account_id']??null)!==$id) {
        unset($_SESSION['cart'],$_SESSION['checkout_key'],$_SESSION['last_order'],
            $_SESSION['electric_request_key'],$_SESSION['electric_submitted'],$_SESSION['electric_last_request']);
        $_SESSION['cart_account_id']=$id;
    }
    $_SESSION['cart']??=[];
    $_SESSION['csrf']??=bin2hex(random_bytes(32));
    $_SESSION['checkout_key']??=bin2hex(random_bytes(32));
}
// Explicit guest mode uses its own HttpOnly PDGCART session and public prices;
// the default account endpoints remain authenticated and isolated.
function shop_cart_account(PDO $db): array {
    if (($_GET['guest']??'')==='1') {
        shop_session();
        return ['id'=>null,'discount_bp'=>0];
    }
    $account=pdg_pricing_account($db,true);
    if($account===null)shop_answer(401,['error'=>'authentication_required']);
    shop_customer_cart();
    return $account;
}
function shop_quote(PDO $db, array $account, ?array $selection = null): array {
    pdg_commerce_schema($db);
    $items=[]; $subtotal=0; $unavailable=false;
    $lines=$selection ?? $_SESSION['cart'];
    $ids=array_keys($lines);
    if ($ids) {
        $q=$db->prepare('SELECT id,code,name,price,active FROM products WHERE id IN ('.implode(',',array_fill(0,count($ids),'?')).')');
        $q->execute($ids); $rows=[];
        foreach ($q->fetchAll() as $row) $rows[(int)$row['id']]=$row;
        foreach ($lines as $id=>$quantity) {
            $p=$rows[$id]??null;
            $unit=$p && (int)$p['active']===1 ? shop_cents($p['price']) : null;
            $unit=$unit===null?null:pdg_discounted_cents($unit,$account['discount_bp']);
            $op=pdg_operations($db,(int)$id);
            $saleAllowed=pdg_sale_allowed($unit,$quantity,$op);
            $line=$unit===null ? 0 : $unit*$quantity;
            if (!$saleAllowed) $unavailable=true;
            $items[]=['id'=>(int)$id,'code'=>$p['code']??'', 'name'=>$p['name']??'Продуктът вече не е достъпен', 'quantity'=>$quantity,'unit_cents'=>$unit,'line_cents'=>$line,'available'=>$saleAllowed,'availability'=>pdg_public_operations($op)];
            $subtotal+=$line;
        }
    }
    $vat=intdiv($subtotal*20+50,100);
    $quote=['items'=>$items,'subtotal_cents'=>$subtotal,'vat_cents'=>$vat,'total_cents'=>$subtotal+$vat,'currency'=>'EUR','can_checkout'=>count($items)>0&&!$unavailable];
    $quote['revision']=hash('sha256',json_encode($quote));
    $quote['csrf']=$_SESSION['csrf'];
    $quote['checkout_key']=$_SESSION['checkout_key'];
    return $quote;
}

// Keep old clients compatible, but require an explicit credit selection to
// include a term and never consume a financing term for a non-credit order.
function shop_payment_method(array $input): string {
    $method=array_key_exists('payment_method',$input) ? $input['payment_method'] : (array_key_exists('financingMonths',$input)?'unicredit':'direct');
    if(!in_array($method,['direct','cash_on_delivery','bank_transfer','unicredit'],true) ||
       (($method==='unicredit') !== array_key_exists('financingMonths',$input))) {
        shop_answer(422,['error'=>'invalid_payment_method']);
    }
    return $method;
}
function shop_save_payment(PDO $db,int $id,string $method): void {
    $q=$db->prepare('INSERT INTO pdg_order_payments(order_id,payment_method) VALUES (?,?)');
    $q->execute([$id,$method]);
}
function shop_payment_label(string $method): string {
    return match($method) {
        'cash_on_delivery'=>'Плащане при доставка',
        'bank_transfer'=>'Банков превод',
        'unicredit'=>'На изплащане с UniCredit',
        default=>'Директно плащане (уточнява се с търговеца)',
    };
}

// Build the admin email only from the committed order and validated server-side bank payload.
function shop_order_notification(string $number,int $id,int $total,?string $bankOrderNo,?int $months,string $method='direct'): array {
    $credit=$bankOrderNo!==null;
    $payment=shop_payment_label($credit?'unicredit':$method);
    if ($credit && str_starts_with($bankOrderNo,'S')) $payment.=' (тестова среда)';
    $body="Нова поръчка: $number\nНачин на плащане: $payment\n";
    $body.=$credit
        ? "Номер на заявката към UniCredit: ".$bankOrderNo."\nСрок: ".$months." месеца\nФинансирането не е потвърдено. Не изпращайте стоката преди проверка на договора и банковия статус.\n"
        : "Плащането не е потвърдено.\n";
    $body.='Стойност с ДДС: '.number_format($total/100,2,'.','')." EUR\n";
    $body.="Администрация: https://pdgsystems.bg/admin-orders.html?order_id=$id";
    $subject='PDG Systems · '.($credit?'UniCredit – на изплащане':shop_payment_label($method)).' · '.$number;
    $encoded=function_exists('mb_encode_mimeheader') ? mb_encode_mimeheader($subject,'UTF-8','B',"\r\n") :
        'PDG Systems - '.($credit?'UniCredit installments':match($method){'bank_transfer'=>'Bank transfer','cash_on_delivery'=>'Cash on delivery',default=>'Direct payment'}).' - '.$number;
    return [$encoded,$body];
}
