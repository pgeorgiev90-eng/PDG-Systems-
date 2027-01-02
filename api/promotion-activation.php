<?php
declare(strict_types=1);
require_once __DIR__.'/promotion-preview.php';
require_once __DIR__.'/promotion-capture.php';
function pdg_activation_quote(PDO $db,int $id,int $regular,string $mode,int $value,int $window,int $now):array{
if(!$db->inTransaction())throw new \RuntimeException('tx');
$s=$db->prepare('SELECT coverage_start_ms,verified_through_ms FROM pdg_promotion_coverage WHERE product_id=? FOR UPDATE');
$s->execute([$id]);
$cov=$s->fetch(\PDO::FETCH_ASSOC);
if(!$cov)throw new \RuntimeException('no coverage');
if((int)$cov['verified_through_ms']!==$now-1)throw new \RuntimeException('stale');
$events=pdg_preview_events($db,$id,$window,$now-1);
$prior=pdg_prior_price($events,$window,$now,(int)$cov['coverage_start_ms']);
if($prior===null)throw new \RuntimeException('no prior');
$last=end($events);
if($last===false||(int)$last['cents']!==$regular)throw new \RuntimeException('price mismatch');
$c=$db->prepare('SELECT cost_cents,margin_bp FROM pdg_promotion_costs WHERE product_id=? AND verified_at_ms<=? FOR UPDATE');
$c->execute([$id,$now]);
$cost=$c->fetch(\PDO::FETCH_ASSOC);
if(!$cost)throw new \RuntimeException('no costs');
return pdg_promotion_quote($prior,$regular,(int)$cost['cost_cents'],(int)$cost['margin_bp'],$mode,$value);
}

function pdg_activate_item(PDO $db, int $id, array $item, array $campaign, int $window, int $now, callable $readRegular): void
{
    $pid = (int)$item['product_id'];

    $stmt = $db->prepare('SELECT id FROM products WHERE id=? FOR UPDATE');
    $stmt->execute([$pid]);
    if (!$stmt->fetch()) {
        throw new RuntimeException("Product {$pid} not found");
    }

    $regular = $readRegular($db, $pid);
    if (!is_int($regular)) throw new RuntimeException('Invalid regular price');

    $q = pdg_activation_quote(
        $db, $pid, $regular,
        $campaign['mode'], (int)$campaign['value'],
        $window, $now
    );

    pdg_record_transition($db, $pid, $now - 1, $now, $regular, $q['priceCents']);

    $stmt = $db->prepare(
        "UPDATE pdg_promotion_items
         SET state='active', prior_cents=?, regular_cents=?, price_cents=?, activated_at_ms=?
         WHERE promotion_id=? AND product_id=? AND state='pending'"
    );
    $stmt->execute([$q['priorCents'], $regular, $q['priceCents'], $now, $id, $pid]);

    if ($stmt->rowCount() !== 1) {
        throw new RuntimeException("Activation failed for product {$pid}");
    }
}

function pdg_activate_campaign(PDO $db, int $id, int $now, callable $readRegular): void
{
    if ($id <= 0 || $now <= 0) {
        throw new RuntimeException('Invalid id or now');
    }
    if ($db->inTransaction()) {
        throw new RuntimeException('Existing transaction');
    }
    $db->beginTransaction();
    try {
        $stmt = $db->prepare('SELECT * FROM pdg_promotions WHERE id=? FOR UPDATE');
        $stmt->execute([$id]);
        $promo = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$promo) {
            throw new RuntimeException('Promotion not found');
        }
        if ($promo['status'] !== 'scheduled' || (int)$promo['starts_at_ms'] > $now || (int)$promo['ends_at_ms'] <= $now)
    throw new RuntimeException('Promo not active');
        $stmt = $db->prepare(
            'SELECT * FROM pdg_promotion_items WHERE promotion_id=? ORDER BY product_id FOR UPDATE'
        );
        $stmt->execute([$id]);
        $items = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($items)) {
            throw new RuntimeException('No items');
        }
        foreach ($items as $item) {
            if ($item['state'] !== 'pending') {
                throw new RuntimeException('Item not pending');
            }
        }
        $window = (new DateTimeImmutable('@' . intdiv($now, 1000)))
            ->setTimezone(new DateTimeZone('Europe/Sofia'))
            ->setTime(0, 0)
            ->sub(new DateInterval('P30D'))
            ->getTimestamp() * 1000;
        foreach ($items as $item) {
            pdg_activate_item($db, $id, $item, $promo, $window, $now, $readRegular);
        }
        $db->prepare('UPDATE pdg_promotions SET status=? WHERE id=?')
            ->execute(['active', $id]);
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $e;
    }
}

