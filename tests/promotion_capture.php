<?php declare(strict_types=1); require __DIR__.'/../api/promotion-capture.php'; $p=(int)getenv('DB_PORT'); if($p<1)throw new RuntimeException(); $db=new PDO('mysql:host=127.0.0.1;port='.$p.';dbname=promotions_test','root','fixture',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]); $db->exec('INSERT INTO products VALUES(2)'); pdg_start_coverage($db,2,100,8000); $db->beginTransaction(); pdg_record_transition($db,2,100,200,8000,7000); $db->commit(); $db->beginTransaction(); pdg_record_transition($db,2,200,300,7000,6000); $db->rollBack(); if((int)$db->query('SELECT verified_through_ms FROM pdg_promotion_coverage WHERE product_id=2')->fetchColumn()!==200) throw new RuntimeException(); if((int)$db->query('SELECT COUNT(*) FROM pdg_promotion_price_events WHERE product_id=2')->fetchColumn()!==2) throw new RuntimeException(); 
$r=$db->query("SELECT cents FROM pdg_promotion_price_events WHERE product_id=2 ORDER BY at_ms DESC LIMIT 1")->fetchColumn();
if((int)$r!==7000)throw new RuntimeException('latest');
$f=false;try{pdg_record_transition($db,2,200,300,7000,6000);}catch(RuntimeException $e){$f=true;}
if(!$f)throw new RuntimeException('noexc1');
$db->beginTransaction();$f=false;
try{pdg_record_transition($db,2,100,300,7000,6000);throw new RuntimeException('stale');}
catch(RuntimeException $e){if($e->getMessage()==='stale')throw $e;$f=true;}
$db->rollBack();
if(!$f)throw new RuntimeException('noexc2');
echo 'CAPTURE_OK';
