<?php
declare(strict_types=1);

require __DIR__.'/admin-common.php';
require __DIR__.'/my-projects-common.php';

function electric_board_number(int $id): string {
    return 'PDG-T-'.str_pad((string)$id,6,'0',STR_PAD_LEFT);
}
function electric_board_registry(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_electric_board_registry (
        project_id BIGINT UNSIGNED NOT NULL,
        revision INT UNSIGNED NOT NULL,
        public_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(project_id,revision),
        UNIQUE KEY electric_public_key(public_key),
        FOREIGN KEY(project_id) REFERENCES pdg_cad_projects(id) ON DELETE CASCADE
    ) ENGINE=InnoDB");
}
function electric_board_links(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_electric_solar_links (
        solar_id BIGINT UNSIGNED NOT NULL,
        electric_id BIGINT UNSIGNED NOT NULL,
        revision INT UNSIGNED NOT NULL,
        PRIMARY KEY(solar_id,electric_id),
        FOREIGN KEY(solar_id) REFERENCES pdg_cad_projects(id) ON DELETE CASCADE,
        FOREIGN KEY(electric_id,revision) REFERENCES pdg_electric_board_registry(project_id,revision) ON DELETE CASCADE
    ) ENGINE=InnoDB");
}
function board_publications(PDO $db): void {
    electric_board_registry($db);
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_board_publications (
        project_id BIGINT UNSIGNED PRIMARY KEY,
        revision INT UNSIGNED NOT NULL,
        token CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
        published_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(project_id,revision) REFERENCES pdg_electric_board_registry(project_id,revision) ON DELETE CASCADE
    ) ENGINE=InnoDB");
}

function board_material_price(PDO $db, string $snapshot): ?int {
    require_once __DIR__.'/electric-common.php';
    $project=json_decode($snapshot,true);
    if(!is_array($project['items']??null))return null;
    $counts=[];
    foreach(array_merge([$project['cabinet']??[]],$project['items']) as $item){
        if(($item['type']??'')==='BLANK')continue;
        $sku=$item['sku']??null;
        if(!is_string($sku)||trim($sku)==='')return null;
        $counts[$sku]=($counts[$sku]??0)+1;
    }
    $parts=[];
    foreach($counts as $sku=>$quantity)$parts[]=['sku'=>(string)$sku,'quantity'=>$quantity];
    try{
        $price=electric_materials($db,['parts'=>$parts,'busbars'=>$project['busbars']??[]]);
        return $price['missing_prices']?null:$price['materials_cents'];
    }catch(InvalidArgumentException $e){return null;}
}

function board_drawing(string $snapshot): array {
    $project=json_decode($snapshot,true,32,JSON_THROW_ON_ERROR);
    $items=[];$ids=[];$links=[];
    foreach($project['items'] as $index=>$item){
        $id=$item['connectionId']??null;
        if(is_string($id))$ids[$id]=$index;
        $type=$item['catalogType']??$item['type']??'';
        $rating=$item['rating']??'';
        $items[]=['connectionId'=>(string)$index,
            'type'=>in_array($type,['MCB','RCBO','RCD','MAIN','SPD','CONTACT','METER','BLANK'],true)?$type:'Q',
            'rating'=>is_string($rating)&&preg_match('~^[0-9A-Za-zАаВв., /+×-]{1,24}$~uD',$rating)?$rating:''];
    }
    foreach($project['connections']??[] as $link){
        $pair=[];
        foreach(['from','to'] as $side){
            $end=$link[$side]??[];
            if(!isset($ids[$end['device']??''])||!in_array($end['side']??'',['top','bottom'],true))continue 2;
            $pair[$side]=['device'=>(string)$ids[$end['device']],'side'=>$end['side'],'pole'=>(int)$end['pole']];
        }
        $pair['phase']=in_array($link['phase']??'',['L1','L2','L3','N','PE','COM'],true)?$link['phase']:'';
        $links[]=$pair;
    }
    return ['items'=>$items,'connections'=>$links];
}

