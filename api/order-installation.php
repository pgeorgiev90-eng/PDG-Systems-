<?php
declare(strict_types=1);

function pdg_installation_events_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_order_installations (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id BIGINT UNSIGNED NOT NULL,
        scheduled_for DATETIME NOT NULL, UNIQUE KEY order_slot(order_id,scheduled_for), INDEX order_history(order_id,id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function pdg_schedule_installation(PDO $db, int $id, string $value): void {
    $at=DateTimeImmutable::createFromFormat('!Y-m-d\\TH:i',$value,new DateTimeZone('Europe/Sofia'));
    if (!$at || $at->format('Y-m-d\\TH:i')!==$value) throw new InvalidArgumentException('Невалидна дата или час за монтаж.');
    $q=$db->prepare("SELECT id FROM pdg_orders WHERE id=? AND status<>'cancelled' FOR UPDATE");
    $q->execute([$id]);
    if (!$q->fetchColumn()) throw new InvalidArgumentException('Избери активна поръчка.');
    $q=$db->prepare('INSERT INTO pdg_order_installations(order_id,scheduled_for) VALUES(?,?) ON DUPLICATE KEY UPDATE scheduled_for=VALUES(scheduled_for)');
    $q->execute([$id,$at->format('Y-m-d H:i:s')]);
}
