<?php
declare(strict_types=1);
require __DIR__.'/admin-common.php';
require __DIR__.'/smartucf.php';
require_once __DIR__.'/commerce-common.php';
require_once __DIR__.'/order-warranty.php';
require_once __DIR__.'/order-installation.php';
try {
    [$db,$admin]=pdg_admin_session();
    $db->exec(file_get_contents(dirname(__DIR__).'/database/orders-schema.sql'));
    pdg_commerce_schema($db);
    smartucf_systems_sync_schema($db);
    pdg_warranty_schema($db);
    pdg_installation_events_schema($db);
    if ($_SERVER['REQUEST_METHOD']==='POST') {
        if ((int)($_SERVER['CONTENT_LENGTH']??0)>2048) pdg_answer(413,['error'=>'invalid_input']);
        $input=json_decode(file_get_contents('php://input',false,null,0,2049),true);
        if (($input['syncFinancing'] ?? null) === true) {
            session_write_close();
            pdg_answer(200, smartucf_systems_sync($db));
        }
        $id=$input['id']??null;$status=$input['status']??null;
        if (is_int($id) && $id>0 && ($input['refreshFinancing'] ?? null) === true) {
            $bank = smartucf_systems_status_settings();
            $q = $db->prepare('SELECT * FROM pdg_smartucf_applications WHERE order_id=?');
            $q->execute([$id]);
            $application = $q->fetch();
            if (!$bank || !$application) pdg_answer(404, ['error'=>'financing_not_found']);
            session_write_close();
            pdg_answer(200, smartucf_systems_refresh($db, $bank, $application));
        }
        if (is_int($id) && $id>0 && is_string($input['installationAt']??null)) {
            $db->beginTransaction();
            pdg_schedule_installation($db,$id,$input['installationAt']);
            $db->commit();
            pdg_answer(200,['ok'=>true]);
        }
        if (!is_int($id)||$id<1||!in_array($status,['new','confirmed','processing','shipped','completed','cancelled'],true)) pdg_answer(422,['error'=>'invalid_input']);
        $db->beginTransaction();
        $q=$db->prepare('SELECT status FROM pdg_orders WHERE id=? FOR UPDATE');$q->execute([$id]);
        $oldStatus=$q->fetchColumn();
        if(!$oldStatus){$db->rollBack();pdg_answer(404,['error'=>'not_found']);}
        if ($status==='shipped' && $oldStatus!=='shipped') {
            $q=$db->prepare('SELECT status FROM pdg_smartucf_applications WHERE order_id=? FOR UPDATE');
            $q->execute([$id]);
            $bankStatus=$q->fetchColumn();
            if ($bankStatus!==false && !in_array($bankStatus,['60','65'],true)) {
                $db->rollBack();
                pdg_answer(409,['error'=>'financing_contract_required']);
            }
        }
        pdg_adjust_order_stock($db,$id,$status!=='cancelled');
        $q=$db->prepare('UPDATE pdg_orders SET status=? WHERE id=?');$q->execute([$status,$id]);
        if ($status==='shipped') pdg_warranty_prepare($db,$id);
        $db->commit();
        pdg_answer(200,['ok'=>true,'warranty'=>$status==='shipped' ? pdg_warranty_send($db,$id) : null]);
    }
    if ($_SERVER['REQUEST_METHOD']!=='GET') pdg_answer(405,['error'=>'method_not_allowed']);
    if (isset($_GET['installationMonth'])) {
        if ($admin !== (int)$db->query("SELECT MIN(id) FROM pdg_users WHERE role='admin'")->fetchColumn())
            pdg_answer(403, ['error'=>'forbidden']);
        $month = $_GET['installationMonth'];
        if (!is_string($month) || !preg_match('/^\d{4}-(0[1-9]|1[0-2])$/D', $month))
            pdg_answer(422, ['error'=>'invalid_month']);
        $row = $db->query('SELECT payload, UNIX_TIMESTAMP(updated) AS updated FROM pdg_ops_snapshot WHERE id=1')->fetch();
        if (!$row || time() - (int)$row['updated'] > 120) pdg_answer(503, ['error'=>'ops_unavailable']);
        $snapshot = json_decode($row['payload'], true, 512, JSON_THROW_ON_ERROR);
        $slots = [];
        foreach (array_merge($snapshot['orders'], $snapshot['tasks']) as $event) {
            $day = $event['due_date'] ?? '';
            if (!empty($event['completed_at']) || !str_starts_with($day, $month.'-')) continue;
            $time = $event['visit_time'] ?? '';
            $slots[$day.'T'.$time] = ['date'=>$day, 'time'=>$time];
        }
        ksort($slots);
        pdg_answer(200, ['slots'=>array_values($slots)]);
    }
    $id=filter_input(INPUT_GET,'id',FILTER_VALIDATE_INT);
    if ($id) {
        $q=$db->prepare('SELECT id,order_number,customer_name,email,phone,city,address,notes,subtotal_cents,vat_cents,total_cents,currency,status,created_at FROM pdg_orders WHERE id=?');$q->execute([$id]);$order=$q->fetch();
        if (!$order) pdg_answer(404,['error'=>'not_found']);
        $q=$db->prepare('SELECT product_id,code,name,quantity,unit_cents,line_cents FROM pdg_order_items WHERE order_id=? ORDER BY id');$q->execute([$id]);
        $items=$q->fetchAll();
        $q=$db->prepare('SELECT scheduled_for FROM pdg_order_installations WHERE order_id=? ORDER BY id DESC LIMIT 1');
        $q->execute([$id]);
        $at=$q->fetchColumn();
        $order['installation_at']=$at ? str_replace(' ','T',substr($at,0,16)) : '';
        $q=$db->prepare('SELECT f.bank_order_no,f.status,f.message,f.invoice_state,s.checked AS last_checked,s.error AS sync_error,n.state AS notification_state
          FROM pdg_smartucf_applications f LEFT JOIN pdg_smartucf_sync s ON s.order_id=f.order_id
          LEFT JOIN pdg_smartucf_notices n ON n.order_id=f.order_id AND n.bank_status=f.status WHERE f.order_id=?');
        $q->execute([$id]);
        $financing=$q->fetch() ?: null;
        $q=$db->prepare('SELECT payment_method FROM pdg_order_payments WHERE order_id=?');$q->execute([$id]);$selected=$q->fetchColumn();
        $order['payment_method']=$financing ? 'unicredit' : (in_array($selected,['cash_on_delivery','bank_transfer'],true)?$selected:'direct');
        pdg_answer(200,['order'=>$order,'items'=>$items,'installationAvailability'=>$admin===(int)$db->query("SELECT MIN(id) FROM pdg_users WHERE role='admin'")->fetchColumn(),'financing'=>$financing]);
    }
    // A linked application is authoritative, also for older orders and failed bank starts.
    // The absence of an application means direct payment is to be arranged, not that it is paid.
    $payment=$_GET['payment']??'';
    if (!in_array($payment,['','direct','cash_on_delivery','bank_transfer','unicredit'],true)) pdg_answer(422,['error'=>'invalid_payment_filter']);
    $join=' FROM pdg_orders o LEFT JOIN pdg_smartucf_applications f ON f.order_id=o.id LEFT JOIN pdg_order_payments p ON p.order_id=o.id LEFT JOIN pdg_smartucf_sync s ON s.order_id=o.id LEFT JOIN pdg_smartucf_notices n ON n.order_id=o.id AND n.bank_status=f.status';
    $paymentExpression="CASE WHEN f.order_id IS NOT NULL THEN 'unicredit' WHEN p.payment_method IN ('cash_on_delivery','bank_transfer') THEN p.payment_method ELSE 'direct' END";
    // Values come exclusively from the validated allowlist above.
    $where=$payment!=='' ? ' WHERE '.$paymentExpression." = '".$payment."'" : '';
    $total=(int)$db->query('SELECT COUNT(*)'.$join.$where)->fetchColumn();
    $page=max(1,min(100000,(int)($_GET['page']??1),max(1,(int)ceil($total/30))));
    $offset=($page-1)*30;
    $orders=$db->query("SELECT o.id,o.order_number,o.customer_name,o.total_cents,o.currency,o.status,o.created_at,
      $paymentExpression AS payment_method,
      f.bank_order_no,f.status AS financing_status,f.message AS financing_message,f.invoice_state,s.checked AS last_checked,s.error AS sync_error,n.state AS notification_state"
      .$join.$where.' ORDER BY o.id DESC LIMIT 30 OFFSET '.$offset)->fetchAll();
    $stats=$db->query("SELECT $paymentExpression AS method,
      COUNT(*) AS total,COALESCE(SUM(o.total_cents),0) AS cents,
      SUM(CASE WHEN f.bank_order_no LIKE 'S%' THEN 1 ELSE 0 END) AS test_total"
      .$join." WHERE o.status<>'cancelled' GROUP BY method")->fetchAll();
    pdg_answer(200,['orders'=>$orders,'page'=>$page,'total'=>$total,'payment_stats'=>$stats]);
} catch (InvalidArgumentException $e) {if(isset($db)&&$db->inTransaction())$db->rollBack();pdg_answer(409,['error'=>$e->getMessage()]);}
catch (Throwable $e) {if(isset($db)&&$db->inTransaction())$db->rollBack();pdg_answer(503,['error'=>'service_unavailable']);}
