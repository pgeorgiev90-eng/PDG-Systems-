<?php
declare(strict_types=1);
require_once __DIR__.'/promotion-history.php';
require_once __DIR__.'/promotion-eligibility.php';
// Call inside a consistent DB snapshot; never use as activation authorization without recheck.
function pdg_preview_events(PDO $db, int $id, int $window, int $reference): array {
    $st = $db->prepare(
        'SELECT at_ms, cents FROM pdg_promotion_price_events
         WHERE product_id = :pid AND at_ms <= :win
         ORDER BY at_ms DESC LIMIT 1'
    );
    $st->execute([':pid' => $id, ':win' => $window]);
    $base = $st->fetch(PDO::FETCH_ASSOC);
    if ($base === false) {
        return [];
    }

    $st2 = $db->prepare(
        'SELECT at_ms, cents FROM pdg_promotion_price_events
         WHERE product_id = :pid AND at_ms > :win AND at_ms <= :ref
         ORDER BY at_ms ASC'
    );
    $st2->execute([':pid' => $id, ':win' => $window, ':ref' => $reference]);

    $rows = [];
    while ($r = $st2->fetch(PDO::FETCH_ASSOC)) {
        $rows[] = ['at' => (int) $r['at_ms'], 'cents' => (int) $r['cents']];
    }

    return array_merge(
        [['at' => (int) $base['at_ms'], 'cents' => (int) $base['cents']]],
        $rows
    );
}

function pdg_preview_quote(PDO $db,int $id,int $regular,string $mode,int $value,int $window,int $reference):array{
 try{
  $s=$db->prepare('SELECT coverage_start_ms,verified_through_ms FROM pdg_promotion_coverage WHERE product_id=?');
  $s->execute([$id]);
  $cov=$s->fetch(PDO::FETCH_ASSOC);
  if(!$cov) return ['eligible'=>false,'reason'=>'no_coverage'];
  $cs=(int)$cov['coverage_start_ms'];
  $vt=(int)$cov['verified_through_ms'];
  if($cs>$window) return ['eligible'=>false,'reason'=>'coverage_after_window'];
  if($vt<$reference) return ['eligible'=>false,'reason'=>'coverage_expired'];
  $events=pdg_preview_events($db,$id,$window,$reference);
  $prior=pdg_prior_price($events,$window,$reference,$cs);
  if(null===$prior) return ['eligible'=>false,'reason'=>'no_prior_price'];
  if(!empty($events)){
   $last=end($events);
   if((int)$last['cents']!==$regular) return ['eligible'=>false,'reason'=>'price_mismatch'];
  }
  $s2=$db->prepare('SELECT cost_cents,margin_bp FROM pdg_promotion_costs WHERE product_id=? AND verified_at_ms<=? ORDER BY verified_at_ms DESC LIMIT 1');
  $s2->execute([$id,$reference]);
  $cost=$s2->fetch(PDO::FETCH_ASSOC);
  if(!$cost) return ['eligible'=>false,'reason'=>'no_cost_data'];
  return ['eligible'=>true]+pdg_promotion_quote($prior,$regular,(int)$cost['cost_cents'],(int)$cost['margin_bp'],$mode,$value);
 }catch(InvalidArgumentException $e){return ['eligible'=>false,'reason'=>'invalid_or_margin'];}
}
