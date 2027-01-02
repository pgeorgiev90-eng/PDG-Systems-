<?php
declare(strict_types=1);
function pdg_schedule_draft(PDO $db, int $id, int $nowMs): void {
    if ($id <= 0 || $nowMs < 0) throw new InvalidArgumentException('bad id/now');
    if ($db->inTransaction()) throw new RuntimeException('Existing transaction detected');
    $own = false;
    try {
        $db->beginTransaction();
        $own = true;
        $st = $db->prepare('SELECT id,status,starts_at_ms,ends_at_ms FROM pdg_promotions WHERE id=? FOR UPDATE');
        $st->execute([$id]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if (!$row || $row['status'] !== 'draft' || $row['starts_at_ms'] < $nowMs || $row['ends_at_ms'] <= $nowMs)
            throw new RuntimeException('not schedulable');
        $items = $db->prepare('SELECT state FROM pdg_promotion_items WHERE promotion_id=? FOR UPDATE');
        $items->execute([$id]);
        $states = $items->fetchAll(PDO::FETCH_COLUMN);
        if (!$states || count(array_filter($states, fn($s) => $s !== 'pending')) > 0) throw new RuntimeException('Not all states pending');
        $u = $db->prepare("UPDATE pdg_promotions SET status='scheduled' WHERE id=? AND status='draft'");
        $u->execute([$id]);
        if ($u->rowCount() !== 1) throw new RuntimeException('update failed');
        $db->commit();
    } catch (Throwable $e) {
        if ($own && $db->inTransaction()) $db->rollBack();
        throw $e;
    }
}

function pdg_stop_pending(PDO $db, int $id, int $nowMs): void {
    if ($id <= 0 || $nowMs < 0) throw new InvalidArgumentException('Invalid id or nowMs');
    if ($db->inTransaction()) throw new RuntimeException('Nested transaction not allowed');
    $db->beginTransaction();
    try {
        $stmt = $db->prepare('SELECT status FROM pdg_promotions WHERE id=? FOR UPDATE');
        $stmt->execute([$id]);
        $status = $stmt->fetchColumn();
        if (!in_array($status, ['draft', 'scheduled'], true)) {
            throw new RuntimeException("Cannot stop promotion in status: {$status}");
        }

        $items = $db->prepare('SELECT state FROM pdg_promotion_items WHERE promotion_id=? FOR UPDATE');
        $items->execute([$id]);
        $states = $items->fetchAll(PDO::FETCH_COLUMN);
        if (!$states || count(array_filter($states, fn($s) => $s !== 'pending')) > 0) throw new RuntimeException('Not all states pending');

        $db->prepare("UPDATE pdg_promotion_items SET state='stopped', ended_at_ms=? WHERE promotion_id=? AND state='pending'")
           ->execute([$nowMs, $id]);

        $db->prepare("UPDATE pdg_promotions SET status='stopped' WHERE id=?")->execute([$id]);

        $db->commit();
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}
