<?php
declare(strict_types=1);
require __DIR__.'/admin-common.php';
require __DIR__.'/smartucf.php';

function pdg_smartucf_invoice_file($file): array
{
    $name = $file['fileName'] ?? null;
    $content = $file['fileContent'] ?? null;
    if (!is_string($name) || !preg_match('/^[^\/\\\\\x00-\x1f]+\.pdf$/iD', $name) || strlen($name)>255 ||
        !is_string($content) || strlen($content)>2796204) {
        pdg_answer(422, ['error'=>'invalid_invoice']);
    }
    $bytes = base64_decode($content, true);
    if ($bytes === false || strlen($bytes)>2097152 || strncmp($bytes, '%PDF-', 5)!==0 ||
        base64_encode($bytes)!==$content) pdg_answer(422, ['error'=>'invalid_invoice']);
    return ['fileName'=>$name, 'fileContent'=>$content];
}

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') pdg_answer(405, ['error'=>'method_not_allowed']);
    [$db] = pdg_admin_session();
    session_write_close();
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0)>5600000) pdg_answer(413, ['error'=>'invoice_too_large']);
    $raw = file_get_contents('php://input', false, null, 0, 5600001);
    if (strlen($raw)>5600000) pdg_answer(413, ['error'=>'invoice_too_large']);
    $input = json_decode($raw, true);
    $id = $input['id'] ?? null;
    $invoiceNo = $input['invoiceNo'] ?? null;
    if (!is_int($id) || $id<1 || !is_string($invoiceNo) || trim($invoiceNo)==='' || mb_strlen($invoiceNo)>255) {
        pdg_answer(422, ['error'=>'invalid_invoice']);
    }
    $bank = smartucf_systems_application_settings();
    $q = $db->prepare('SELECT * FROM pdg_smartucf_applications WHERE order_id=?');
    $q->execute([$id]);
    $row = $q->fetch();
    if (!$bank || !$row) pdg_answer(404, ['error'=>'financing_not_found']);
    if ($row['invoice_state']!=='') pdg_answer(409, ['error'=>'invoice_review_required']);
    $payload = ['orderNo'=>$row['bank_order_no'], 'invoiceNo'=>trim($invoiceNo),
        'invoiceFile'=>pdg_smartucf_invoice_file($input['invoiceFile'] ?? null)];
    if (isset($input['initialPaymentInvoiceFile'])) {
        $payload['initialPaymentInvoiceFile'] = pdg_smartucf_invoice_file($input['initialPaymentInvoiceFile']);
    }
    if (smartucf_systems_refresh($db, $bank, $row)['status']!=='60') pdg_answer(409, ['error'=>'contract_required']);
    $q = $db->prepare("UPDATE pdg_smartucf_applications SET invoice_state='pending' WHERE order_id=? AND invoice_state=''");
    $q->execute([$id]);
    if (!$q->rowCount()) pdg_answer(409, ['error'=>'invoice_review_required']);
    try {
        smartucf_systems_post($bank, $bank['INVOICE_URL'], $payload);
        $q = $db->prepare("UPDATE pdg_smartucf_applications SET invoice_state='sent' WHERE order_id=?");
        $q->execute([$id]);
    } catch (Throwable $e) {
        $q = $db->prepare("UPDATE pdg_smartucf_applications SET invoice_state='review' WHERE order_id=?");
        $q->execute([$id]);
        pdg_answer(503, ['error'=>'invoice_review_required']);
    }
    pdg_answer(200, ['ok'=>true]);
} catch (Throwable $e) {
    pdg_answer(503, ['error'=>'financing_unavailable']);
}
