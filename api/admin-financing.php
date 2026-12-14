<?php
declare(strict_types=1);
require __DIR__.'/admin-common.php';
require __DIR__.'/smartucf.php';

try {
    pdg_admin_session();
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') pdg_answer(405, ['error'=>'method_not_allowed']);
    session_write_close();
    $products = [];
    foreach ([SMARTUCF_SYSTEMS_SOLAR_CODE, SMARTUCF_SYSTEMS_ELECTRONICS_CODE] as $code) {
        $product = ['code'=>$code, 'status'=>'disabled'];
        if (smartucf_systems_sandbox_enabled()) {
            try {
                $product['terms'] = smartucf_systems_terms($code);
                $product['status'] = 'ready';
            } catch (Throwable $e) {
                $product['status'] = 'unavailable';
            }
        }
        $products[] = $product;
    }
    pdg_answer(200, ['products'=>$products]);
} catch (Throwable $e) {
    pdg_answer(503, ['error'=>'service_unavailable']);
}
