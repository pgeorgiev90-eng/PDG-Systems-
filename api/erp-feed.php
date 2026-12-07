<?php
declare(strict_types=1);
header('Cache-Control: no-store');
header('Content-Type: application/json; charset=utf-8');
try {
    $config = require dirname(__DIR__,2).'/pdg-shop-db.php';
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if ($_SERVER['REQUEST_METHOD'] !== 'GET' || !str_starts_with($auth, 'Bearer ') ||
        strlen($auth) < 39 || strlen($auth) > 263) {
        http_response_code(403); echo '{"error":"forbidden"}'; exit;
    }
    $db = new PDO('mysql:host='.($config['host']??'localhost').';dbname='.$config['database'].';charset=utf8mb4',
        $config['username'],$config['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
    $token = $config['erp_read_token'] ?? '';
    $provided = substr($auth,7);
    $allowed = is_string($token) && strlen($token)>=32 && hash_equals($token,$provided);
    if (!$allowed && preg_match('/^[a-f0-9]{64}$/D',$provided)) {
        try {
            $saved = $db->query('SELECT payload FROM pdg_ops_snapshot WHERE id=2')->fetchColumn();
            $configuration = is_string($saved) ? json_decode($saved,true) : null;
            $verifier = $configuration['erp_token_sha256'] ?? null;
            $allowed = is_string($verifier) && hash_equals($verifier, hash('sha256',$provided));
        } catch (PDOException $error) {
            if (($error->errorInfo[1]??null)!==1146) throw $error;
        }
    }
    if (!$allowed) {
        http_response_code(403); echo '{"error":"forbidden"}'; exit;
    }
    $orders=$db->query("SELECT order_number AS ref,created_at AS created,status,total_cents AS cents FROM pdg_orders WHERE created_at>=NOW()-INTERVAL 90 DAY AND currency='EUR' ORDER BY created_at DESC")->fetchAll();
    $installations=[];$enquiries=[];
    foreach ([
        'installations'=>"SELECT o.order_number AS ref, DATE_FORMAT(i.scheduled_for,'%Y-%m-%dT%H:%i') AS at FROM pdg_order_installations i JOIN (SELECT MAX(id) AS id FROM pdg_order_installations GROUP BY order_id) latest USING(id) JOIN pdg_orders o ON o.id=i.order_id WHERE o.status<>'cancelled'",
        'enquiries'=>"SELECT created_at AS created,status FROM pdg_electric_enquiries WHERE created_at>=NOW()-INTERVAL 90 DAY",
    ] as $key=>$query) {
        try { ${$key}=$db->query($query)->fetchAll(); }
        catch (PDOException $error) { if (($error->errorInfo[1]??null)!==1146) throw $error; }
    }
    echo json_encode(compact('orders','installations','enquiries')+['available'=>true,'updated'=>gmdate(DATE_ATOM)],JSON_THROW_ON_ERROR);
} catch (Throwable $error) { http_response_code(503); echo '{"available":false}'; }
