<?php
declare(strict_types=1);

require_once __DIR__ . '/admin-common.php';

function pdg_ai_b64(string $bytes): string {
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

function pdg_ai_private_key(): OpenSSLAsymmetricKey {
    $location = dirname(__DIR__, 2) . '/pdg-ai-systems-signing.pem';
    umask(0077);
    $lock = fopen($location . '.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException('signer unavailable');
    try {
        if (!is_file($location)) {
            $generated = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]);
            if (!$generated || !openssl_pkey_export($generated, $pem)) throw new RuntimeException('signer unavailable');
            $temporary = tempnam(dirname($location), 'pdg-ai-key-');
            if ($temporary === false) throw new RuntimeException('signer unavailable');
            try {
                if (file_put_contents($temporary, $pem) !== strlen($pem) || !rename($temporary, $location)) {
                    throw new RuntimeException('signer unavailable');
                }
            } finally { if (is_file($temporary)) unlink($temporary); }
        }
        $key = openssl_pkey_get_private(file_get_contents($location));
        if (!$key) throw new RuntimeException('signer unavailable');
        return $key;
    } finally { fclose($lock); }
}

try {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET' || empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off') {
        pdg_answer(400, ['error' => 'invalid_request']);
    }
    header('Referrer-Policy: strict-origin');
    if (($_GET['key'] ?? '') === '1') {
        $details = openssl_pkey_get_details(pdg_ai_private_key());
        if (!$details) throw new RuntimeException('signer unavailable');
        header('Content-Type: text/plain; charset=utf-8');
        echo $details['key'];
        exit;
    }

    $state = $_GET['state'] ?? '';
    if (!is_string($state) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $state)) {
        pdg_answer(400, ['error' => 'invalid_state']);
    }
    $return = '/api/pdg-ai-login.php?state=' . rawurlencode($state);
    [$db, $uid] = pdg_account_session(false, '/auth.html?next=' . rawurlencode($return));
    $query = $db->prepare('SELECT email FROM pdg_users WHERE id=? AND is_active=1');
    $query->execute([$uid]);
    $email = $query->fetchColumn();
    session_write_close();
    if (!is_string($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) pdg_answer(403, ['error' => 'invalid_account']);

    $payload = pdg_ai_b64(json_encode([
        'iss' => 'systems', 'aud' => 'https://pdg-ai.com', 'state' => $state,
        'sub' => (string) $uid, 'email' => $email, 'exp' => time() + 90
    ], JSON_THROW_ON_ERROR));
    if (!openssl_sign($payload, $signature, pdg_ai_private_key(), OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('signer unavailable');
    }
    $statement = htmlspecialchars($payload . '.' . pdg_ai_b64($signature), ENT_QUOTES, 'UTF-8');
    $nonce = pdg_ai_b64(random_bytes(16));
    header("Content-Security-Policy: default-src 'none'; script-src 'nonce-$nonce'; form-action https://pdg-ai.com; frame-ancestors 'none'");
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="bg"><meta charset="utf-8"><title>Вход в PDG AI</title>'
        . '<form id="handoff" method="post" action="https://pdg-ai.com/studio/shop-signin/complete">'
        . '<input type="hidden" name="statement" value="' . $statement . '"><button>Продължи към PDG AI</button></form>'
        . '<script nonce="' . $nonce . '">document.getElementById("handoff").submit()</script></html>';
} catch (Throwable $e) {
    pdg_answer(503, ['error' => 'ai_signin_unavailable']);
}
