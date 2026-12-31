<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli'||getenv('PDG_AUDIT_ISOLATED')!=='1') exit(1);
$s=require dirname(__DIR__).'/pdg-shop-db.php';
$db=new PDO('mysql:host='.$s['host'].';dbname='.$s['database'].';charset=utf8mb4',$s['username'],$s['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
if($db->query('SELECT DATABASE()')->fetchColumn()!=='pdg_cad_stage9'||$db->query('SHOW TABLES')->fetch())throw new RuntimeException('unexpected database');
$db->exec(file_get_contents(__DIR__.'/database/accounts-schema.sql'));
$q=$db->prepare('INSERT INTO pdg_users(email,password_hash,role) VALUES(?,?,?)');
foreach(['a'=>'customer','b'=>'customer','admin'=>'admin'] as $name=>$role)$q->execute([$name.'@example.invalid',password_hash('synthetic-cad-password',PASSWORD_DEFAULT),$role]);
