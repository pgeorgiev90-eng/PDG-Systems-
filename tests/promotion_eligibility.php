<?php declare(strict_types=1);
require __DIR__.'/../api/promotion-eligibility.php';
$q=pdg_promotion_quote(10000,12000,7200,1000,'target',8000);
if($q['priceCents']!==8000)throw new RuntimeException('priceCents');
if($q['savedCents']!==2000)throw new RuntimeException('savedCents');
if($q['discountBp']!==2000)throw new RuntimeException('discountBp');
if(array_key_exists('costCents',$q))throw new RuntimeException('costCents present');
foreach([[7201,12000],[7200,8000],[0,12000]] as[$c,$r]){
try{pdg_promotion_quote(10000,$r,$c,1000,'target',8000);throw new RuntimeException("no exception [$c,$r]");}catch(InvalidArgumentException $e){}
}
echo 'PROMOTIONS_ELIGIBILITY_OK';
