<?php
declare(strict_types=1);

// Online product codes from the PDG Systems UniCredit mapping (sheet "Мапинг", E2:E3).
const SMARTUCF_TEST_API = 'https://onlinetest.ucfin.bg/suos/api/otp/';
const SMARTUCF_TEST_FORM = 'https://onlinetest.ucfin.bg/sucf-online/Request/Create';

const SMARTUCF_SYSTEMS_SOLAR_CODE = 'POS SCE COM3';
const SMARTUCF_SYSTEMS_ELECTRONICS_CODE = 'POS ETR COM3';

function smartucf_systems_product_code(string $category): string
{
    $category = trim($category);
    if (in_array($category, [
        'Фотоволтаични панели', 'Фотоволтаични системи', 'Соларни системи', 'Слънчеви колектори',
        'Инвертори', 'Хибридни инвертори', 'Мрежови инвертори', 'Соларни инвертори',
    ], true) || preg_match('/^(?:фотоволтаични|соларни) системи(?:\\s*\\/|$)/iu', $category)) {
        return SMARTUCF_SYSTEMS_SOLAR_CODE;
    }
    return SMARTUCF_SYSTEMS_ELECTRONICS_CODE;
}

function smartucf_systems_order_code(array $categories): ?string
{
    if ($categories === []) {
        return null;
    }
    foreach ($categories as $category) {
        if (smartucf_systems_product_code($category) === SMARTUCF_SYSTEMS_SOLAR_CODE) {
            return SMARTUCF_SYSTEMS_SOLAR_CODE;
        }
    }
    return SMARTUCF_SYSTEMS_ELECTRONICS_CODE;
}

function smartucf_systems_sandbox_enabled(): bool
{
    return getenv('SMARTUCF_SYSTEMS_ENABLED') === 'true' &&
        getenv('SMARTUCF_SYSTEMS_MODE') === 'sandbox-json';
}

function smartucf_systems_config(string $name): string
{
    $env = getenv($name);
    if ($env !== false) return $env;
    static $private = null;
    if ($private === null) {
        $path = dirname(__DIR__, 2).'/pdg-smartucf-systems.ini';
        $private = is_readable($path) ? (@parse_ini_file($path, false, INI_SCANNER_RAW) ?: []) : [];
        if (($private['SMARTUCF_SYSTEMS_MODE'] ?? '') !== 'production-json') $private = [];
    }
    return is_string($private[$name] ?? null) ? $private[$name] : '';
}

function smartucf_systems_production_enabled(): bool
{
    return smartucf_systems_config('SMARTUCF_SYSTEMS_ENABLED') === 'true'
        && smartucf_systems_config('SMARTUCF_SYSTEMS_MODE') === 'production-json';
}

function smartucf_systems_production_settings(): array
{
    $prefix = 'SMARTUCF_SYSTEMS_PRODUCTION_';
    $urls = [];
    foreach (['COEFF_URL', 'START_URL', 'STATUS_URL', 'INVOICE_URL', 'REDIRECT_URL'] as $name) {
        $url = (string)smartucf_systems_config($prefix.$name);
        $parts = parse_url($url);
        if (!filter_var($url, FILTER_VALIDATE_URL) || ($parts['scheme'] ?? '') !== 'https'
            || empty($parts['host'])
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['fragment'])
            || preg_match('/test|sandbox|staging/i', $parts['host'])) {
            throw new RuntimeException('Invalid or missing production setting '.$prefix.$name);
        }
        $urls[$name] = $url;
    }
    $settings = smartucf_systems_test_settings((string)smartucf_systems_config($prefix.'USER'), (string)smartucf_systems_config($prefix.'PASS'),
        $urls['COEFF_URL'], $prefix);
    $field = smartucf_systems_config($prefix.'POST_FIELD') ?: 'suosId';
    if (!preg_match('/^[A-Za-z][A-Za-z0-9_]{0,59}$/D', $field)) {
        throw new RuntimeException('Invalid production SmartUCF POST field');
    }
    return $settings + $urls + ['POST_FIELD'=>$field, 'ORDER_PREFIX'=>'P'];
}

