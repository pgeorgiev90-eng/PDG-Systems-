<?php
declare(strict_types=1);
require __DIR__.'/shop-common.php';
require __DIR__.'/smartucf.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') shop_answer(405, ['error'=>'method_not_allowed']);
if (!smartucf_systems_preview_enabled()) shop_answer(404, ['error'=>'financing_disabled']);

try {
    $db = shop_db();
    $account = pdg_pricing_account($db, true);
    if ($account === null) shop_answer(401, ['error'=>'authentication_required']);
    shop_customer_cart();
    $input = shop_input();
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
