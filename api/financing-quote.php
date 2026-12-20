<?php
declare(strict_types=1);
require __DIR__.'/shop-common.php';
require __DIR__.'/smartucf.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') shop_answer(405, ['error'=>'method_not_allowed']);
if (!smartucf_systems_preview_enabled()) shop_answer(404, ['error'=>'financing_disabled']);

try {
    $db = shop_db();
    $quick = ($_GET['quick']??'')==='1';
    if($quick){
        $account=pdg_pricing_account($db)??['discount_bp'=>0];
        shop_session();
        $input=shop_input();
        if(!is_string($input['request_key']??null)||empty($_SESSION['quick_key'])||!hash_equals($_SESSION['quick_key'],$input['request_key']))shop_answer(403,['error'=>'invalid_request']);
        // Guest single-item calculation only; no access to the account cart.
        if(!isset($input['productId']))shop_answer(422,['error'=>'invalid_input']);
        $now=time();$limit=$_SESSION['quick_quote_limit']??['start'=>$now,'count'=>0];
        if($now-$limit['start']>=60)$limit=['start'=>$now,'count'=>0];
        if($limit['count']>=12)shop_answer(429,['error'=>'try_later']);
        $limit['count']++;$_SESSION['quick_quote_limit']=$limit;
    }else{
        $account = shop_cart_account($db);
        $input = shop_input();
        if($account['id']===null){
            $now=time();$limit=$_SESSION['guest_quote_limit']??['start'=>$now,'count'=>0];
            if($now-$limit['start']>=60)$limit=['start'=>$now,'count'=>0];
            if($limit['count']>=12)shop_answer(429,['error'=>'try_later']);
            $limit['count']++;$_SESSION['guest_quote_limit']=$limit;
        }
    }
    $single = array_key_exists('productId', $input);
    $lines = null;
    if ($single) {
        $id = $input['productId'];
        $quantity = $input['quantity'] ?? null;
        if (!is_int($id) || $id < 1 || !is_int($quantity) || $quantity < 1 || $quantity > 999) {
            shop_answer(422, ['error'=>'invalid_input']);
        }
        $lines = [$id=>$quantity];
    }
    $quote = shop_quote($db, $account, $lines);
    if (!$quote['can_checkout'] || (!$single && (!is_string($input['revision'] ?? null) ||
        !hash_equals($quote['revision'], $input['revision'])))) shop_answer(409, ['error'=>'cart_changed']);
    $ids = array_column($quote['items'], 'id');
    $query = $db->prepare('SELECT category FROM products WHERE id IN ('.implode(',', array_fill(0, count($ids), '?')).')');
    $query->execute($ids);
    $categories = $query->fetchAll(PDO::FETCH_COLUMN);
    if (count($categories) !== count($ids)) shop_answer(409, ['error'=>'cart_changed']);
    $code = smartucf_systems_order_code($categories);
    $total = $quote['total_cents'];
    session_write_close();
    $terms = smartucf_systems_terms($code);
    shop_answer(200, ['totalCents'=>$total, 'terms'=>array_map(static function (array $term) use ($total): array {
        return ['months'=>$term['months'], 'monthlyCents'=>(int) round($total * $term['coefficient'])];
    }, $terms)]);
} catch (Throwable $e) {
    shop_answer(503, ['error'=>'financing_unavailable']);
}
