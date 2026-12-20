<?php
declare(strict_types=1);
require __DIR__.'/shop-common.php';
require __DIR__.'/smartucf.php';
try {
    $db=shop_db();
    $account=shop_cart_account($db);
    pdg_commerce_schema($db);
    $input=shop_input();
    $key=$input['checkout_key']??'';
    if (!is_string($key)||!preg_match('/^[a-f0-9]{64}$/D',$key)) shop_answer(422,['error'=>'invalid_input']);
    // A retry of the same successful submission returns the same receipt.
    if (isset($_SESSION['last_order']) && hash_equals($_SESSION['last_order']['key'],$key)) shop_answer(200,$_SESSION['last_order']['receipt']);
    if (!hash_equals($_SESSION['checkout_key'],$key)) shop_answer(409,['error'=>'cart_changed']);
    $limits=['name'=>120,'email'=>254,'phone'=>40,'city'=>120,'address'=>500,'notes'=>2000];$customer=[];
    foreach ($limits as $field=>$limit) {
        $value=$input[$field]??'';
        if (!is_string($value)||strlen($value)>$limit || ($field!=='notes'&&trim($value)==='') || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/',$value)) shop_answer(422,['error'=>'invalid_customer']);
        $customer[$field]=trim($value);
    }
    if (!filter_var($customer['email'],FILTER_VALIDATE_EMAIL)||!preg_match('/^[+0-9() .-]{6,40}$/D',$customer['phone'])||($input['acknowledge']??false)!==true) shop_answer(422,['error'=>'invalid_customer']);
    $delivery=$input['delivery_method']??'quote';
    if(!in_array($delivery,['quote','courier','pickup','heavy'],true))shop_answer(422,['error'=>'invalid_delivery']);
    if($account['id']===null)$customer['notes']=mb_strcut('Поръчка като гост. Получаване: '.$delivery.'. '.$customer['notes'],0,2000,'UTF-8');
    $payment=shop_payment_method($input);
    $bank = null;
    $term = null;
    $code = null;
    if ($payment==='unicredit') {
        if (!is_int($input['financingMonths']) || ($bank = smartucf_systems_application_settings()) === null) {
            shop_answer(422, ['error'=>'financing_unavailable']);
        }
        $ids = array_keys($_SESSION['cart']);
        if (!$ids) shop_answer(422, ['error'=>'empty_cart']);
        $q = $db->prepare('SELECT category FROM products WHERE id IN ('.implode(',',array_fill(0,count($ids),'?')).')');
        $q->execute($ids);
        $categories = $q->fetchAll(PDO::FETCH_COLUMN);
        if (count($categories) !== count($ids)) shop_answer(409, ['error'=>'cart_changed']);
        $code = smartucf_systems_order_code($categories);
        foreach (smartucf_systems_terms($code) as $candidate) {
            if ($candidate['months'] === $input['financingMonths']) $term = $candidate;
        }
        if (!$term) shop_answer(422, ['error'=>'financing_unavailable']);
    }
    $bankPayload = null;
    $db->exec(file_get_contents(dirname(__DIR__).'/database/orders-schema.sql'));
    // Serialize the per-IP counter independently of session cookies.
    $s=require dirname(__DIR__,2).'/pdg-shop-db.php';
    $ip=hash_hmac('sha256',(string)($_SERVER['REMOTE_ADDR']??''),(string)$s['password']);
    $db->beginTransaction();
    $q=$db->prepare('INSERT INTO pdg_checkout_limits (identifier_hash) VALUES (?) ON DUPLICATE KEY UPDATE identifier_hash=VALUES(identifier_hash)');$q->execute([$ip]);
    $q=$db->prepare('SELECT attempt_count,window_start < DATE_SUB(NOW(),INTERVAL 1 HOUR) AS expired FROM pdg_checkout_limits WHERE identifier_hash=? FOR UPDATE');$q->execute([$ip]);$rate=$q->fetch();
    if ((int)$rate['expired']===1) {$q=$db->prepare('UPDATE pdg_checkout_limits SET attempt_count=0,window_start=NOW() WHERE identifier_hash=?');$q->execute([$ip]);$rate['attempt_count']=0;}
    if ((int)$rate['attempt_count']>=10) {$db->rollBack();shop_answer(429,['error'=>'try_later']);}
    $q=$db->prepare('UPDATE pdg_checkout_limits SET attempt_count=attempt_count+1 WHERE identifier_hash=?');$q->execute([$ip]);
    // Lock product prices until the order and its immutable line snapshots commit.
    $ids=array_keys($_SESSION['cart']);
    if (!$ids) {$db->rollBack();shop_answer(422,['error'=>'empty_cart']);}
    $q=$db->prepare('SELECT id FROM products WHERE id IN ('.implode(',',array_fill(0,count($ids),'?')).') FOR UPDATE');$q->execute($ids);$q->fetchAll();
    $q=$db->prepare('SELECT product_id FROM pdg_product_operations WHERE product_id IN ('.implode(',',array_fill(0,count($ids),'?')).') ORDER BY product_id FOR UPDATE');$q->execute($ids);$q->fetchAll();
    $quote=shop_quote($db,$account);
    if (!$quote['can_checkout']||!is_string($input['revision']??null)||!hash_equals($quote['revision'],$input['revision'])) {$db->rollBack();shop_answer(409,['error'=>'cart_changed']);}
    $number='PDG-'.gmdate('Ymd').'-'.strtoupper(bin2hex(random_bytes(5)));
    $request=hash('sha256',session_id().':'.$key);
    $q=$db->prepare('SELECT o.order_number,o.total_cents,f.order_id AS financed FROM pdg_orders o LEFT JOIN pdg_smartucf_applications f ON f.order_id=o.id WHERE o.request_key=?');$q->execute([$request]);$previous=$q->fetch();
    if (!$previous) {
        $q=$db->prepare('INSERT INTO pdg_orders (order_number,request_key,customer_name,email,phone,city,address,notes,subtotal_cents,vat_cents,total_cents) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
        $q->execute([$number,$request,$customer['name'],$customer['email'],$customer['phone'],$customer['city'],$customer['address'],$customer['notes'],$quote['subtotal_cents'],$quote['vat_cents'],$quote['total_cents']]);
        $id=(int)$db->lastInsertId();
        shop_save_payment($db,$id,$payment);
        if ($term !== null) {
            $q = $db->prepare('SELECT category FROM products WHERE id IN ('.implode(',',array_fill(0,count($ids),'?')).')');
            $q->execute($ids);
            if (smartucf_systems_order_code($q->fetchAll(PDO::FETCH_COLUMN)) !== $code) {
                $db->rollBack();
                shop_answer(409, ['error'=>'cart_changed']);
            }
            $bankPayload = smartucf_systems_payload($quote, $term['months'], $term['coefficient'], $code);
            $q = $db->prepare('INSERT INTO pdg_smartucf_applications (order_id,bank_order_no) VALUES (?,?)');
            $q->execute([$id, $bankPayload['orderNo']]);
        }
        $q=$db->prepare('INSERT INTO pdg_order_items (order_id,product_id,code,name,quantity,unit_cents,line_cents) VALUES (?,?,?,?,?,?,?)');
        foreach ($quote['items'] as $item) $q->execute([$id,$item['id'],$item['code'],$item['name'],$item['quantity'],$item['unit_cents'],$item['line_cents']]);
        if($account['id']!==null){$owner=$db->prepare('INSERT INTO pdg_order_owners(order_id,user_id,delivery_method) VALUES(?,?,?)');$owner->execute([$id,$account['id'],$delivery]);}
        foreach($quote['items'] as $item){
            $op=pdg_operations($db,$item['id']);
            $cost=$db->prepare('INSERT INTO pdg_order_costs(order_id,product_id,cost_cents) VALUES(?,?,?)');$cost->execute([$id,$item['id'],$op['cost_cents']]);
            if($op['stock_quantity']===null)continue;
            $stock=$db->prepare('UPDATE pdg_product_operations SET stock_quantity=stock_quantity-? WHERE product_id=? AND stock_quantity>=?');$stock->execute([$item['quantity'],$item['id'],$item['quantity']]);
            if(!$stock->rowCount())throw new RuntimeException('stock_changed');
            $stock=$db->prepare('INSERT INTO pdg_order_stock(order_id,product_id,quantity) VALUES(?,?,?)');$stock->execute([$id,$item['id'],$item['quantity']]);
        }
    } else {$number=$previous['order_number'];$quote['total_cents']=(int)$previous['total_cents'];}
    $db->commit();
    $receipt=['ok'=>true,'order_number'=>$number,'total_cents'=>$quote['total_cents'],'currency'=>'EUR'];
    $retryReceipt=$receipt;
    if ($bankPayload !== null || ($previous && $previous['financed']!==null)) $retryReceipt['financing']=['review'=>true];
    $_SESSION['last_order']=['key'=>$key,'receipt'=>$retryReceipt];
    $_SESSION['cart']=[];$_SESSION['checkout_key']=bin2hex(random_bytes(32));
    session_write_close();
    // Only notify on a newly committed order; repeated checkout requests must not send duplicate mail.
    if (!$previous) {
        try {
            [$subject,$body]=shop_order_notification($number,$id,$quote['total_cents'],$bankPayload['orderNo']??null,$term['months']??null,$payment);
            $sent=mail('pdg2019@abv.bg',$subject,$body,
                ['From'=>'no-reply@pdgsystems.bg','Content-Type'=>'text/plain; charset=UTF-8']);
        } catch (Throwable $e) {$sent=false;}
        if (!$sent) error_log('PDG order notification failed: '.$number);
    }
    if ($bankPayload !== null) {
        try {
            $receipt['financing'] = ['redirect'=>smartucf_systems_session($bank, $bankPayload)];
            $status = '05';
            $message = 'Създадена банковата сесия';
        } catch (Throwable $e) {
            $receipt['financing'] = ['review'=>true];
            $status = 'review';
            $message = 'Неуспешен или непотвърден старт. Проверете в UniCredit.';
        }
        try {
            $q = $db->prepare("UPDATE pdg_smartucf_applications SET status=?,message=? WHERE order_id=? AND status='pending'");
            $q->execute([$status,$message,$id]);
        } catch (Throwable $e) {
            error_log('Unable to record SmartUCF start outcome');
        }
    }
    if ($previous && $previous['financed']!==null) $receipt['financing']=['review'=>true];
    shop_answer(200,$receipt);
} catch (Throwable $e) {
    if (isset($db)&&$db->inTransaction()) $db->rollBack();
    shop_answer(503,['error'=>'checkout_unavailable']);
}
