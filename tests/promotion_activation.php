<?php declare(strict_types=1);
require __DIR__.'/../api/promotion-draft.php';
require __DIR__.'/../api/promotion-schedule.php';
require __DIR__.'/../api/promotion-activation.php';
$p=(int)getenv('DB_PORT');if($p<1)throw new RuntimeException('fixture port required');
$db=new PDO('mysql:host=127.0.0.1;port='.$p.';dbname=promotions_test','root','fixture',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec('ALTER TABLE products ADD COLUMN cents INT NOT NULL DEFAULT 10000');
$db->exec('INSERT INTO products(id,active,cents) VALUES(4,1,10000),(5,1,10000)');
$ms=fn($s)=>(new DateTimeImmutable($s))->getTimestamp()*1000;
$now=$ms('2027-02-01T10:00:00Z');$base=$ms('2026-12-20T00:00:00Z');$low=$ms('2027-01-15T00:00:00Z');$rise=$ms('2027-01-20T00:00:00Z');
$v=['title'=>'fixture activation','from'=>'2027-02-01','until'=>'2027-02-05','mode'=>'percent','value'=>2000,'productIds'=>[4,5]];
$id=pdg_create_draft($db,$v,'fixture',0);pdg_schedule_draft($db,$id,0);
function ck(bool $b,string $label):void{if(!$b)throw new RuntimeException($label);}
function reject(callable $fn):void{$failed=false;try{$fn();}catch(RuntimeException|InvalidArgumentException $e){$failed=true;}ck($failed,'expected reject');}
$row=function(int $id)use($db){$s=$db->prepare('SELECT * FROM pdg_promotions WHERE id=?');$s->execute([$id]);return $s->fetch(PDO::FETCH_ASSOC);};
$items=function()use($db,$id){$s=$db->prepare('SELECT * FROM pdg_promotion_items WHERE promotion_id=? ORDER BY product_id');$s->execute([$id]);return $s->fetchAll(PDO::FETCH_ASSOC);};
$reader=function(PDO $db,int $id){$s=$db->prepare('SELECT cents FROM products WHERE id=? AND active=1');$s->execute([$id]);$v=$s->fetchColumn();return $v===false?null:(int)$v;};
$count=function(int $id)use($db){$s=$db->prepare('SELECT COUNT(*) FROM pdg_promotion_price_events WHERE product_id=?');$s->execute([$id]);return (int)$s->fetchColumn();};
foreach([4,5] as $prod){
 $s=$db->prepare('INSERT INTO pdg_promotion_price_events VALUES(?,?,?)');$s->execute([$prod,$base,10000]);$s->execute([$prod,$low,8000]);$s->execute([$prod,$rise,10000]);
 $db->prepare('INSERT INTO pdg_promotion_coverage VALUES(?,?,?)')->execute([$prod,$base,$now-1]);
}
$db->prepare('INSERT INTO pdg_promotion_costs VALUES(?,?,?,?)')->execute([4,4000,1000,$base]);
reject(fn()=>pdg_activate_campaign($db,$id,$now,$reader));
ck($row($id)['status']==='scheduled','rollback status');
foreach($items() as $i)ck($i['state']==='pending','rollback item');
ck($count(4)===3,'rollback event');
$db->prepare('INSERT INTO pdg_promotion_costs VALUES(?,?,?,?)')->execute([5,4000,1000,$base]);
pdg_activate_campaign($db,$id,$now,$reader);
ck($row($id)['status']==='active','active status');
foreach($items() as $i){ck($i['state']==='active'&&(int)$i['prior_cents']===8000&&(int)$i['regular_cents']===10000&&(int)$i['price_cents']===6400,'quote fields');ck($count((int)$i['product_id'])===4,'price event');}
reject(fn()=>pdg_activate_campaign($db,$id,$now,$reader));
reject(fn()=>pdg_expire_campaign($db,$id,$now,$reader));
$end=(int)$row($id)['ends_at_ms'];
$db->prepare('UPDATE pdg_promotion_coverage SET verified_through_ms=? WHERE product_id=4')->execute([$end-1]);
pdg_expire_campaign($db,$id,$end+1000,$reader);
ck($row($id)['status']==='expired','expiry status');
foreach($items() as $i)ck($i['state']==='expired'&&(int)$i['ended_at_ms']===$end,'expiry item');
ck($count(4)===5&&$count(5)===4,'expiry events');
ck((int)$db->query('SELECT cents FROM pdg_promotion_price_events WHERE product_id=4 ORDER BY at_ms DESC LIMIT 1')->fetchColumn()===10000,'regular restored');
ck($db->query('SELECT 1 FROM pdg_promotion_coverage WHERE product_id=5')->fetchColumn()===false,'coverage invalidated');
$skip=pdg_create_draft($db,$v,'fixture',0);pdg_schedule_draft($db,$skip,0);pdg_expire_campaign($db,$skip,$end,$reader);
ck($row($skip)['status']==='expired'&&$count(4)===5&&$count(5)===4,'skip never active');
echo "ACTIVATION_EXPIRY_OK\n";
