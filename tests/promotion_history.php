<?php declare(strict_types=1);
require __DIR__.'/../api/promotion-history.php';
function e($at,$cents){return compact('at','cents');}
$T=[
[[e(50,80),e(100,110),e(150,105),e(200,1)],105],
[[e(50,80),e(150,95)],80],
[[e(101,1)],null],
[[e(100,80),e(100,1)],null],
[[e(100,80),e(201,0)],null],
[[e(100,80)],80],
];
foreach($T as[$ev,$exp]){
  $got=pdg_prior_price($ev,100,200,50);
  if($got!==$exp) throw new RuntimeException("got:".var_export($got,true)." exp:".var_export($exp,true));
}
if(pdg_prior_price([e(100,80)],100,200,101)!==null) throw new RuntimeException('coverage');
echo "PROMOTIONS_HISTORY_OK";
