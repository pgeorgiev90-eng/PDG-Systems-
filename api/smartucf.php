<?php
declare(strict_types=1);

// Online product codes from the PDG Systems UniCredit mapping (sheet "Мапинг", E2:E3).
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

function smartucf_systems_preview_enabled(): bool
{
    return smartucf_systems_sandbox_enabled() && getenv('SMARTUCF_SYSTEMS_PREVIEW') === 'true';
}

function smartucf_systems_settings(): array
{
    $keys = ['COEFF_URL', 'CERT_PATH', 'KEY_PATH', 'USER', 'PASS'];
    if (!smartucf_systems_sandbox_enabled()) {
        throw new RuntimeException('SmartUCF Systems sandbox is disabled');
    }
    $settings = [];
    foreach ($keys as $key) {
        $value = getenv('SMARTUCF_SYSTEMS_' . $key);
        if ($value === false || $value === '') {
            throw new RuntimeException('Missing SmartUCF setting: ' . $key);
        }
        $settings[$key] = $value;
    }
    $settings['KEY_PASSPHRASE'] = getenv('SMARTUCF_SYSTEMS_KEY_PASSPHRASE') ?: '';
    return $settings;
}

function smartucf_systems_post(array $settings, string $endpoint, array $fields): array
{
    $url = parse_url($endpoint);
    if (!$url || ($url['scheme'] ?? '') !== 'https' || empty($url['host']) ||
        isset($url['user']) || isset($url['pass']) || isset($url['fragment'])) {
        throw new RuntimeException('Invalid SmartUCF HTTPS endpoint');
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
            CURLOPT_SSLCERT => $settings['CERT_PATH'],
            CURLOPT_SSLKEY => $settings['KEY_PATH'],
            CURLOPT_KEYPASSWD => $settings['KEY_PASSPHRASE'],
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

function smartucf_systems_terms(string $code): array
{
    $settings = smartucf_systems_settings();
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
        fwrite(STDOUT, "SmartUCF: sandbox coefficient check passed for " . $code . PHP_EOL);
    }
} catch (Throwable $error) {
    $message = $error instanceof RuntimeException ? $error->getMessage() : 'Invalid SmartUCF response or local runtime configuration';
    fwrite(STDERR, $message . PHP_EOL);
    exit(1);
}
