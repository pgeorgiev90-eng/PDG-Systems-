<?php
declare(strict_types=1);
require_once __DIR__.'/admin-common.php';

function price_overview(PDO $db, bool $historyReady): array {
    $out = ['run'=>null,'workers'=>[],'positions'=>[]];
    if (!$historyReady) {
        return $out;
    }
    $out['run'] = $db->query(
        "SELECT r.id,r.created_at,
           COUNT(j.id) AS total,
           COALESCE(SUM(j.status='done'),0) AS completed,
           COALESCE(SUM(j.status='failed'),0) AS failed,
           COALESCE(SUM(j.status='running' AND j.lease_expires_at>UTC_TIMESTAMP()),0) AS running,
           COALESCE(SUM(j.status='pending' OR
             (j.status='running' AND (j.lease_expires_at IS NULL OR j.lease_expires_at<=UTC_TIMESTAMP()))),0) AS waiting
         FROM pdg_price_run r LEFT JOIN pdg_price_job j ON j.run_id=r.id
         WHERE r.id=(SELECT MAX(id) FROM pdg_price_run)
         GROUP BY r.id,r.created_at"
    )->fetch() ?: null;
    if ($out['run']) {
        $workers = $db->prepare(
            "SELECT j.assigned_to,p.name AS product,j.lease_expires_at
             FROM pdg_price_job j JOIN products p ON p.id=j.product_id
             WHERE j.run_id=? AND j.status='running'
               AND j.lease_expires_at>UTC_TIMESTAMP() AND j.assigned_to IS NOT NULL
             ORDER BY j.assigned_to,j.id"
        );
        $workers->execute([$out['run']['id']]);
        $out['workers'] = $workers->fetchAll();
    }
    $out['positions'] = $db->query(
        "SELECT j.product_id,j.own_price,j.currency,j.completed_at,
           COUNT(*) AS competitors, MIN(best.price) AS competitor_price,
           SUM(best.price<j.own_price)+1 AS position,
           SUM(best.price=j.own_price) AS tied
         FROM products p
         JOIN pdg_price_job j ON j.id=(
           SELECT recent.id FROM pdg_price_job recent
           WHERE recent.product_id=p.id AND recent.status='done'
           ORDER BY recent.completed_at DESC,recent.id DESC LIMIT 1)
         JOIN (
           SELECT job_id,currency,merchant,MIN(price) AS price
           FROM pdg_price_offer
           WHERE match_status='confirmed' AND availability='in_stock'
           GROUP BY job_id,currency,merchant
         ) best ON best.job_id=j.id AND best.currency=j.currency
         WHERE p.active=1 AND p.price=j.own_price AND j.currency='EUR'
         GROUP BY j.id,j.product_id,j.own_price,j.currency,j.completed_at"
    )->fetchAll();
    return $out;
}

try {
    [$db] = pdg_admin_session();
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        pdg_answer(405, ['error'=>'method_not_allowed']);
    }
    $pilotData = require __DIR__.'/price-monitor-pilot-data.php';
    $historyReady = (int)$db->query("SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema=DATABASE()
        AND table_name IN ('pdg_price_run','pdg_price_job','pdg_price_offer')")->fetchColumn() === 3;
    if (($_GET['view'] ?? '') === 'overview') {
        $overview = price_overview($db, $historyReady);
        $overview['pilot'] = [
            'checked_at'=>$pilotData['checked_at'],
            'products'=>count($pilotData['products']),
            'candidates'=>array_sum(array_map(static fn(array $item): int => count($item['candidates']), $pilotData['products'])),
        ];
        pdg_answer(200, $overview);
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
    $pilot = $pilotData['products'][(string)$id] ?? null;
    if ($pilot !== null) {
        $pilot['checked_at'] = $pilotData['checked_at'];
    }
    if (!$historyReady) {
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