function pdg_expire_item_evidence(PDO $db, array $item, int $end, callable $readRegular): void {
    $pid = (int)$item['product_id'];
    $s = $db->prepare('SELECT id FROM products WHERE id=? FOR UPDATE');
    $s->execute([$pid]);
    $s->fetch();

    $s = $db->prepare('SELECT coverage_start_ms,verified_through_ms FROM pdg_promotion_coverage WHERE product_id=? FOR UPDATE');
    $s->execute([$pid]);
    $cov = $s->fetch(PDO::FETCH_ASSOC);

    $s = $db->prepare('SELECT at_ms,cents FROM pdg_promotion_price_events WHERE product_id=? ORDER BY at_ms DESC LIMIT 1');
    $s->execute([$pid]);
    $ev = $s->fetch(PDO::FETCH_ASSOC);

    if ($cov && $ev) {
        $ok = (int)$cov['verified_through_ms'] === $end - 1
            && (int)$ev['cents'] === (int)$item['price_cents']
            && (int)$ev['at_ms'] >= (int)$cov['coverage_start_ms']
            && (int)$ev['at_ms'] <= $end - 1
            && $readRegular($db, $pid) === (int)$item['regular_cents'];

        if ($ok) {
            pdg_record_transition($db, $pid, $end - 1, $end, (int)$item['price_cents'], (int)$item['regular_cents']);
            return;
        }
    }

    $s = $db->prepare('DELETE FROM pdg_promotion_coverage WHERE product_id=?');
    $s->execute([$pid]);
}

function pdg_expire_campaign(PDO $db, int $id, int $now, callable $readRegular): void
{
    if ($db->inTransaction()) {
        throw new \RuntimeException('Outer transaction not allowed');
    }
    if ($id < 1) {
        throw new \InvalidArgumentException('Invalid id');
    }
    if ($now < 0) {
        throw new \InvalidArgumentException('Invalid now');
    }

    $db->beginTransaction();
    try {
        $stmt = $db->prepare(
            'SELECT status, ends_at_ms FROM pdg_promotions WHERE id = ? FOR UPDATE'
        );
        $stmt->execute([$id]);
        $promo = $stmt->fetch(\PDO::FETCH_ASSOC);

        if (!$promo || !in_array($promo['status'], ['scheduled', 'active'], true)) {
            throw new \RuntimeException('Invalid promotion status');
        }

        $end = (int) $promo['ends_at_ms'];
        if ($end > $now) {
            throw new \RuntimeException('Campaign not yet expired');
        }

        $stmt = $db->prepare(
            'SELECT * FROM pdg_promotion_items WHERE promotion_id = ? ORDER BY product_id FOR UPDATE'
        );
        $stmt->execute([$id]);
        $items = $stmt->fetchAll(\PDO::FETCH_ASSOC);

        if (empty($items)) {
            throw new \RuntimeException('No items found');
        }

        $expectedState = $promo['status'] === 'scheduled' ? 'pending' : 'active';
        foreach ($items as $item) {
            if ($item['state'] !== $expectedState) {
                throw new \RuntimeException('Unexpected item state');
            }
            if ($promo['status'] === 'active') {
                pdg_expire_item_evidence($db, $item, $end, $readRegular);
            }
        }

        $stmt = $db->prepare(
            "UPDATE pdg_promotion_items SET state = 'expired', ended_at_ms = ? WHERE promotion_id = ?"
        );
        $stmt->execute([$end, $id]);
        if ($stmt->rowCount() !== count($items)) throw new RuntimeException('Item update count mismatch');

        $stmt = $db->prepare("UPDATE pdg_promotions SET status = 'expired' WHERE id = ?");
        $stmt->execute([$id]);
        if ($stmt->rowCount() !== 1) throw new RuntimeException('Campaign update failed');
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        throw $e;
    }
}
