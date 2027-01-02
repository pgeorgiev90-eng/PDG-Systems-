<?php declare(strict_types=1);
require __DIR__.'/../api/promotion-draft.php';
require __DIR__.'/../api/promotion-preview.php';
$p=(int)getenv('DB_PORT');
if($p<1)throw new RuntimeException('fixture port required');
$db=new PDO('mysql:host=127.0.0.1;port='.$p.';dbname=promotions_test','root','fixture',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec('ALTER TABLE products ADD COLUMN active TINYINT NOT NULL DEFAULT 1');
$db->exec('INSERT INTO products(id,active) VALUES(3,0)');
function check(bool $ok,string $label):void {if(!$ok)throw new RuntimeException($label);}
$input=['title'=>'promo','from'=>'2027-01-03','until'=>'2027-01-10','mode'=>'percent','value'=>1000,'productIds'=>[2,1]];
$id=pdg_create_draft($db,$input,'fixture',0);
$s=$db->prepare("SELECT COUNT(*) FROM pdg_promotion_items WHERE promotion_id=? AND state='pending'");
$s->execute([$id]);check((int)$s->fetchColumn()===2,'two pending');
$n=(int)$db->query('SELECT COUNT(*) FROM pdg_promotions')->fetchColumn();
foreach([[1,3],[1,999],[1,1]] as $ids){
 $bad=$input;$bad['productIds']=$ids;$failed=false;
 try{pdg_create_draft($db,$bad,'fixture',0);}catch(InvalidArgumentException $e){$failed=true;}
 check($failed&&!$db->inTransaction(),'bad draft rejected');
 check((int)$db->query('SELECT COUNT(*) FROM pdg_promotions')->fetchColumn()===$n,'campaign rollback');
}
$db->exec("INSERT INTO pdg_promotion_costs(product_id,cost_cents,margin_bp,verified_at_ms) VALUES(2,4000,1000,100)");
$db->beginTransaction();
$q=pdg_preview_quote($db,2,7000,'percent',2000,100,200);
check($q===['eligible'=>true,'priorCents'=>8000,'regularCents'=>7000,'priceCents'=>6400,'savedCents'=>1600,'discountBp'=>2000],'quote mismatch');
foreach([[7001,2000,100,200],[7000,2000,100,201],[7000,9000,100,200],[7000,2000,99,200]] as [$regular,$value,$window,$reference]){
 check(pdg_preview_quote($db,2,$regular,'percent',$value,$window,$reference)['eligible']===false,'unsafe quote accepted');
}
$db->rollBack();
echo "DRAFT_PREVIEW_OK\n";

require __DIR__.'/../api/promotion-schedule.php';
function statusOf(PDO $db,int $id):string {
 $s=$db->prepare('SELECT status FROM pdg_promotions WHERE id=?');$s->execute([$id]);return (string)$s->fetchColumn();
}
function rejected(callable $fn):void {$ok=false;try{$fn();}catch(RuntimeException $e){$ok=true;}check($ok,'expected rejection');}
pdg_schedule_draft($db,$id,0);
check(statusOf($db,$id)==='scheduled','schedule status');
rejected(fn()=>pdg_schedule_draft($db,$id,0));
pdg_stop_pending($db,$id,10);
check(statusOf($db,$id)==='stopped','stop status');
$s=$db->prepare("SELECT COUNT(*) FROM pdg_promotion_items WHERE promotion_id=? AND state='stopped' AND ended_at_ms=10");$s->execute([$id]);check((int)$s->fetchColumn()===2,'two stopped');
rejected(fn()=>pdg_stop_pending($db,$id,11));
$late=pdg_create_draft($db,$input,'fixture',0);
rejected(fn()=>pdg_schedule_draft($db,$late,PHP_INT_MAX));
check(statusOf($db,$late)==='draft','late rejection');
$s=$db->prepare("UPDATE pdg_promotion_items SET state='failed' WHERE promotion_id=? AND product_id=1");$s->execute([$late]);
rejected(fn()=>pdg_schedule_draft($db,$late,0));
rejected(fn()=>pdg_stop_pending($db,$late,10));
check(statusOf($db,$late)==='draft','mixed rejection');
$db->beginTransaction();rejected(fn()=>pdg_schedule_draft($db,$late,0));check($db->inTransaction(),'outer transaction preserved');$db->rollBack();
echo "SCHEDULE_PENDING_OK\n";
