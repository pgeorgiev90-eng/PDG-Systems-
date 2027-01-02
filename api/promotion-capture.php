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
