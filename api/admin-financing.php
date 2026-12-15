<?php
declare(strict_types=1);
require __DIR__.'/admin-common.php';
require __DIR__.'/smartucf.php';

try {
    pdg_admin_session();
    $method = $_SERVER['REQUEST_METHOD'];
    $settings = null;
    if ($method === 'POST') {
        $raw = file_get_contents('php://input', false, null, 0, 2049);
        $input = json_decode($raw ?: '', true);
        if (strlen($raw ?: '') > 2048 || !is_string($input['user'] ?? null) || !is_string($input['pass'] ?? null)) {
            pdg_answer(422, ['error'=>'invalid_credentials_format']);
        }
        try {
            $settings = smartucf_systems_test_settings($input['user'], $input['pass']);
        } catch (InvalidArgumentException $error) {
            pdg_answer(422, ['error'=>'invalid_credentials_format']);
        } catch (RuntimeException $error) {
            pdg_answer(409, ['error'=>'client_certificate_required']);
        }
    } elseif ($method !== 'GET') {
        pdg_answer(405, ['error'=>'method_not_allowed']);
    }
    session_write_close();
    $products = [];
    foreach ([SMARTUCF_SYSTEMS_SOLAR_CODE, SMARTUCF_SYSTEMS_ELECTRONICS_CODE] as $code) {
        $product = ['code'=>$code, 'status'=>'disabled'];
        if ($settings !== null || smartucf_systems_sandbox_enabled() || smartucf_systems_production_enabled()) {
            try {
                $product['terms'] = smartucf_systems_terms($code, $settings);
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
