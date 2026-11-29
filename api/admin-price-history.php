<?php
declare(strict_types=1);
require_once __DIR__.'/admin-common.php';

try {
    [$db] = pdg_admin_session();
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        pdg_answer(405, ['error'=>'method_not_allowed']);
    }
    $id = filter_input(INPUT_GET, 'product_id', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    if (!$id) {
        pdg_answer(422, ['error'=>'invalid_product']);
    }
    $productQuery = $db->prepare('SELECT id,code,name,price,active FROM products WHERE id=?');
    $productQuery->execute([$id]);
    $product = $productQuery->fetch();
    if (!$product) {
        pdg_answer(404, ['error'=>'not_found']);
    }
    $pilotData = require __DIR__.'/price-monitor-pilot-data.php';
    $pilot = $pilotData['products'][(string)$id] ?? null;
    if ($pilot !== null) {
        $pilot['checked_at'] = $pilotData['checked_at'];
    }
    // Pilot candidate discovery is independent of the price history migration.
    $historyTable = $db->query("SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema=DATABASE() AND table_name='pdg_price_job'")->fetchColumn();
    if (!$historyTable) {
        pdg_answer(200, ['product'=>$product,'history'=>[],'offers'=>[],'pilot'=>$pilot]);
    }
    $historyQuery = $db->prepare(
        "SELECT j.id, j.run_id, j.completed_at AS checked_at, j.own_price, j.currency,
          (SELECT MIN(o.price) FROM pdg_price_offer o
           WHERE o.job_id=j.id AND o.currency=j.currency
             AND o.match_status='confirmed' AND o.availability='in_stock') AS competitor_price
         FROM pdg_price_job j WHERE j.product_id=? AND j.status='done'
         ORDER BY j.completed_at DESC,j.id DESC LIMIT 90"
    );
    $historyQuery->execute([$id]);
    $history = array_reverse($historyQuery->fetchAll());
    $offers = [];
    if ($history) {
        $offerQuery = $db->prepare(
            'SELECT merchant,source_url,price,delivery,currency,availability,match_status,evidence,'
            .' found_by,reviewed_by,observed_at FROM pdg_price_offer WHERE job_id=? ORDER BY price,id'
        );
        $offerQuery->execute([$history[count($history)-1]['id']]);
        $offers = $offerQuery->fetchAll();
    }
    pdg_answer(200, ['product'=>$product,'history'=>$history,'offers'=>$offers,'pilot'=>$pilot]);
} catch (Throwable $error) {
    pdg_answer(503, ['error'=>'service_unavailable']);
}