function smartucf_systems_preview_enabled(): bool
{
    if (smartucf_systems_config('SMARTUCF_SYSTEMS_PREVIEW') !== 'true') return false;
    if (smartucf_systems_sandbox_enabled()) return true;
    if (!smartucf_systems_production_enabled()) return false;
    try { smartucf_systems_production_settings(); return true; }
    catch (Throwable $e) { return false; }
}

function smartucf_systems_application_settings(): ?array
{
    if (!smartucf_systems_preview_enabled() || smartucf_systems_config('SMARTUCF_SYSTEMS_APPLICATIONS') !== 'true') return null;
    if (smartucf_systems_production_enabled()) return smartucf_systems_production_settings();
    $settings = smartucf_systems_settings();
    if (!isset($settings['CERT_PATH'])) return null;
    $endpoints = [
        'START_URL'=>SMARTUCF_TEST_API.'sucfOnlineSessionStart',
        'STATUS_URL'=>SMARTUCF_TEST_API.'getOrderStatus',
        'INVOICE_URL'=>SMARTUCF_TEST_API.'sendInvoice',
        'REDIRECT_URL'=>SMARTUCF_TEST_FORM,
    ];
    foreach ($endpoints as $name => $default) {
        $url = smartucf_systems_config('SMARTUCF_SYSTEMS_'.$name) ?: $default;
        $parts = parse_url($url);
        if (!filter_var($url, FILTER_VALIDATE_URL) || ($parts['scheme'] ?? '') !== 'https' ||
            empty($parts['host']) || isset($parts['pass']) ||
            isset($parts['user']) || isset($parts['fragment'])) {
            throw new RuntimeException('Invalid SmartUCF application URL');
        }
        $settings[$name] = $url;
    }
    $field = smartucf_systems_config('SMARTUCF_SYSTEMS_POST_FIELD') ?: 'suosId';
    if (!preg_match('/^[A-Za-z][A-Za-z0-9_]{0,59}$/D', $field)) {
        throw new RuntimeException('Invalid SmartUCF POST field');
    }
    $settings['POST_FIELD'] = $field;
    return $settings;
}

function smartucf_systems_applications_enabled(): bool
{
    try { return smartucf_systems_application_settings() !== null; }
    catch (Throwable $e) { return false; }
}

function smartucf_systems_session(array $settings, array $payload): array
{
    $reply = smartucf_systems_post($settings, $settings['START_URL'], $payload);
    $sessionId = $reply['sucfOnlineSessionID'] ?? null;
    if (!is_string($sessionId) || trim($sessionId) === '' || strlen($sessionId) > 200) {
        throw new RuntimeException('Invalid SmartUCF session');
    }
    return ['action'=>$settings['REDIRECT_URL'], 'fields'=>[[$settings['POST_FIELD'], $sessionId]]];
}

// Integration Guide v1.00, section 3.3: activation (65) is NOT settlement.
const SMARTUCF_STATUS_LABELS = [
    '01'=>'Невалидирана', '05'=>'Регистрирана', '10'=>'Въвежда се', '15'=>'Въвеждат се лични данни',
    '20'=>'Въвежда се', '30'=>'Потвърдени данни', '35'=>'Очаква подаване', '40'=>'Подадена',
    '44'=>'Чака обработка', '45'=>'В оценка', '50'=>'Кредитът е одобрен · очаква договор',
    '55'=>'Клиентът е потвърдил договора', '60'=>'Сключен договор · очаква фактура',
    '65'=>'Активиран договор · не е потвърдено плащане', '70'=>'Отхвърлена', '75'=>'Прекратена',
    '80'=>'Изтекла', '85'=>'Отказан кредит', '90'=>'Грешка в данните', '91'=>'Отказана от клиента',
    '92'=>'Заявка за отказ от клиента', '93'=>'Отказана от търговеца',
];
const SMARTUCF_NOTICE_CODES = ['50','55','60','65','70','75','80','85','90','91','92','93'];

