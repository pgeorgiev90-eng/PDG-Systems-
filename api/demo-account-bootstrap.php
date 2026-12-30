<?php
declare(strict_types=1);

function pdg_is_demo_account(string $email): bool {
    return preg_match('/^demo-cad-[a-f0-9]{10}@pdgsystems[.]bg$/iD', $email) === 1;
}

function pdg_retire_demo_accounts(PDO $db): void {
    $db->exec("UPDATE pdg_users SET is_active=0 WHERE is_active=1 AND role='customer' AND LOWER(email) REGEXP '^demo-cad-[a-f0-9]{10}@pdgsystems[.]bg$'");
}

function pdg_password_reset_version(PDO $db, int $userId): int {
    try {
        $query = $db->prepare('SELECT session_version FROM pdg_password_resets WHERE user_id=?');
        $query->execute([$userId]);
        return (int)$query->fetchColumn();
    } catch (PDOException $error) {
        // Existing installations can authenticate before the first reset creates the table.
        if ($error->getCode() === '42S02') return 0;
        throw $error;
    }
}
