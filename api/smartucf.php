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

function smartucf_systems_refresh(PDO $db, array $settings, array $row): array
{
    if (!str_starts_with($row['bank_order_no'], $settings['ORDER_PREFIX'] ?? 'S')) {
        throw new RuntimeException('SmartUCF order belongs to a different environment');
    }
    $reply = smartucf_systems_post($settings, $settings['STATUS_URL'], ['orderNo'=>$row['bank_order_no']]);
    $code = (string)($reply['reqStatusCode'] ?? '');
    if (!preg_match('/^[0-9]{2}$/D', $code)) throw new RuntimeException('Invalid SmartUCF status');
    $message = mb_substr((string)($reply['reqStatusText'] ?? ''), 0, 100);
    $query = $db->prepare('UPDATE pdg_smartucf_applications SET status=?, message=? WHERE order_id=?');
    $query->execute([$code, $message, $row['order_id']]);
    return ['status'=>$code, 'message'=>$message];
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
    foreach ([SMARTUCF_SYSTEMS_SOLAR_CODE, SMARTUCF_SYSTEMS_ELECTRONICS_CODE] as $code) {
        smartucf_systems_terms($code);
        fwrite(STDOUT, "SmartUCF: coefficient check passed for " . $code . PHP_EOL);
    }
} catch (Throwable $error) {
    $message = $error instanceof RuntimeException ? $error->getMessage() : 'Invalid SmartUCF response or local runtime configuration';
    fwrite(STDERR, $message . PHP_EOL);
    exit(1);
}