function smartucf_systems_status_settings(): ?array
{
    // Monitoring existing applications must not depend on enabling the public calculator.
    if (smartucf_systems_production_enabled()) return smartucf_systems_production_settings();
    if (!smartucf_systems_sandbox_enabled()) return null;
    $settings = smartucf_systems_settings();
    if (!isset($settings['CERT_PATH'])) return null;
    $settings['STATUS_URL'] = smartucf_systems_config('SMARTUCF_SYSTEMS_STATUS_URL') ?: SMARTUCF_TEST_API.'getOrderStatus';
    return $settings;
}

function smartucf_systems_sync_schema(PDO $db): void
{
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_smartucf_sync (
        order_id BIGINT UNSIGNED PRIMARY KEY, attempted DATETIME NOT NULL,
        checked DATETIME NULL, error VARCHAR(32) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_smartucf_notices (
        order_id BIGINT UNSIGNED NOT NULL, bank_status CHAR(2) NOT NULL,
        created DATETIME NOT NULL, attempted DATETIME NULL,
        state VARCHAR(16) NOT NULL DEFAULT 'pending', PRIMARY KEY(order_id,bank_status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function smartucf_systems_notice_payload(array $row): array
{
    $label = SMARTUCF_STATUS_LABELS[$row['bank_status']];
    return [
        'UniCredit · '.$label.' · PDG Systems',
        "Поръчка № ".$row['order_number']."\nБанкова заявка № ".$row['bank_order_no'].
        "\nСтатус: ".$label."\nОдобрението и активирането не потвърждават плащане. Проверете договора преди изпращане.".
        "\nАдминистрация: https://pdgsystems.bg/admin-orders.html?order_id=".(int)$row['order_id'],
    ];
}

function smartucf_systems_flush_notices(PDO $db): void
{
    $rows = $db->query("SELECT n.order_id,n.bank_status,o.order_number,a.bank_order_no
      FROM pdg_smartucf_notices n JOIN pdg_orders o ON o.id=n.order_id
      JOIN pdg_smartucf_applications a ON a.order_id=n.order_id
      WHERE n.state='pending' AND a.bank_order_no LIKE 'P%'
        AND (n.attempted IS NULL OR n.attempted<=UTC_TIMESTAMP()-INTERVAL 5 MINUTE)
      ORDER BY n.created LIMIT 10")->fetchAll();
    foreach ($rows as $row) {
        // Claim before mail: an interrupted/ambiguous send remains visible for review,
        // never silently retried because PHP mail has no provider idempotency key.
        $q = $db->prepare("UPDATE pdg_smartucf_notices SET state='sending',attempted=UTC_TIMESTAMP()
          WHERE order_id=? AND bank_status=? AND state='pending'");
        $q->execute([$row['order_id'],$row['bank_status']]);
        if (!$q->rowCount()) continue;
        [$subject,$body] = smartucf_systems_notice_payload($row);
        $sent = @mail('pdg2019@abv.bg', '=?UTF-8?B?'.base64_encode($subject).'?=', $body,
            ['From'=>'no-reply@pdgsystems.bg','Content-Type'=>'text/plain; charset=UTF-8']);
        $q = $db->prepare("UPDATE pdg_smartucf_notices SET state=? WHERE order_id=? AND bank_status=? AND state='sending'");
        $q->execute([$sent?'sent':'pending',$row['order_id'],$row['bank_status']]);
    }
}

function smartucf_systems_refresh(PDO $db, array $settings, array $row, ?callable $readStatus = null, bool $sendNotices = true): array
{
    if (!str_starts_with($row['bank_order_no'], $settings['ORDER_PREFIX'] ?? 'S')) {
        throw new RuntimeException('SmartUCF order belongs to a different environment');
    }
    smartucf_systems_sync_schema($db);
    $lock = 'pdg_smartucf_status_'.(int)$row['order_id'];
    $q = $db->prepare('SELECT GET_LOCK(?, 0)');
    $q->execute([$lock]);
    if ((int)$q->fetchColumn() !== 1) throw new RuntimeException('SmartUCF check already in progress');
    try {
        $q = $db->prepare("INSERT INTO pdg_smartucf_sync(order_id,attempted) VALUES (?,UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE attempted=UTC_TIMESTAMP()");
        $q->execute([$row['order_id']]);
        try {
            $reply = ($readStatus ?? 'smartucf_systems_post')($settings, $settings['STATUS_URL'], ['orderNo'=>$row['bank_order_no']]);
            $code = str_pad((string)($reply['reqStatusCode'] ?? ''),2,'0',STR_PAD_LEFT);
            if (!array_key_exists($code, SMARTUCF_STATUS_LABELS)) throw new RuntimeException('Invalid SmartUCF status');
            $message = mb_substr((string)(($reply['reqStatusText'] ?? '') ?: SMARTUCF_STATUS_LABELS[$code]), 0, 100);
            $db->beginTransaction();
            $q = $db->prepare('UPDATE pdg_smartucf_applications SET status=?, message=? WHERE order_id=?');
            $q->execute([$code, $message, $row['order_id']]);
            $q = $db->prepare("UPDATE pdg_smartucf_sync SET checked=UTC_TIMESTAMP(),error='' WHERE order_id=?");
            $q->execute([$row['order_id']]);
            if (($settings['ORDER_PREFIX'] ?? 'S') === 'P' && in_array($code, SMARTUCF_NOTICE_CODES, true)) {
                $q = $db->prepare("INSERT IGNORE INTO pdg_smartucf_notices(order_id,bank_status,created) VALUES (?,?,UTC_TIMESTAMP())");
                $q->execute([$row['order_id'],$code]);
            }
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            $q = $db->prepare("UPDATE pdg_smartucf_sync SET error='bank_unavailable' WHERE order_id=?");
            $q->execute([$row['order_id']]);
            throw $e;
        }
    } finally {
        $q = $db->prepare('SELECT RELEASE_LOCK(?)');
        $q->execute([$lock]);
    }
    if ($sendNotices && ($settings['ORDER_PREFIX'] ?? 'S') === 'P') smartucf_systems_flush_notices($db);
    $q = $db->prepare("SELECT a.status,a.message,s.checked AS last_checked,s.error AS sync_error,n.state AS notification_state
        FROM pdg_smartucf_applications a LEFT JOIN pdg_smartucf_sync s ON s.order_id=a.order_id
        LEFT JOIN pdg_smartucf_notices n ON n.order_id=a.order_id AND n.bank_status=a.status WHERE a.order_id=?");
    $q->execute([$row['order_id']]);
    return $q->fetch(PDO::FETCH_ASSOC);
}

function smartucf_systems_sync(PDO $db, int $limit = 2): array
{
    smartucf_systems_sync_schema($db);
    $settings = smartucf_systems_status_settings();
    if (!$settings) return ['enabled'=>false,'checked'=>0,'failed'=>0];
    $locked = (int)$db->query("SELECT GET_LOCK('pdg_smartucf_sync',0)")->fetchColumn();
    if (!$locked) return ['enabled'=>true,'busy'=>true,'checked'=>0,'failed'=>0];
    $result = ['enabled'=>true,'checked'=>0,'failed'=>0];
    try {
        $q = $db->prepare("SELECT a.* FROM pdg_smartucf_applications a LEFT JOIN pdg_smartucf_sync s ON s.order_id=a.order_id
          WHERE LEFT(a.bank_order_no,1)=? AND (s.attempted IS NULL OR s.attempted<=UTC_TIMESTAMP()-INTERVAL 2 MINUTE)
          AND (s.checked IS NULL OR a.status NOT IN ('01','65','70','75','80','85','90','91','93'))
          ORDER BY COALESCE(s.attempted,'1970-01-01'),a.order_id LIMIT ".max(1,min(10,$limit)));
        $q->execute([$settings['ORDER_PREFIX'] ?? 'S']);
        foreach ($q->fetchAll() as $row) {
            try { smartucf_systems_refresh($db,$settings,$row); $result['checked']++; }
            catch (Throwable $e) { $result['failed']++; }
        }
        if (($settings['ORDER_PREFIX'] ?? 'S') === 'P') smartucf_systems_flush_notices($db);
        return $result;
    } finally { $db->query("SELECT RELEASE_LOCK('pdg_smartucf_sync')"); }
}

function smartucf_systems_payload(array $quote, int $months, float $coefficient, string $code): array
{
    $items = [];
    $net = 0;
    $gross = 0;
    foreach ($quote['items'] as $item) {
        $net += $item['line_cents'];
        $next = $net + intdiv($net * 20 + 50, 100);
        $quantity = $item['quantity'];
        $unit = intdiv($next - $gross, $quantity);
        $extra = ($next - $gross) % $quantity;
        $line = ['name'=>mb_substr($item['name'], 0, 100), 'code'=>mb_substr($item['code'], 0, 50)];
        foreach ([[$quantity - $extra, $unit], [$extra, $unit + 1]] as [$count, $price]) {
            if ($count) $items[] = $line + ['count'=>$count, 'singlePrice'=>smartucf_systems_money($price)];
        }
        $gross = $next;
    }
    $monthly = round($gross * $coefficient);
    if ($gross !== $quote['total_cents'] || $monthly <= 0 || $monthly > PHP_INT_MAX) {
        throw new InvalidArgumentException('invalid_financing_total');
    }
    return ['orderNo'=>(smartucf_systems_production_enabled() ? 'P' : 'S').bin2hex(random_bytes(9)), 'onlineProductCode'=>$code,
        'totalPrice'=>smartucf_systems_money($gross), 'initialPayment'=>'0.00',
        'installmentCount'=>$months, 'monthlyPayment'=>smartucf_systems_money((int)$monthly), 'items'=>$items];
}

function smartucf_systems_money(int $cents): string
{
    return intdiv($cents, 100).'.'.str_pad((string)($cents % 100), 2, '0', STR_PAD_LEFT);
}

function smartucf_systems_settings(): array
{
    if (smartucf_systems_production_enabled()) return smartucf_systems_production_settings();
    if (!smartucf_systems_sandbox_enabled()) {
        throw new RuntimeException('SmartUCF Systems sandbox is disabled');
    }
    return smartucf_systems_test_settings(
        (string)smartucf_systems_config('SMARTUCF_SYSTEMS_USER'),
        (string)smartucf_systems_config('SMARTUCF_SYSTEMS_PASS'),
        smartucf_systems_config('SMARTUCF_SYSTEMS_COEFF_URL') ?: SMARTUCF_TEST_API.'getCoeff'
    );
}

function smartucf_systems_test_settings(string $user, string $pass, string $url = SMARTUCF_TEST_API.'getCoeff',
    string $prefix = 'SMARTUCF_SYSTEMS_'): array
{
    if (trim($user) === '' || $pass === '' || strlen($user) > 160 || strlen($pass) > 200) {
        throw new InvalidArgumentException('Missing or invalid SUOS credentials');
    }
    $cert = smartucf_systems_config($prefix.'CERT_PATH') ?: '';
    $key = smartucf_systems_config($prefix.'KEY_PATH') ?: '';
    if ($prefix === 'SMARTUCF_SYSTEMS_' && $cert === '' && $key === '' && smartucf_systems_config('SMARTUCF_SYSTEMS_TEST_WITHOUT_CLIENT_CERT') === 'true'
        && $url === SMARTUCF_TEST_API.'getCoeff') {
        return ['USER'=>$user, 'PASS'=>$pass, 'COEFF_URL'=>$url];
    }
    if ($cert === '' || $key === '' || !is_readable($cert) || !is_readable($key)) {
        throw new RuntimeException('SmartUCF client certificate or key is missing');
    }
    return ['USER'=>$user, 'PASS'=>$pass, 'COEFF_URL'=>$url, 'CERT_PATH'=>$cert, 'KEY_PATH'=>$key,
        'KEY_PASSPHRASE'=>smartucf_systems_config($prefix.'KEY_PASSPHRASE') ?: ''];
}

function smartucf_systems_post(array $settings, string $endpoint, array $fields): array
{
    $url = parse_url($endpoint);
    if (!$url || ($url['scheme'] ?? '') !== 'https' || empty($url['host']) ||
        isset($url['user']) || isset($url['pass']) || isset($url['fragment'])) {
        throw new RuntimeException('Invalid SmartUCF HTTPS endpoint');
    }
    if (!isset($settings['CERT_PATH']) && $endpoint !== SMARTUCF_TEST_API.'getCoeff') {
        throw new RuntimeException('Client certificate required for this operation');
    }
    $curl = curl_init($endpoint);
    if ($curl === false) {
        throw new RuntimeException('Could not initialize SmartUCF transport');
    }
    $response = '';
    $fields['user'] = $settings['USER'];
    $fields['pass'] = $settings['PASS'];
    try {
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($fields, JSON_THROW_ON_ERROR),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_WRITEFUNCTION => static function ($handle, string $bytes) use (&$response): int {
                if (strlen($response) + strlen($bytes) > 262144) {
                    return 0;
                }
                $response .= $bytes;
                return strlen($bytes);
            },
        ]);
        if (isset($settings['CERT_PATH'])) {
            curl_setopt_array($curl, [CURLOPT_SSLCERT=>$settings['CERT_PATH'], CURLOPT_SSLKEY=>$settings['KEY_PATH'],
                CURLOPT_KEYPASSWD=>$settings['KEY_PASSPHRASE']]);
        }
        if (curl_exec($curl) === false) {
            throw new RuntimeException('SmartUCF connection failed, cURL code ' . curl_errno($curl));
        }
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($status < 200 || $status >= 300) {
            throw new RuntimeException('SmartUCF returned HTTP ' . $status);
        }
        $reply = json_decode($response, true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($reply) || !in_array($reply['errorCode'] ?? '', ['', 0, '0'], true)) {
            throw new RuntimeException('SmartUCF rejected the request');
        }
        return $reply;
    } finally {
        curl_close($curl);
    }
}

function smartucf_systems_terms(string $code, ?array $settings = null): array
{
    $settings ??= smartucf_systems_settings();
    $reply = smartucf_systems_post($settings, $settings['COEFF_URL'], ['onlineProductCode'=>$code]);
    $terms = [];
    foreach (is_array($reply['coeffList'] ?? null) ? $reply['coeffList'] : [] as $row) {
        $months = filter_var($row['installmentCount'] ?? null, FILTER_VALIDATE_INT);
        $coeff = $row['coeff'] ?? null;
        if (($row['onlineProductCode'] ?? null) !== $code || $months === false || $months < 1 ||
            $months > 999 || !is_numeric($coeff) || !is_finite((float)$coeff) || (float)$coeff <= 0 ||
            isset($terms[$months])) {
            throw new RuntimeException('Invalid SmartUCF coefficient table');
        }
        $terms[$months] = ['months'=>$months, 'coefficient'=>(float)$coeff];
    }
    if (!$terms) throw new RuntimeException('Missing SmartUCF coefficients');
    ksort($terms, SORT_NUMERIC);
    return array_values($terms);
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) {
    return;
}
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
try {
    if (($argv[1] ?? '') === '--sync') {
        require_once __DIR__.'/shop-common.php';
        $db = shop_db();
        $db->exec(file_get_contents(dirname(__DIR__).'/database/orders-schema.sql'));
        $result = smartucf_systems_sync($db, 10);
        fwrite(STDOUT, json_encode($result, JSON_THROW_ON_ERROR).PHP_EOL);
        exit($result['enabled'] && !$result['failed'] ? 0 : 1);
    }
    foreach ([SMARTUCF_SYSTEMS_SOLAR_CODE, SMARTUCF_SYSTEMS_ELECTRONICS_CODE] as $code) {
        smartucf_systems_terms($code);
        fwrite(STDOUT, "SmartUCF: coefficient check passed for " . $code . PHP_EOL);
    }
} catch (Throwable $error) {
    $message = $error instanceof RuntimeException ? $error->getMessage() : 'Invalid SmartUCF response or local runtime configuration';
    fwrite(STDERR, $message . PHP_EOL);
    exit(1);
}
