<?php declare(strict_types=1); require_once __DIR__.'/promotion-math.php';
function pdg_promotion_quote(int $priorCents,int $regularCents,int $costCents,int $minMarginBp,string $mode,int $value): array {
foreach([$priorCents,$regularCents,$costCents] as $c) if($c<1||$c>1000000000) throw new InvalidArgumentException();
if($minMarginBp<0||$minMarginBp>9999) throw new InvalidArgumentException();
$priceCents=pdg_promotion_price($priorCents,$mode,$value);
if($priceCents>=$regularCents) throw new InvalidArgumentException();
if($priceCents*(10000-$minMarginBp)<$costCents*10000) throw new InvalidArgumentException();
$savedCents=$priorCents-$priceCents;
$discountBp=intdiv($savedCents*10000,$priorCents);
return compact('priorCents','regularCents','priceCents','savedCents','discountBp');
}
