<?php
declare(strict_types=1);
require_once __DIR__.'/admin-common.php';
require_once __DIR__.'/promotion-draft.php';

try {
    [$db, $id] = pdg_admin_session();

    if (getenv('PDG_PROMOTIONS_V2') !== '1') {
        pdg_answer(404, ['error' => 'not_found']);
    }

    $method = $_SERVER['REQUEST_METHOD'];

    if ($method === 'GET') {
        $rows = $db->query(
            "SELECT p.id, p.title, p.starts_at_ms, p.ends_at_ms, p.mode, p.value, p.status,
                    (SELECT COUNT(*) FROM pdg_promotion_items pi WHERE pi.promotion_id = p.id) AS item_count
             FROM pdg_promotions p
             ORDER BY p.id DESC
             LIMIT 100"
        )->fetchAll(PDO::FETCH_ASSOC);

        pdg_answer(200, ['campaigns' => $rows]);
    }

    if ($method === 'POST') {
        if(strtolower(trim(explode(';',$_SERVER['CONTENT_TYPE']??'',2)[0]))!=='application/json')pdg_answer(415,['error'=>'json_required']);

        $raw = file_get_contents('php://input', false, null, 0, 32769);
        if ($raw === false || strlen($raw) > 32768) {
            pdg_answer(413, ['error' => 'payload_too_large']);
        }

        $data = json_decode($raw, true);
        if (!is_array($data)) {
            pdg_answer(400, ['error' => 'invalid_json']);
        }

        $nowMs = (int) floor(microtime(true) * 1000);
        $newId = pdg_create_draft($db, $data, (string) $id, $nowMs);

        pdg_answer(201, ['id' => $newId]);
    }

    pdg_answer(405, ['error' => 'method_not_allowed']);
} catch (InvalidArgumentException $e) {
    pdg_answer(422, ['error' => 'unprocessable']);
} catch(Throwable $e){pdg_answer(503,['error'=>'service_unavailable']);}
