<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply(int $status, array $value): never {
    http_response_code($status);
    echo json_encode($value, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

function feedbackSchema(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS feedback_jobs (
        id TEXT PRIMARY KEY, topic TEXT NOT NULL, outcome TEXT NOT NULL, created INTEGER NOT NULL,
        voted INTEGER NOT NULL DEFAULT 0
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS feedback_totals (
        topic TEXT NOT NULL, outcome TEXT NOT NULL, helpful INTEGER NOT NULL DEFAULT 0,
        unhelpful INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (topic,outcome)
    )');
}

$op = $_GET['op'] ?? '';
if (in_array($op, ['submit', 'status'], true)) {
    header('Vary: Origin');
    if (($_SERVER['HTTP_ORIGIN'] ?? '') === 'https://pdgclima.bg') {
        header('Access-Control-Allow-Origin: https://pdgclima.bg');
        if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
            header('Access-Control-Allow-Methods: GET, POST');
            header('Access-Control-Allow-Headers: Content-Type');
            http_response_code(204);
            exit;
        }
    }
}

try {
    $private = getenv('PDG_CHAT_PRIVATE_DIR') ?: dirname(__DIR__, 2) . '/.pdg-site-chat';
    umask(0077);
    if (!is_dir($private) && !@mkdir($private, 0700) && !is_dir($private)) {
        throw new RuntimeException('Private chat directory unavailable');
    }
    $saltFile = $private . '/rate-salt';
    $saltHandle = fopen($saltFile, 'c+b');
    if ($saltHandle === false || !flock($saltHandle, LOCK_EX)) {
        throw new RuntimeException('Chat rate-limit storage unavailable');
    }
    $rateSalt = stream_get_contents($saltHandle);
    if (strlen($rateSalt) !== 32) {
        $rateSalt = random_bytes(32);
        rewind($saltHandle);
        if (fwrite($saltHandle, $rateSalt) !== 32) {
            throw new RuntimeException('Chat rate-limit storage write failed');
        }
        fflush($saltHandle);
    }
    flock($saltHandle, LOCK_UN);
    fclose($saltHandle);
    $db = new PDO('sqlite:' . $private . '/queue.sqlite');
    $db->exec('PRAGMA busy_timeout = 3500');
    $db->exec('CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, client TEXT NOT NULL, question TEXT NOT NULL,
        created INTEGER NOT NULL, lease INTEGER NOT NULL DEFAULT 0,
        answer TEXT
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS feedback_retries (
        parent_id TEXT PRIMARY KEY, revision_id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL
    )');
    // W550/Strata is the only supported public inference route.
    $db->exec('CREATE TABLE IF NOT EXISTS primary_route (
        id INTEGER PRIMARY KEY CHECK(id=1), last_seen INTEGER NOT NULL DEFAULT 0,
        cooldown_until INTEGER NOT NULL DEFAULT 0
    )');
    $db->exec('INSERT OR IGNORE INTO primary_route(id,last_seen,cooldown_until) VALUES(1,0,0)');
    $db->exec('CREATE TABLE IF NOT EXISTS worker_claims (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, model TEXT NOT NULL DEFAULT \'\'
    )');
    // Migration-safe retry state, independent of the existing jobs schema.
    $db->exec('CREATE TABLE IF NOT EXISTS job_attempts (
        id TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0,
        retry_at INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0
    )');
    $now = time();
    $method = $_SERVER['REQUEST_METHOD'];
    if ($method === 'GET' && $op === 'status') {
        $id = $_GET['id'] ?? '';
        if (!is_string($id) || !preg_match('/^[a-f0-9]{48}$/D', $id)) {
            reply(400, ['error' => 'Невалидна заявка.']);
        }
        $q = $db->prepare('SELECT j.rowid, j.created, j.lease, j.answer, c.model, COALESCE(a.attempts,0) AS attempts, COALESCE(a.failed,0) AS failed FROM jobs j LEFT JOIN worker_claims c ON c.id=j.id LEFT JOIN job_attempts a ON a.id=j.id WHERE j.id=?');
        $q->execute([$id]);
        $job = $q->fetch(PDO::FETCH_ASSOC);
        if (!$job || $job['created'] < $now - 3600) {
            reply(404, ['error' => 'Заявката е изтекла.']);
        }
        if ($job['answer'] !== null) {
            if ($job['model'] !== 'qwen4-35b-a3b-ud-q4_k_m') {
                reply(200, ['status'=>'failed','error'=>'AI помощникът временно не е достъпен. Опитайте отново след малко.']);
            }
            reply(200, ['status'=>'done','answer'=>$job['answer'],'model'=>$job['model']]);
        }
        if ((int)$job['failed'] === 1 || ((int)$job['attempts'] >= 2 && (int)$job['lease'] <= $now)) {
            reply(200, ['status'=>'failed','error'=>'AI помощникът временно не е достъпен. Опитайте отново след малко.']);
        }
        if ((int)$job['lease'] > $now) {
            reply(200, ['status'=>'pending','stage'=>'processing']);
        }
        $q = $db->prepare('SELECT count(*) FROM jobs j LEFT JOIN job_attempts a ON a.id=j.id WHERE j.answer IS NULL AND j.created>=?
            AND COALESCE(a.failed,0)=0 AND (COALESCE(a.attempts,0)<2 OR j.lease>?)
            AND (j.created < ? OR (j.created = ? AND j.rowid < ?))');
        $q->execute([$now-3600,$now,$job['created'],$job['created'],$job['rowid']]);
        reply(200, ['status'=>'pending','stage'=>'queued','ahead'=>(int)$q->fetchColumn()]);
    }

    if ($method !== 'POST' || !str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
        reply(405, ['error'=>'Неподдържана заявка.']);
    }
    $raw = file_get_contents('php://input', false, null, 0, 16385);
    if ($raw === false || strlen($raw) > 16384) {
        reply(413, ['error'=>'Заявката е твърде голяма.']);
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        reply(400, ['error'=>'Невалидни данни.']);
    }

    if ($op === 'submit') {
        $question = $body['question'] ?? null;
        if (!is_string($question) || trim($question) === '' || strlen($question) > 12000) {
            reply(400, ['error'=>'Въведете кратък въпрос.']);
        }
        $client = hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? '', $rateSalt);
        $db->exec('BEGIN IMMEDIATE');
        $db->exec('DELETE FROM jobs WHERE created < ' . ($now - 3600));
        $q = $db->prepare('SELECT count(*) FROM jobs WHERE client=? AND created>=?');
        $q->execute([$client,$now-60]);
        $rate = (int)$q->fetchColumn();
        $depth = (int)$db->query('SELECT count(*) FROM jobs j LEFT JOIN job_attempts a ON a.id=j.id WHERE j.answer IS NULL AND COALESCE(a.failed,0)=0 AND (COALESCE(a.attempts,0)<2 OR j.lease>' . $now . ')')->fetchColumn();
        if ($rate >= 6) {
            $db->exec('ROLLBACK');
            header('Retry-After: 60');
            reply(429, ['error'=>'Изпратихте няколко въпроса поред. Изчакайте до минута и продължете разговора.']);
        }
        if ($depth >= 24) {
            $db->exec('ROLLBACK');
            header('Retry-After: 10');
            reply(429, ['error'=>'Опашката е пълна. Опитайте отново след малко.']);
        }
        $id = bin2hex(random_bytes(24));
        $q = $db->prepare('INSERT INTO jobs(id,client,question,created) VALUES (?,?,?,?)');
        $q->execute([$id,$client,trim($question),$now]);
        $db->exec('COMMIT');
        reply(202, ['id'=>$id]);
    }

    if ($op === 'feedback') {
        $id = $body['id'] ?? null;
        $helpful = $body['helpful'] ?? null;
        $question = $body['question'] ?? null;
        if ($question !== null && (!is_string($question) || trim($question) === '' || strlen($question) > 12000)) {
            reply(400, ['error'=>'Въведете кратък въпрос за новия опит.']);
        }
        if (!is_string($id) || !preg_match('/^[a-f0-9]{48}$/D', $id) || !is_bool($helpful)) {
            reply(400, ['error'=>'Невалидна оценка.']);
        }
        feedbackSchema($db);
        $client = hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? '', $rateSalt);
        $db->exec('BEGIN IMMEDIATE');
        // Older workers returned answers without feedback metadata.
        $q = $db->prepare("INSERT OR IGNORE INTO feedback_jobs(id,topic,outcome,created)
            SELECT id,'general','general',created FROM jobs
            WHERE id=? AND client=? AND answer IS NOT NULL AND created>=?");
        $q->execute([$id,$client,$now-3600]);
        $q = $db->prepare('SELECT f.topic,f.outcome,f.voted FROM feedback_jobs f
            JOIN jobs j ON j.id=f.id JOIN worker_claims c ON c.id=j.id WHERE j.id=? AND j.client=? AND f.created>=? AND c.model=\'qwen4-35b-a3b-ud-q4_k_m\'');
        $q->execute([$id,$client,$now-3600]);
        $entry = $q->fetch(PDO::FETCH_ASSOC);
        if (!$entry) {
            $db->exec('ROLLBACK');
            reply(404, ['error'=>'Отговорът вече не може да бъде оценен.']);
        }
        $revisionId = null;
        if (!$helpful && $question !== null) {
            $q = $db->prepare('SELECT revision_id FROM feedback_retries WHERE parent_id=?');
            $q->execute([$id]);
            $revisionId = $q->fetchColumn() ?: null;
            if ($revisionId === null && !$entry['voted']) {
                $q = $db->prepare('SELECT count(*) FROM jobs WHERE client=? AND created>=?');
                $q->execute([$client,$now-60]);
                $rate = (int)$q->fetchColumn();
                $depth = (int)$db->query('SELECT count(*) FROM jobs j LEFT JOIN job_attempts a ON a.id=j.id WHERE j.answer IS NULL AND COALESCE(a.failed,0)=0 AND (COALESCE(a.attempts,0)<2 OR j.lease>' . $now . ')')->fetchColumn();
                if ($rate >= 6 || $depth >= 24) {
                    $db->exec('ROLLBACK');
                    header('Retry-After: 60');
                    reply(429, ['error'=>'Новият опит не може да започне веднага. Опитайте отново след малко.']);
                }
                $revisionId = bin2hex(random_bytes(24));
                $q = $db->prepare('INSERT INTO jobs(id,client,question,created) VALUES (?,?,?,?)');
                $q->execute([$revisionId,$client,trim($question),$now]);
                $q = $db->prepare('INSERT INTO feedback_retries(parent_id,revision_id,created) VALUES (?,?,?)');
                $q->execute([$id,$revisionId,$now]);
            }
        }
        if (!$entry['voted']) {
            $q = $db->prepare('UPDATE feedback_jobs SET voted=1 WHERE id=?');
            $q->execute([$id]);
            $q = $db->prepare('INSERT INTO feedback_totals(topic,outcome,helpful,unhelpful) VALUES (?,?,?,?)
                ON CONFLICT(topic,outcome) DO UPDATE SET helpful=helpful+excluded.helpful,
                unhelpful=unhelpful+excluded.unhelpful');
            $q->execute([$entry['topic'],$entry['outcome'],$helpful?1:0,$helpful?0:1]);
        }
        $db->exec('COMMIT');
        reply(200, ['ok'=>true,'revision_id'=>$revisionId]);
    }

    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!str_starts_with($authorization, 'Bearer ')) {
        reply(401, ['error'=>'Unauthorized']);
    }
    $presented = hash('sha256', substr($authorization, 7));
    $primaryWorker = hash_equals('f9a366ca8b7961307ee2c68de5463bd264e70b598adf7a2f47ae0b5db6dc9d0c', $presented);
    $legacyWorker = hash_equals('c7726e7eeeef36933ea3ce36485d022b9d35b4bd95bac6b0172b9c8fb3d6e086', $presented);
    if (!$primaryWorker && !$legacyWorker) {
        reply(401, ['error'=>'Unauthorized']);
    }
    // Retired consumers may poll quietly but cannot claim or finish.
    if (!$primaryWorker) {
        if ($op === 'claim') reply(200, ['job'=>null]);
        reply(403, ['error'=>'Retired worker']);
    }
    $owner = 'w550';

    // Authenticated, expiring primary pause for a planned GPU maintenance window.
    // Requests remain queued safely until maintenance ends.
    if ($op === 'maintenance' && $primaryWorker) {
        $duration = $body['seconds'] ?? null;
        if (!is_int($duration) || $duration < 0 || $duration > 900) {
            reply(400, ['error'=>'Invalid maintenance duration']);
        }
        $db->exec('BEGIN IMMEDIATE');
        $q = $db->prepare('UPDATE primary_route SET cooldown_until=? WHERE id=1');
        $q->execute([$duration === 0 ? 0 : $now+$duration]);
        $db->exec('COMMIT');
        reply(200, ['ok'=>true,'paused_seconds'=>$duration]);
    }

    if ($op === 'claim') {
        $db->exec('BEGIN IMMEDIATE');
        if ($primaryWorker) {
            $q = $db->prepare('UPDATE primary_route SET last_seen=? WHERE id=1');
            $q->execute([$now]);
        }
        $route = $db->query('SELECT cooldown_until FROM primary_route WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        if ((int)$route['cooldown_until'] > $now) {
            $db->exec('COMMIT');
            reply(200, ['job'=>null]);
        }
        $db->exec('DELETE FROM jobs WHERE created < ' . ($now - 3600));
        $db->exec('DELETE FROM feedback_retries WHERE created < ' . ($now - 3600));
        $db->exec('DELETE FROM worker_claims WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.id=worker_claims.id)');
        $db->exec('DELETE FROM job_attempts WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.id=job_attempts.id)');
        // Only one public claim may actively use the primary route.
        $q = $db->prepare("SELECT 1 FROM jobs j JOIN worker_claims c ON c.id=j.id
            WHERE j.answer IS NULL AND j.lease>? AND c.owner='w550' LIMIT 1");
        $q->execute([$now]);
        if ($q->fetchColumn()) {
            $db->exec('COMMIT');
            reply(200, ['job'=>null]);
        }
        // A second expired claim is terminal; never loop forever.
        $q = $db->prepare('UPDATE job_attempts SET failed=1 WHERE attempts>=2 AND failed=0
            AND EXISTS (SELECT 1 FROM jobs j WHERE j.id=job_attempts.id AND j.answer IS NULL AND j.lease<=?)');
        $q->execute([$now]);
        $db->exec("UPDATE jobs SET question='' WHERE answer IS NULL AND EXISTS (SELECT 1 FROM job_attempts a WHERE a.id=jobs.id AND a.failed=1)");
        $q = $db->prepare('SELECT j.id, j.question, prior.answer AS prior_answer
            FROM jobs j LEFT JOIN feedback_retries r ON r.revision_id=j.id
            LEFT JOIN jobs prior ON prior.id=r.parent_id AND prior.client=j.client
            LEFT JOIN job_attempts a ON a.id=j.id
            WHERE j.answer IS NULL AND j.lease<=? AND j.created>=?
              AND COALESCE(a.failed,0)=0 AND COALESCE(a.attempts,0)<2 AND COALESCE(a.retry_at,0)<=CAST(? AS INTEGER)
            ORDER BY j.created,j.rowid LIMIT 1');
        $q->execute([$now,$now-3600,$now]);
        $job = $q->fetch(PDO::FETCH_ASSOC);
        if ($job) {
            $q = $db->prepare('UPDATE jobs SET lease=? WHERE id=?');
            $q->execute([$now+240,$job['id']]);
            $q = $db->prepare("INSERT INTO worker_claims(id,owner,model) VALUES(?,?,'')
                ON CONFLICT(id) DO UPDATE SET owner=excluded.owner, model=''");
            $q->execute([$job['id'],$owner]);
            $q = $db->prepare('INSERT INTO job_attempts(id,attempts,retry_at,failed) VALUES(?,1,0,0)
                ON CONFLICT(id) DO UPDATE SET attempts=attempts+1,retry_at=0');
            $q->execute([$job['id']]);
        }
        $db->exec('COMMIT');
        if ($job) {
            feedbackSchema($db);
            $job['feedback'] = $db->query('SELECT topic, outcome, helpful, unhelpful
                FROM feedback_totals ORDER BY helpful + unhelpful DESC LIMIT 40')->fetchAll(PDO::FETCH_ASSOC);
        }
        reply(200, ['job'=>$job ?: null]);
    }

    // A failed inference may be retried once by the same supported route.
    // Backoff is per job; maintenance and other clients are unaffected.
    if ($op === 'release' && $primaryWorker) {
        $id = $body['id'] ?? null;
        if (!is_string($id) || !preg_match('/^[a-f0-9]{48}$/D', $id)) {
            reply(400, ['error'=>'Invalid claim']);
        }
        $db->exec('BEGIN IMMEDIATE');
        $q = $db->prepare("UPDATE jobs SET lease=0 WHERE id=? AND answer IS NULL AND lease>?
            AND EXISTS (SELECT 1 FROM worker_claims c WHERE c.id=jobs.id AND c.owner='w550')");
        $q->execute([$id,$now]);
        if ($q->rowCount() === 1) {
            // A claim acquired by the pre-upgrade worker also counts as attempt 1.
            $q = $db->prepare('INSERT OR IGNORE INTO job_attempts(id,attempts) VALUES(?,1)');
            $q->execute([$id]);
            $q = $db->prepare('UPDATE job_attempts SET retry_at=?, failed=CASE WHEN attempts>=2 THEN 1 ELSE 0 END WHERE id=?');
            $q->execute([$now+5,$id]);
            $q = $db->prepare("UPDATE jobs SET question='' WHERE id=? AND EXISTS (SELECT 1 FROM job_attempts a WHERE a.id=jobs.id AND a.failed=1)");
            $q->execute([$id]);
            $q = $db->prepare('DELETE FROM worker_claims WHERE id=?');
            $q->execute([$id]);
            $q = $db->prepare('UPDATE primary_route SET last_seen=? WHERE id=1');
            $q->execute([$now]);
        }
        $db->exec('COMMIT');
        reply(200,['ok'=>true]);
    }

    if ($op === 'finish') {
        $id = $body['id'] ?? null;
        $answer = $body['answer'] ?? null;
        if (!is_string($id) || !is_string($answer) || trim($answer) === '' || strlen($answer) > 6000) {
            reply(400, ['error'=>'Invalid result']);
        }
        // A retired or omitted model identity is never a successful answer.
        $servingModel = $body['model'] ?? null;
        if ($servingModel !== 'qwen4-35b-a3b-ud-q4_k_m') {
            reply(400, ['error'=>'Invalid serving model']);
        }
        $topic = $body['topic'] ?? null;
        $outcome = $body['outcome'] ?? null;
        if (!is_string($topic) || !preg_match('/^[a-z_]{1,32}$/D', $topic)
            || !in_array($outcome,['sourced','needs_evidence','clarification','catalog','general'],true)) {
            $topic = 'general';
            $outcome = 'general';
        }
        feedbackSchema($db);
        $db->exec('BEGIN IMMEDIATE');
        $db->exec('DELETE FROM feedback_jobs WHERE created < ' . ($now - 3600));
        // Complete only an active primary lease; expired/terminal jobs cannot finish.
        $q = $db->prepare("UPDATE jobs SET answer=?, question=? WHERE id=? AND answer IS NULL AND lease>?
            AND EXISTS (SELECT 1 FROM worker_claims c WHERE c.id=jobs.id AND c.owner='w550')
            AND NOT EXISTS (SELECT 1 FROM job_attempts a WHERE a.id=jobs.id AND a.failed=1)");
        $q->execute([$answer,'',$id,$now]);
        $accepted = $q->rowCount() === 1;
        if ($accepted) {
            if ($primaryWorker) {
                $q = $db->prepare('UPDATE worker_claims SET model=? WHERE id=? AND owner=?');
                $q->execute([$servingModel,$id,$owner]);
                $q = $db->prepare('UPDATE primary_route SET last_seen=? WHERE id=1');
                $q->execute([$now]);
            }
            $q = $db->prepare('INSERT INTO feedback_jobs(id,topic,outcome,created) VALUES (?,?,?,?)');
            $q->execute([$id,$topic,$outcome,$now]);
        }
        $db->exec('COMMIT');
        reply(200, ['ok'=>true,'accepted'=>$accepted]);
    }

    reply(404, ['error'=>'Unknown operation']);
} catch (Throwable $error) {
    error_log('PDG site chat: ' . $error->getMessage());
    reply(503, ['error'=>'Помощникът временно не е достъпен.']);
}
