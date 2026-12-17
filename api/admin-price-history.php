<?php
declare(strict_types=1);
require_once __DIR__.'/admin-common.php';

function price_install(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_price_run (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        scheduled_for DATETIME NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_price_job (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        run_id BIGINT UNSIGNED NOT NULL, product_id BIGINT UNSIGNED NOT NULL,
        own_price DECIMAL(12,2) NULL, currency CHAR(3) NOT NULL,
        status ENUM('pending','running','done','failed') NOT NULL DEFAULT 'pending',
        assigned_to VARCHAR(64) NULL, lease_expires_at DATETIME NULL, completed_at DATETIME NULL,
        UNIQUE KEY price_run_product (run_id,product_id),
        KEY price_lease (status,lease_expires_at,id),
        KEY price_product_history (product_id,status,completed_at,id),
        FOREIGN KEY (run_id) REFERENCES pdg_price_run(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_price_offer (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        job_id BIGINT UNSIGNED NOT NULL, source_hash BINARY(32) NOT NULL,
        merchant VARCHAR(190) NOT NULL, source_url VARCHAR(2048) NOT NULL,
        price DECIMAL(12,2) NOT NULL, delivery DECIMAL(12,2) NULL, currency CHAR(3) NOT NULL,
        availability ENUM('in_stock','out_of_stock','unknown') NOT NULL,
        match_status ENUM('confirmed','review','rejected') NOT NULL,
        evidence TEXT NOT NULL, found_by VARCHAR(64) NOT NULL, reviewed_by VARCHAR(64) NULL,
        observed_at DATETIME NOT NULL,
        UNIQUE KEY price_offer_source (job_id,source_hash),
        KEY price_offer_comparison (job_id,currency,match_status,availability,price),
        FOREIGN KEY (job_id) REFERENCES pdg_price_job(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_price_result (
        job_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        lease_key CHAR(32) NOT NULL, started_at DATETIME NOT NULL,
        duration_seconds INT UNSIGNED NULL, candidates MEDIUMTEXT NULL, error_text VARCHAR(500) NULL,
        FOREIGN KEY (job_id) REFERENCES pdg_price_job(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function price_ready(PDO $db, bool $worker = false): bool {
    $tables = $worker ? "'pdg_price_run','pdg_price_job','pdg_price_offer','pdg_price_result'"
        : "'pdg_price_run','pdg_price_job','pdg_price_offer'";
    $count = (int)$db->query("SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema=DATABASE() AND table_name IN ($tables)")->fetchColumn();
    return $count === ($worker ? 4 : 3);
}

function price_start(PDO $db): void {
    $body = json_decode(file_get_contents('php://input', false, null, 0, 4096), true);
    $scope = $body['scope'] ?? null;
    $id = filter_var($body['product_id'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    $restart = filter_var($body['restart_run_id'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    if (isset($body['restart_run_id']) && (!$restart || $scope !== 'all')) {
        pdg_answer(422, ['error'=>'invalid_restart']);
    }
    if ($scope !== 'all' && ($scope !== 'one' || !$id)) {
        pdg_answer(422, ['error'=>'invalid_scope']);
    }
    if ((int)$db->query("SELECT GET_LOCK('pdg_price_monitor_start',4)")->fetchColumn() !== 1) {
        pdg_answer(409, ['error'=>'run_active']);
    }
    if (!price_ready($db, true)) {
        price_install($db);
    }
    $db->beginTransaction();
    $unfinished = $db->query("SELECT DISTINCT run_id FROM pdg_price_job
        WHERE status IN ('pending','running')")->fetchAll(PDO::FETCH_COLUMN);
    if ($unfinished && (!$restart || count($unfinished) !== 1 || (int)$unfinished[0] !== $restart)) {
        $db->rollBack();
        pdg_answer(409, ['error'=>'run_active']);
    }
    if ($restart && !$unfinished && (int)$db->query('SELECT MAX(id) FROM pdg_price_run')->fetchColumn() !== $restart) {
        $db->rollBack();
        pdg_answer(409, ['error'=>'run_changed']);
    }
    $stopped = 0;
    if ($restart && $unfinished) {
        $lock = $db->prepare("SELECT id FROM pdg_price_job WHERE run_id=?
            AND status IN ('pending','running') ORDER BY id FOR UPDATE");
        $lock->execute([$restart]);
        $ids = $lock->fetchAll(PDO::FETCH_COLUMN);
        if ($ids) {
            $note = $db->prepare("INSERT INTO pdg_price_result (job_id,lease_key,started_at,error_text)
                VALUES (?,REPEAT('0',32),UTC_TIMESTAMP(),'Обходът е прекратен при рестарт.')
                ON DUPLICATE KEY UPDATE error_text='Обходът е прекратен при рестарт.'");
            foreach ($ids as $jobId) {
                $note->execute([$jobId]);
            }
            $stop = $db->prepare("UPDATE pdg_price_job SET status='failed',
                completed_at=UTC_TIMESTAMP(),lease_expires_at=NULL
                WHERE run_id=? AND status IN ('pending','running')");
            $stop->execute([$restart]);
            $stopped = $stop->rowCount();
        }
    }
    [$run,$total] = price_insert_run($db, $scope === 'one' ? $id : null, null);
    if (!$total) {
        $db->rollBack();
        pdg_answer(422, ['error'=>'no_active_products']);
    }
    $db->commit();
    pdg_answer(202, ['run_id'=>$run,'total'=>$total,'stopped'=>$stopped]);
}

function price_insert_run(PDO $db, ?int $product, ?string $slot): array {
    $insert = $db->prepare('INSERT INTO pdg_price_run (scheduled_for,created_at) VALUES (?,UTC_TIMESTAMP())');
    $insert->execute([$slot]);
    $run = (int)$db->lastInsertId();
    $where = $product === null ? '' : ' AND id=?';
    $q = $db->prepare("INSERT INTO pdg_price_job (run_id,product_id,own_price,currency)
        SELECT ?,id,price,'EUR' FROM products WHERE active=1$where");
    $q->execute($product === null ? [$run] : [$run,$product]);
    return [$run,$q->rowCount()];
}

function price_schedule(PDO $db): array {
    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Sofia'));
    $start = $now->setTime(3, 0);
    if ($now < $start || $now >= $now->setTime(6, 0)) {
        return [200, ['status'=>'outside_window']];
    }
    if ((int)$db->query("SELECT GET_LOCK('pdg_price_monitor_start',4)")->fetchColumn() !== 1) {
        return [200, ['status'=>'run_active']];
    }
    try {
        $slot = $start->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $existing = $db->prepare("SELECT id FROM pdg_price_run WHERE scheduled_for=?");
        $existing->execute([$slot]);
        if ($existing->fetchColumn()) return [200, ['status'=>'already_scheduled']];
        if ($db->query("SELECT id FROM pdg_price_job WHERE status IN ('pending','running') LIMIT 1")->fetchColumn()) {
            return [200, ['status'=>'run_active']];
        }
        $db->beginTransaction();
        [$run,$total] = price_insert_run($db, null, $slot);
        if (!$total) return [422, ['error'=>'no_active_products']];
        $db->commit();
        return [202, ['run_id'=>$run,'total'=>$total]];
    } finally {
        if ($db->inTransaction()) $db->rollBack();
        $db->query("SELECT RELEASE_LOCK('pdg_price_monitor_start')");
    }
}

function price_worker(): void {
    $publicKey = base64_decode('iXtXDfD2BNIUhGLLQn7LheD1PRiPBq4mF34bcZbtJTQ=',true);
    $clock = $_SERVER['HTTP_X_PDG_TIMESTAMP'] ?? '';
    $signature = base64_decode($_SERVER['HTTP_X_PDG_SIGNATURE'] ?? '',true);
    $raw = file_get_contents('php://input', false, null, 0, 131073);
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off'
        || !ctype_digit($clock) || abs(time()-(int)$clock)>90 || !is_string($raw) || strlen($raw)>131072
        || !is_string($signature) || strlen($signature)!==64
        || !sodium_crypto_sign_verify_detached($signature,$clock."\n".$raw,$publicKey)) {
        pdg_answer(401,['error'=>'worker_authentication_required']);
    }
    $body = json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    $worker = $body['worker'] ?? '';
    if (!in_array($worker,['Асистент 1','Асистент 2'],true)) pdg_answer(422,['error'=>'invalid_worker']);
    $config = require dirname(__DIR__,2).'/pdg-shop-db.php';
    $db = new PDO('mysql:host='.($config['host']??'localhost').';dbname='.$config['database'].';charset=utf8mb4',
        $config['username'],$config['password'],
        [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
    if (($body['action'] ?? '') === 'schedule') {
        if ($worker !== 'Асистент 1') pdg_answer(422,['error'=>'invalid_worker']);
        if (!price_ready($db,true)) pdg_answer(503,['error'=>'price_monitor_not_ready']);
        [$status,$payload] = price_schedule($db);
        pdg_answer($status, $payload);
    }
    if (!price_ready($db,true)) pdg_answer(200,['job'=>null]);
    $db->beginTransaction();
    if (($body['action'] ?? '') === 'claim') {
        $q = $db->prepare("SELECT j.id FROM pdg_price_job j
            WHERE j.assigned_to=? AND j.status='running' AND j.lease_expires_at>UTC_TIMESTAMP() LIMIT 1 FOR UPDATE");
        $q->execute([$worker]);
        $job = $q->fetchColumn() ? null : $db->query("SELECT j.id,p.name,p.code,p.brand
            FROM pdg_price_job j JOIN products p ON p.id=j.product_id
            WHERE j.status='pending' OR (j.status='running' AND j.lease_expires_at<=UTC_TIMESTAMP())
            ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED")->fetch();
        if ($job) {
            $lease = bin2hex(random_bytes(16));
            $db->prepare("UPDATE pdg_price_job SET status='running',assigned_to=?,
                lease_expires_at=UTC_TIMESTAMP()+INTERVAL 5 MINUTE WHERE id=?")->execute([$worker,$job['id']]);
            $db->prepare("INSERT INTO pdg_price_result (job_id,lease_key,started_at) VALUES (?,?,UTC_TIMESTAMP())
                ON DUPLICATE KEY UPDATE lease_key=?,started_at=UTC_TIMESTAMP()")->execute([$job['id'],$lease,$lease]);
            $job['lease'] = $lease;
        }
        $db->commit();
        pdg_answer(200,['job'=>$job ?: null]);
    }
    if (($body['action'] ?? '') !== 'finish') pdg_answer(422,['error'=>'invalid_action']);
    $q = $db->prepare("SELECT j.id,j.status,r.lease_key FROM pdg_price_job j JOIN pdg_price_result r ON r.job_id=j.id
        WHERE j.id=? AND j.assigned_to=? FOR UPDATE");
    $q->execute([(int)($body['job_id']??0),$worker]);
    $job=$q->fetch();
    if (!$job || !is_string($body['lease']??null) || !hash_equals($job['lease_key'],$body['lease'])) {
        pdg_answer(409,['error'=>'lease_changed']);
    }
    if ($job['status']==='running') {
        $error=isset($body['error']) ? mb_substr((string)$body['error'],0,500) : null;
        $candidates=array_slice(is_array($body['candidates']??null) ? $body['candidates'] : [],0,15);
        $insert=$db->prepare("INSERT IGNORE INTO pdg_price_offer
            (job_id,source_hash,merchant,source_url,price,currency,availability,match_status,evidence,found_by,reviewed_by,observed_at)
            VALUES (?,UNHEX(SHA2(?,256)),?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())");
        foreach ($candidates as $candidate) {
            $url=$candidate['source_url']??'';
            $price=$candidate['price']??null;
            $currency=$candidate['currency']??null;
            if (!is_string($url) || !str_starts_with($url,'https://') || strlen($url)>2048 ||
                !is_string($price) || !preg_match('/^[0-9]{1,10}(?:\.[0-9]{1,2})?$/D',$price) ||
                !in_array($currency,['EUR','BGN'],true)) continue;
            $stock=($candidate['availability']??'')==='in_stock' ? 'in_stock' : 'unknown';
            $confirmed=($candidate['confirmed']??false)===true;
            $insert->execute([$job['id'],$url,mb_substr((string)($candidate['domain']??''),0,190),$url,$price,
                $currency,$stock,$confirmed?'confirmed':'review',mb_substr((string)($candidate['evidence']??''),0,1000),
                $worker,$confirmed?($worker==='Асистент 1'?'Асистент 2':'Асистент 1'):null]);
        }
        $db->prepare("UPDATE pdg_price_result SET duration_seconds=GREATEST(1,TIMESTAMPDIFF(SECOND,started_at,UTC_TIMESTAMP())),
            candidates=?,error_text=? WHERE job_id=?")->execute([json_encode($candidates,JSON_THROW_ON_ERROR),$error,$job['id']]);
        $db->prepare("UPDATE pdg_price_job SET status=?,completed_at=UTC_TIMESTAMP(),lease_expires_at=NULL WHERE id=?")
            ->execute([$error===null?'done':'failed',$job['id']]);
    }
    $db->commit();
    pdg_answer(200,['ok'=>true]);
}

function price_overview(PDO $db, bool $historyReady): array {
    $out = ['run'=>null,'workers'=>[],'positions'=>[],'checked'=>[]];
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
    if ($out['run'] && price_ready($db,true)) {
        $checked = $db->prepare("SELECT j.product_id,j.status,
            COALESCE(JSON_LENGTH(CASE WHEN JSON_VALID(r.candidates) THEN r.candidates ELSE NULL END),0) AS candidates,
            EXISTS(SELECT 1 FROM pdg_price_offer o WHERE o.job_id=j.id AND o.currency=j.currency
                AND o.match_status='confirmed' AND o.availability='in_stock') AS comparable
            FROM pdg_price_job j LEFT JOIN pdg_price_result r ON r.job_id=j.id
            WHERE j.run_id=? AND j.status IN ('done','failed')
            ORDER BY j.completed_at DESC,j.id DESC");
        $checked->execute([$out['run']['id']]);
        $out['checked'] = $checked->fetchAll();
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
           SELECT job_id,currency,merchant,MIN(ROUND(price / 1.20,2)) AS price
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
    if (($_GET['view'] ?? '') === 'worker') price_worker();
    [$db] = pdg_admin_session();
    if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_GET['view'] ?? '') === 'start') price_start($db);
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        pdg_answer(405, ['error'=>'method_not_allowed']);
    }
    $pilotData = require __DIR__.'/price-monitor-pilot-data.php';
    $historyReady = price_ready($db);
    if (($_GET['view'] ?? '') === 'overview') {
        $overview = price_overview($db, $historyReady);
        $overview['active_products']=(int)$db->query('SELECT COUNT(*) FROM products WHERE active=1')->fetchColumn();
        $overview['seconds_per_item']=null;
        if ($historyReady && price_ready($db,true)) {
            $speed=$db->query("SELECT ROUND(AVG(duration_seconds)) FROM (
                SELECT duration_seconds FROM pdg_price_result WHERE duration_seconds IS NOT NULL
                ORDER BY job_id DESC LIMIT 50) recent")->fetchColumn();
            $overview['seconds_per_item']=$speed===null?null:(int)$speed;
        }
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
          found.price AS found_price, found.currency AS found_currency, found.match_status AS found_status,
          found.availability AS found_availability,
          (SELECT MIN(ROUND(o.price / 1.20,2)) FROM pdg_price_offer o
           WHERE o.job_id=j.id AND o.currency=j.currency
             AND o.match_status='confirmed' AND o.availability='in_stock') AS competitor_price
         FROM pdg_price_job j
         LEFT JOIN pdg_price_offer found ON found.id=(
           SELECT o.id FROM pdg_price_offer o
           WHERE o.job_id=j.id AND o.price>0 AND o.match_status<>'rejected'
           ORDER BY CASE WHEN o.currency='BGN' THEN o.price/1.95583 ELSE o.price END,o.id LIMIT 1
         )
         WHERE j.product_id=? AND j.status IN ('done','failed')
         ORDER BY j.completed_at DESC,j.id DESC LIMIT 90"
    );
    $historyQuery->execute([$id]);
    $history = array_reverse($historyQuery->fetchAll());
    $offers = [];
    $latest = null;
    if ($history) {
        $offerQuery = $db->prepare(
            'SELECT merchant,source_url,price,delivery,currency,availability,match_status,evidence,'
            .' found_by,reviewed_by,observed_at FROM pdg_price_offer WHERE price>0 AND match_status<>\'rejected\' AND job_id=('
            .' SELECT j.id FROM pdg_price_job j WHERE j.product_id=? AND j.status IN (\'done\',\'failed\')'
            .' AND EXISTS(SELECT 1 FROM pdg_price_offer o WHERE o.job_id=j.id AND o.price>0 AND o.match_status<>\'rejected\')'
            .' ORDER BY j.completed_at DESC,j.id DESC LIMIT 1) ORDER BY currency,price,id'
        );
        $offerQuery->execute([$id]);
        $offers = $offerQuery->fetchAll();
    }
    if (price_ready($db,true)) {
        $recent=$db->prepare("SELECT j.completed_at AS checked_at,r.candidates,r.error_text
            FROM pdg_price_job j JOIN pdg_price_result r ON r.job_id=j.id
            WHERE j.product_id=? AND j.status IN ('done','failed') ORDER BY j.id DESC LIMIT 1");
        $recent->execute([$id]);
        $latest=$recent->fetch() ?: null;
        if ($latest) $latest['candidates']=json_decode($latest['candidates']??'[]',true,32,JSON_THROW_ON_ERROR);
    }
    pdg_answer(200, ['product'=>$product,'history'=>$history,'offers'=>$offers,'pilot'=>$pilot,'latest'=>$latest]);
} catch (Throwable $error) {
    pdg_answer(503, ['error'=>'service_unavailable']);
}