function show_board_drawing(PDO $db,string $token): void {
    $q=$db->prepare("SELECT b.project_id,b.revision,b.published_at,v.snapshot
        FROM pdg_board_publications b JOIN pdg_cad_project_versions v
        ON v.project_id=b.project_id AND v.revision=b.revision
        JOIN pdg_cad_project_meta m ON m.project_id=b.project_id
        WHERE b.token=? AND m.customer_deleted=0");
    $q->execute([$token]);
    $record=$q->fetch(PDO::FETCH_ASSOC);
    if(!$record){http_response_code(404);echo 'Схемата е недостъпна.';return;}
    $number=electric_board_number((int)$record['project_id']);
    $drawing=board_drawing($record['snapshot']);
    echo '<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'.$number.'</title>';
    echo '<style>body{font:16px system-ui;color:#112950;margin:20px}section{overflow:auto;border:1px solid #cbd6e6}button{padding:10px}td,th{padding:8px;text-align:left;border-bottom:1px solid #ddd}table{width:100%;max-width:780px}@media print{svg{width:100%;height:auto}button{display:none}section{overflow:visible}}</style>';
    echo '<h1>'.$number.'</h1><p>Публикувана схема · ревизия '.(int)$record['revision'].' · '.$record['published_at'].'</p>';
    echo '<button id="print">Печат / PDF</button><section id="publicDrawing"></section><div id="terminals"></div>';
    echo '<script type="application/json" id="boardData">'.json_encode($drawing,JSON_HEX_TAG|JSON_THROW_ON_ERROR).'</script>';
    echo '<script src="/electrical-schematic-symbols.js?v=1"></script><script src="/electrical-connections.js?v=20261221-integrated"></script><script src="/electrical-public.js?v=1"></script></html>';
}

function electric_board_public(): void {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header('Referrer-Policy: no-referrer');
    $number=$_GET['board']??'';
    $key=$_GET['key']??'';
    $rev=filter_input(INPUT_GET,'revision',FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
    $published=$_GET['drawing']??'';
    $public=is_string($published)&&preg_match('/^[a-f0-9]{48}$/D',$published);
    $found=null;
    if($public||is_string($number)&&preg_match('/^PDG-T-[0-9]{6,20}$/D',$number)&&
        is_string($key)&&preg_match('/^[a-f0-9]{32}$/D',$key)&&$rev){
        $config=require dirname(__DIR__,2).'/pdg-shop-db.php';
        $db=new PDO('mysql:host='.($config['host']??'localhost').';dbname='.$config['database'].';charset=utf8mb4',
            $config['username'],$config['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
        if($public){show_board_drawing($db,$published);return;}
        $q=$db->prepare("SELECT r.project_id,r.revision,r.issued_at,
            (SELECT MAX(n.revision) FROM pdg_electric_board_registry n WHERE n.project_id=r.project_id) AS latest
            FROM pdg_electric_board_registry r JOIN pdg_cad_project_meta m ON m.project_id=r.project_id
            WHERE r.public_key=? AND r.revision=? AND m.customer_deleted=0");
        $q->execute([$key,$rev]);
        $row=$q->fetch(PDO::FETCH_ASSOC);
        if($row&&electric_board_number((int)$row['project_id'])===$number)$found=$row;
    }
    http_response_code($found?200:404);
    echo '<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PDG Systems · Проверка на табло</title>';
    echo '<style>body{font:1rem system-ui;color:#12294a;background:#edf3fb;margin:0}main{max-width:38rem;margin:3rem auto;background:white;padding:2rem;border-top:4px solid #064edb}dt{font-weight:bold}dd{margin:0 0 1rem}</style><main><h1>Проверка на табло</h1>';
    if(!$found){echo '<p>Тази ревизия не е намерена.</p></main>';return;}
    echo '<dl><dt>Номер</dt><dd>'.htmlspecialchars($number,ENT_QUOTES,'UTF-8').'</dd><dt>Ревизия</dt><dd>'.(int)$found['revision'].'</dd><dt>Дата на регистрация</dt><dd>'.htmlspecialchars($found['issued_at'],ENT_QUOTES,'UTF-8').'</dd></dl>';
    echo (int)$found['latest']>(int)$found['revision']?'<p>Има по-нова регистрирана ревизия.</p>':'<p>Последна регистрирана ревизия.</p>';
    echo '</main></html>';
}

try {
    if($_SERVER['REQUEST_METHOD']==='GET'&&isset($_GET['solar'])){
        [$db,$user]=pdg_account_session(false);
        $solar=filter_input(INPUT_GET,'solar',FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
        $p=$solar?pdg_my_project_owned($db,$user,$solar):null;
        if(!$p||$p['editor']!=='solar')pdg_answer(404,['error'=>'not_found']);
        electric_board_registry($db);
        electric_board_links($db);
        $q=$db->prepare("SELECT l.electric_id,l.revision,v.snapshot,v.project_name,m.revision AS current_revision
            FROM pdg_electric_solar_links l
            JOIN pdg_cad_projects p ON p.id=l.electric_id AND p.user_id=?
            JOIN pdg_cad_project_meta m ON m.project_id=p.id AND m.customer_deleted=0
            JOIN pdg_cad_project_versions v ON v.project_id=l.electric_id AND v.revision=l.revision
            WHERE l.solar_id=? ORDER BY l.electric_id");
        $q->execute([$user,$solar]);
        pdg_answer(200,['boards'=>array_map(static fn(array $r):array=>[
            'id'=>(int)$r['electric_id'],'number'=>electric_board_number((int)$r['electric_id']),
            'name'=>$r['project_name'],'revision'=>(int)$r['revision'],
            'materialsCents'=>isset($_GET['prices'])?board_material_price($db,$r['snapshot']):null,
            'newer'=>(int)$r['current_revision']>(int)$r['revision']
        ],$q->fetchAll())]);
    }
    if($_SERVER['REQUEST_METHOD']==='GET'){electric_board_public();exit;}
    if($_SERVER['REQUEST_METHOD']!=='POST')pdg_answer(405,['error'=>'method_not_allowed']);
    [$db,$user]=pdg_account_session(false);
    $input=json_decode(file_get_contents('php://input',false,null,0,2048),true);
    $id=filter_var($input['project']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
    $revision=filter_var($input['revision']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
    if(!$id||!$revision)pdg_answer(422,['error'=>'invalid_project']);
    electric_board_registry($db);
    if(in_array($input['action']??'',['publish','revoke'],true)){
        board_publications($db);
        $db->beginTransaction();
        $project=pdg_my_project_owned($db,$user,$id,true);
        if(!$project||$project['editor']!=='electric'||$project['archived']){
            $db->rollBack();pdg_answer(404,['error'=>'not_found']);
        }
        if($input['action']==='revoke'){
            $db->prepare('DELETE FROM pdg_board_publications WHERE project_id=?')->execute([$id]);
            $db->commit();pdg_answer(200,['revoked'=>true]);
        }
        $q=$db->prepare('SELECT 1 FROM pdg_electric_board_registry WHERE project_id=? AND revision=?');
        $q->execute([$id,$revision]);
        if(!$q->fetchColumn()||(int)$project['revision']!==$revision||empty(json_decode($project['snapshot'],true)['items'])){
            $db->rollBack();pdg_answer(409,['error'=>'revision_changed']);
        }
        $db->prepare('INSERT INTO pdg_board_publications(project_id,revision,token) VALUES(?,?,?)
            ON DUPLICATE KEY UPDATE revision=VALUES(revision),published_at=CURRENT_TIMESTAMP')->execute([$id,$revision,bin2hex(random_bytes(24))]);
        $q=$db->prepare('SELECT token FROM pdg_board_publications WHERE project_id=?');
        $q->execute([$id]);$token=$q->fetchColumn();
        $db->commit();pdg_answer(200,['url'=>'/api/electric-board.php?drawing='.$token]);
    }
    if(($input['action']??'')==='attach'){
        $solar=filter_var($input['solar']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
        if(!$solar||$solar===$id)pdg_answer(422,['error'=>'invalid_project']);
        electric_board_links($db);
        $db->beginTransaction();
        $electric=pdg_my_project_owned($db,$user,$id,true);
        $target=pdg_my_project_owned($db,$user,$solar,true);
        if(!$electric||$electric['editor']!=='electric'||$electric['archived']||
            !$target||$target['editor']!=='solar'||$target['archived']){
            $db->rollBack();pdg_answer(404,['error'=>'not_found']);
        }
        $q=$db->prepare('SELECT 1 FROM pdg_electric_board_registry WHERE project_id=? AND revision=?');
        $q->execute([$id,$revision]);
        if(!$q->fetchColumn()){$db->rollBack();pdg_answer(409,['error'=>'revision_not_registered']);}
        $q=$db->prepare('INSERT INTO pdg_electric_solar_links(solar_id,electric_id,revision) VALUES(?,?,?)
            ON DUPLICATE KEY UPDATE revision=VALUES(revision)');
        $q->execute([$solar,$id,$revision]);
        $db->commit();
        pdg_answer(200,['number'=>electric_board_number($id),'revision'=>$revision]);
    }
    $db->beginTransaction();
    $project=pdg_my_project_owned($db,$user,$id,true);
    if(!$project||$project['editor']!=='electric'||$project['archived']){ $db->rollBack();pdg_answer(404,['error'=>'not_found']); }
    if((int)$project['revision']!==$revision){$db->rollBack();pdg_answer(409,['error'=>'revision_changed']);}
    pdg_my_project_history($db,$project);
    $q=$db->prepare('SELECT public_key FROM pdg_electric_board_registry WHERE project_id=? AND revision=?');
    $q->execute([$id,$revision]);
    $key=$q->fetchColumn();
    if(!$key){
        $key=bin2hex(random_bytes(16));
        $q=$db->prepare('INSERT INTO pdg_electric_board_registry(project_id,revision,public_key) VALUES(?,?,?)');
        $q->execute([$id,$revision,$key]);
    }
    $db->commit();
    $number=electric_board_number($id);
    $query=http_build_query(['board'=>$number,'revision'=>$revision,'key'=>$key]);
    pdg_answer(200,['number'=>$number,'revision'=>$revision,'url'=>'/api/electric-board.php?'.$query]);
} catch(Throwable $error) {
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    error_log('PDG Electric board registry: '.get_class($error));
    pdg_answer(503,['error'=>'service_unavailable']);
}
