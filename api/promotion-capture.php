<?php declare(strict_types=1);

function pdg_start_coverage(PDO $db, int $productId, int $atMs, int $cents): void {
    if ($db->inTransaction()) throw new RuntimeException('tx');
    if ($productId <= 0 || $atMs < 0 || $cents < 1 || $cents > 1_000_000_000)
        throw new InvalidArgumentException('params');
    $db->beginTransaction();
    try {
        $s = $db->prepare('SELECT id FROM products WHERE id=? FOR UPDATE');
        $s->execute([$productId]);
        if (!$s->fetch()) throw new RuntimeException('missing product');
        foreach (['pdg_promotion_price_events', 'pdg_promotion_coverage'] as $t) {
            $q = $db->prepare("SELECT 1 FROM {$t} WHERE product_id=? LIMIT 1");
            $q->execute([$productId]);
            if ($q->fetchColumn()) throw new RuntimeException('existing history');
        }
        $db->prepare('INSERT INTO pdg_promotion_price_events VALUES(?,?,?)')
           ->execute([$productId, $atMs, $cents]);
        $db->prepare('INSERT INTO pdg_promotion_coverage VALUES(?,?,?)')
           ->execute([$productId, $atMs, $atMs]);
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        throw $e;
    }
}

function pdg_record_transition(PDO $db,int $id,int $expected,int $at,int $old,int $new): void {
    if (!$db->inTransaction()) throw new \RuntimeException('No transaction');
    if ($id <= 0 || $expected < 0 || $at <= $expected) throw new \InvalidArgumentException('Bad params');
    if ($old < 1 || $old > 1e9 || $new < 1 || $new > 1e9) throw new \InvalidArgumentException('Cents out of range');

    $s = $db->prepare('SELECT id FROM products WHERE id=? FOR UPDATE');
    $s->execute([$id]);
    if (!$s->fetch(PDO::FETCH_ASSOC)) throw new \RuntimeException('Product not found');

    $s = $db->prepare('SELECT coverage_start_ms,verified_through_ms FROM pdg_promotion_coverage WHERE product_id=? FOR UPDATE');
    $s->execute([$id]);
    $cov = $s->fetch(PDO::FETCH_ASSOC);
    if (!$cov) throw new \RuntimeException('No coverage');
    if ((int)$cov['verified_through_ms'] !== $expected) throw new \RuntimeException('Expected mismatch');

    $s = $db->prepare('SELECT cents,at_ms FROM pdg_promotion_price_events WHERE product_id=? ORDER BY at_ms DESC LIMIT 1');
    $s->execute([$id]);
    $ev = $s->fetch(PDO::FETCH_ASSOC);
    if (!$ev || (int)$ev['cents'] !== $old) throw new \RuntimeException('Old price mismatch');
    $evAt = (int)$ev['at_ms'];
    if ($evAt < (int)$cov['coverage_start_ms'] || $evAt > $expected) throw new \RuntimeException('Event at out of range');

    if ($old !== $new) {
        $s = $db->prepare('INSERT INTO pdg_promotion_price_events VALUES(?,?,?)');
        $s->execute([$id, $at, $new]);
    }

    $s = $db->prepare('UPDATE pdg_promotion_coverage SET verified_through_ms=? WHERE product_id=? AND verified_through_ms=?');
    $s->execute([$at, $id, $expected]);
    if ($s->rowCount() !== 1) throw new \RuntimeException('Coverage update failed');
}
