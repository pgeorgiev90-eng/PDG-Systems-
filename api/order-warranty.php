<?php
declare(strict_types=1);

function pdg_warranty_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pdg_order_warranty_mail (
        order_id BIGINT UNSIGNED PRIMARY KEY, created_at BIGINT NOT NULL,
        payload MEDIUMTEXT NOT NULL, sent_id VARCHAR(128) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function pdg_warranty_prepare(PDO $db, int $id): void {
    $from=getenv('PDG_WARRANTY_FROM');
    $issuer=getenv('PDG_WARRANTY_ISSUER');
    $terms=getenv('PDG_WARRANTY_TERMS');
    if (!$from || !$issuer || !$terms) return;
    $q=$db->prepare('SELECT order_id FROM pdg_order_warranty_mail WHERE order_id=?');
    $q->execute([$id]);
    if ($q->fetchColumn()) return;
    $q=$db->prepare('SELECT order_number,customer_name,email FROM pdg_orders WHERE id=?');
    $q->execute([$id]);
    $order=$q->fetch();
    if (!$order || !filter_var($order['email'], FILTER_VALIDATE_EMAIL)) return;
    $q=$db->prepare('SELECT name,code,quantity FROM pdg_order_items WHERE order_id=? ORDER BY id');
    $q->execute([$id]);
    $items=$q->fetchAll();
    if (!$items) return;
    $escape=static fn($value): string => htmlspecialchars((string)$value, ENT_QUOTES|ENT_SUBSTITUTE, 'UTF-8');
    $created=time();
    $date=(new DateTimeImmutable('@'.$created))->setTimezone(new DateTimeZone('Europe/Sofia'))->format('d.m.Y');
    $rows='';
    foreach ($items as $item) {
        $rows.='<tr><td>'.$escape($item['name']).'</td><td>'.$escape($item['code']).'</td><td>'.$escape($item['quantity']).'</td></tr>';
    }
    $card='<!doctype html><html lang="bg"><meta charset="utf-8"><title>Гаранционна карта</title>'
        .'<style>body{font:16px system-ui;max-width:760px;margin:40px auto;padding:16px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:8px;text-align:left}section{white-space:pre-wrap}</style>'
        .'<h1>Гаранционна карта</h1><p>Издател: '.$escape($issuer).'</p><p>Поръчка: '.$escape($order['order_number'])
        .'</p><p>Клиент: '.$escape($order['customer_name']).'</p><p>Издадена на: '.$date
        .'</p><table><thead><tr><th>Артикул</th><th>Код</th><th>Брой</th></tr></thead><tbody>'
        .$rows.'</tbody></table><h2>Гаранционни условия</h2><section>'.$escape($terms).'</section></html>';
    $payload=json_encode(['from'=>$from,'to'=>[$order['email']],'subject'=>'Гаранционна карта · PDG Systems',
        'text'=>'Гаранционната карта за поръчката е приложена към този имейл.',
        'attachments'=>[['filename'=>'garancionna-karta.html','content'=>base64_encode($card)]]], JSON_THROW_ON_ERROR);
    $q=$db->prepare('INSERT INTO pdg_order_warranty_mail(order_id,created_at,payload) VALUES (?,?,?)');
    $q->execute([$id,$created,$payload]);
}

function pdg_warranty_send(PDO $db, int $id): string {
    $q=$db->prepare('SELECT * FROM pdg_order_warranty_mail WHERE order_id=?');
    $q->execute([$id]);
    $row=$q->fetch();
    if (!empty($row['sent_id'])) return 'sent';
    $key=getenv('PDG_WARRANTY_MAIL_KEY');
    if (!$row || !$key || !function_exists('curl_init')) return 'pending';
    if (time()-(int)$row['created_at'] > 23*3600) return 'review';
    $curl=curl_init('https://api.resend.com/emails');
    curl_setopt_array($curl,[
        CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>$row['payload'], CURLOPT_RETURNTRANSFER=>true,
        CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>8,
        CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$key,'Content-Type: application/json','Idempotency-Key: pdg-systems-warranty/'.$id],
    ]);
    $response=curl_exec($curl);
    $status=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    if (!is_string($response) || $status<200 || $status>=300) return 'pending';
    $result=json_decode($response,true);
    if (!is_string($result['id']??null) || $result['id']==='') return 'pending';
    $q=$db->prepare('UPDATE pdg_order_warranty_mail SET sent_id=? WHERE order_id=?');
    $q->execute([$result['id'],$id]);
    return 'sent';
}
