<?php
declare(strict_types=1);
// Only executed by the isolated hosted CI fixture, never exposed by the test router.
if (PHP_SAPI !== 'cli' || getenv('PDG_AUDIT_ISOLATED') !== '1') exit(1);
require __DIR__.'/api/shop-common.php';
$db=shop_db();
if ($db->query('SELECT DATABASE()')->fetchColumn() !== 'pdg_audit_stage9') throw new RuntimeException('unexpected database');
switch ($argv[1]??'') {
case 'seed':
    if ($db->query('SHOW TABLES')->fetch()) throw new RuntimeException('non-empty database');
    $db->exec(file_get_contents(__DIR__.'/database/schema.sql'));
    pdg_commerce_schema($db);
    $db->exec(file_get_contents(__DIR__.'/database/orders-schema.sql'));
    $db->exec("INSERT INTO products(id,brand,category,code,name,price) VALUES(1,'Synthetic','Fixture','FIX-1','Synthetic product',100.00)");
    $db->exec("INSERT INTO pdg_product_operations(product_id,stock_quantity,availability) VALUES(1,10,'confirm')");
    break;
case 'price':
    $db->exec("UPDATE products SET price=110.00 WHERE id=1");
    break;
case 'state':
    $out=[
        'orders'=>(int)$db->query("SELECT COUNT(*) FROM pdg_orders")->fetchColumn(),
        'stock'=>(int)$db->query("SELECT stock_quantity FROM pdg_product_operations WHERE product_id=1")->fetchColumn(),
        'payments'=>$db->query("SELECT payment_method FROM pdg_order_payments ORDER BY order_id")->fetchAll(PDO::FETCH_COLUMN),
        'items'=>$db->query("SELECT quantity,unit_cents,line_cents FROM pdg_order_items ORDER BY id")->fetchAll(),
        'bank'=>(int)$db->query("SELECT COUNT(*) FROM pdg_smartucf_applications")->fetchColumn(),
    ];
    echo json_encode($out, JSON_THROW_ON_ERROR);
    break;
default: exit(2);
}
