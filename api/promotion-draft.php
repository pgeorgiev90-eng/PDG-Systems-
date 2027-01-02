<?php declare(strict_types=1); require_once __DIR__.'/promotion-dates.php'; function pdg_validate_draft(array $input,string $actor,int $nowMs): array { if($nowMs<0) throw new InvalidArgumentException('nowMs'); if(!is_string($input['title']??null))throw new InvalidArgumentException('title'); $t=trim($input['title']); if(mb_strlen($t,'UTF-8')<1||mb_strlen($t,'UTF-8')>120) throw new InvalidArgumentException('title'); $a=trim($actor); if(mb_strlen($a,'UTF-8')<1||mb_strlen($a,'UTF-8')>128) throw new InvalidArgumentException('actor'); $m=$input['mode']??''; if(!in_array($m,['amount','percent','target'],true)) throw new InvalidArgumentException('mode'); $v=$input['value']??null; if(!is_int($v)||$v<1||$v>1000000000) throw new InvalidArgumentException('value'); if($m==='percent'&&$v>10000) throw new InvalidArgumentException('percent'); $pids=$input['productIds']??[]; if(!is_array($pids)||count($pids)<1||count($pids)>500) throw new InvalidArgumentException('productIds'); if(!array_is_list($pids))throw new InvalidArgumentException('productIds list'); foreach($pids as $p){if(!is_int($p)||$p<1)throw new InvalidArgumentException('productId');} $u=array_unique($pids); if(count($u)!==count($pids)) throw new InvalidArgumentException('dup'); sort($u,SORT_NUMERIC); $f=$input['from']??''; $u2=$input['until']??''; if(!is_string($f)||!is_string($u2)) throw new InvalidArgumentException('dates'); ['startMs'=>$sMs,'endMs'=>$eMs]=pdg_promotion_dates($f,$u2); if($eMs<=$nowMs) throw new InvalidArgumentException('expired'); return ['title'=>$t,'mode'=>$m,'value'=>$v,'productIds'=>$u,'startMs'=>$sMs,'endMs'=>$eMs,'createdAtMs'=>$nowMs,'createdBy'=>$a]; }

function pdg_create_draft(PDO $db, array $input, string $actor, int $nowMs): int
{
    $v = pdg_validate_draft($input, $actor, $nowMs);
    $inTx = false;
    try {
        if ($db->inTransaction()) {
            throw new RuntimeException('Existing transaction');
        }
        $db->beginTransaction();
        $inTx = true;

        $stmt = $db->prepare(
            'INSERT INTO pdg_promotions(title,starts_at_ms,ends_at_ms,mode,value,status,created_at_ms,created_by) VALUES(?,?,?,?,?,\'draft\',?,?)'
        );
        $stmt->execute([
            $v['title'], $v['startMs'], $v['endMs'],
            $v['mode'], $v['value'], $v['createdAtMs'], $v['createdBy']
        ]);
        $id = (int) $db->lastInsertId();
        if ($id <= 0) {
            throw new RuntimeException('Insert failed');
        }

        $pids = $v['productIds'];
        sort($pids);

        $sel = $db->prepare('SELECT id FROM products WHERE id=? AND active=1 FOR UPDATE');
        $ins = $db->prepare(
            'INSERT INTO pdg_promotion_items(promotion_id,product_id,state) VALUES(?,?,?)'
        );
        foreach ($pids as $pid) {
            $sel->execute([$pid]);
            if (!$sel->fetch()) {
                throw new InvalidArgumentException("Product {$pid} not found or inactive");
            }
            $ins->execute([$id, $pid, 'pending']);
        }

        $db->commit();
        $inTx = false;
        return $id;
    } catch (Throwable $e) {
        if ($inTx && $db->inTransaction()) {
            $db->rollBack();
        }
        throw $e;
    }
}
