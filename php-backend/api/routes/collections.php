<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';
require_once __DIR__ . '/../utils/idempotency.php';

function handleGetBulkSummary() {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->query("
            SELECT 
                c.collection_group,
                MIN(c.payment_date) as payment_date,
                MIN(c.created_at) as created_at,
                COUNT(DISTINCT c.loan_id) as total_loans,
                SUM(c.amount_received) as total_amount,
                SUM(c.amount_cash) as total_cash,
                SUM(c.amount_upi) as total_upi,
                SUM(IFNULL(c.amount_excess, 0.00)) as total_excess,
                MIN(c.payment_mode) as payment_mode,
                MIN(c.remarks) as remarks,
                MAX(u.name) as created_by_name,
                MAX(c.paid_by_nominee_id) as nominee_id,
                MAX(COALESCE(NULLIF(TRIM(c.paid_by_nominee_name), ''), NULLIF(TRIM(cust.nominee_name), ''), nom.name)) as nominee_name
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN users u ON c.created_by = u.id
            WHERE c.collection_group IS NOT NULL AND c.is_deleted = 0
            GROUP BY c.collection_group
            ORDER BY MIN(c.created_at) ASC, MIN(c.id) ASC
        ");
        $groups = $stmt->fetchAll();

        // Fetch the items of all listed groups in one query
        $itemsByGroup = [];
        if (!empty($groups)) {
            $codes = array_column($groups, 'collection_group');
            $inClause = implode(',', array_fill(0, count($codes), '?'));
            $itemStmt = $pdo->prepare("
                SELECT 
                    c.id, c.collection_group, c.loan_id, c.emi_schedule_id, c.amount_received, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0.00) as amount_excess,
                    IFNULL(c.document_charges, 0.00) as document_charges, c.payment_mode, c.payment_date, c.created_at,
                    c.paid_by_nominee_id, c.paid_by_nominee_name,
                    COALESCE(NULLIF(TRIM(c.paid_by_nominee_name), ''), NULLIF(TRIM(cust.nominee_name), ''), nom.name) as nominee_name,
                    l.loan_code, cust.name as customer_name, cust.customer_code, cust.mobile, es.installment_number
                FROM collections c
                JOIN loans l ON c.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                LEFT JOIN customers nom ON cust.nominee_id = nom.id
                JOIN emi_schedules es ON c.emi_schedule_id = es.id
                WHERE c.collection_group IN ($inClause) AND c.is_deleted = 0
                ORDER BY c.created_at ASC, c.id ASC
            ");
            $itemStmt->execute($codes);
            foreach ($itemStmt->fetchAll() as $item) {
                $item['amount_received'] = (float)$item['amount_received'];
                $item['amount_cash'] = (float)$item['amount_cash'];
                $item['amount_upi'] = (float)$item['amount_upi'];
                $item['amount_excess'] = (float)$item['amount_excess'];
                $item['document_charges'] = (float)$item['document_charges'];
                $itemsByGroup[$item['collection_group']][] = $item;
            }
        }

        foreach ($groups as $gi => $g) {
            $g['total_loans'] = (int)$g['total_loans'];
            $g['total_amount'] = (float)$g['total_amount'];
            $g['total_cash'] = (float)$g['total_cash'];
            $g['total_upi'] = (float)$g['total_upi'];
            $g['total_excess'] = (float)$g['total_excess'];
            $g['items'] = isset($itemsByGroup[$g['collection_group']]) ? $itemsByGroup[$g['collection_group']] : [];
            $groups[$gi] = $g;
        }

        echo json_encode($groups);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleCreateCollection() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $loan_id = isset($body['loan_id']) ? (int)$body['loan_id'] : null;
    $emi_schedule_id = isset($body['emi_schedule_id']) ? (int)$body['emi_schedule_id'] : null;
    $amount_received = isset($body['amount_received']) ? (float)$body['amount_received'] : null;
    $amount_cash = isset($body['amount_cash']) ? (float)$body['amount_cash'] : 0.00;
    $amount_upi = isset($body['amount_upi']) ? (float)$body['amount_upi'] : 0.00;
    $amount_excess = isset($body['amount_excess']) ? (float)$body['amount_excess'] : 0.00;
    $payment_mode = isset($body['payment_mode']) ? trim($body['payment_mode']) : '';
    $payment_date = isset($body['payment_date']) ? trim($body['payment_date']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;
    $document_charges = isset($body['document_charges']) ? (float)$body['document_charges'] : 0.00;

    if (!$loan_id || !$emi_schedule_id || $amount_received === null || $amount_received <= 0 || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (loan_id, emi_schedule_id, amount_received, payment_mode, payment_date) are required"]);
        return;
    }

    if ($amount_received < $document_charges) {
        http_response_code(400);
        echo json_encode(["error" => "Total Amount Received cannot be less than Document Charges"]);
        return;
    }

    $totalSplit = $amount_cash + $amount_upi + $amount_excess;
    if (abs($amount_received - $totalSplit) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of Cash, UPI, and Excess Balance amounts must equal Total Amount Received"]);
        return;
    }

    try {
        $idemKey = getIdempotencyKeyFromRequest($body);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', '/api/collections', computeIdempotencyHash('POST', '/api/collections', $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // Get loan row for excess balance check
        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$loan_id]);
        $loan = $stmt->fetch();
        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan not found"]);
            return;
        }

        $currentExcess = (float)($loan['excess_balance'] ?? 0);
        if ($amount_excess > 0 && $amount_excess > $currentExcess + 0.01) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => "Insufficient excess balance available on this loan (Available: ₹" . number_format($currentExcess, 2) . ")"]);
            return;
        }

        // Get schedule row with locking
        $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE id = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$emi_schedule_id]);
        $schedule = $stmt->fetch();

        if (!$schedule) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "EMI schedule not found"]);
            return;
        }

        if ($schedule['status'] === 'paid') {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["error" => "This installment is already fully paid"]);
            return;
        }

        // Add collection log
        $stmt = $pdo->prepare("
            INSERT INTO collections 
            (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, document_charges, payment_mode, payment_date, remarks, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$loan_id, $emi_schedule_id, $amount_received, $amount_cash, $amount_upi, $amount_excess, $document_charges, $payment_mode, $payment_date, $remarks, $payload['userId']]);
        $collectionId = (int)$pdo->lastInsertId();

        // Allocate EMI payment: selected EMI first, then chronologically to unpaid EMIs, then excess_balance
        $emiPayment = max(0.00, round($amount_received - $document_charges, 2));
        $allocResult = allocatePaymentToLoanSchedules(
            $pdo,
            $loan_id,
            $schedule,
            $emiPayment,
            $payment_date,
            $payload['userId']
        );
        $newStatus = $allocResult['selected_status'];
        $surplusOverpaid = $allocResult['surplus_to_excess'];

        // Update loan excess balance: subtract amount_excess used, add surplus overpaid after all EMIs settled
        $updatedExcessBalance = max(0.00, round($currentExcess - $amount_excess + $surplusOverpaid, 2));
        $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
        $stmt->execute([$updatedExcessBalance, $payload['userId'], $loan_id]);

        updateLoanCompletionStatus($pdo, $loan_id, $payload['userId']);

        // Write to audit log
        $stmt = $pdo->prepare("
            SELECT l.loan_code, c.name 
            FROM loans l 
            JOIN customers c ON l.customer_id = c.id 
            WHERE l.id = ?
        ");
        $stmt->execute([$loan_id]);
        $loanDetails = $stmt->fetch();
        $loanCode = $loanDetails ? $loanDetails['loan_code'] : 'Unknown';
        $custName = $loanDetails ? $loanDetails['name'] : 'Unknown';

        logActivity($pdo, $payload['userId'], 'Payment Collected', "Collected ₹{$amount_received} ({$payment_mode}) from {$custName} for loan {$loanCode}");

        $responseData = [
            "message" => "Payment collected successfully",
            "new_status" => $newStatus,
            "excess_balance" => $updatedExcessBalance,
            "collection_id" => $collectionId,
            "receipt_no" => receiptNumberFor(null, $collectionId)
        ];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleBulkCreateCollection() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $payments = isset($body['payments']) ? $body['payments'] : [];
    $total_amount_received = isset($body['total_amount_received']) ? (float)$body['total_amount_received'] : 0.00;
    $amount_cash = isset($body['amount_cash']) ? (float)$body['amount_cash'] : 0.00;
    $amount_upi = isset($body['amount_upi']) ? (float)$body['amount_upi'] : 0.00;
    $amount_excess = isset($body['amount_excess']) ? (float)$body['amount_excess'] : 0.00;
    $payment_mode = isset($body['payment_mode']) ? trim($body['payment_mode']) : '';
    $payment_date = isset($body['payment_date']) ? trim($body['payment_date']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;

    $paid_by_nominee_id = isset($body['nominee_id']) && (int)$body['nominee_id'] > 0 ? (int)$body['nominee_id'] : null;
    $paid_by_nominee_name = null;

    if (empty($payments) || $total_amount_received <= 0 || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "Payments list, total amount, mode, and date are required"]);
        return;
    }

    $totalSplit = $amount_cash + $amount_upi + $amount_excess;
    if (abs($total_amount_received - $totalSplit) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of Cash, UPI, and Excess split amounts must equal Total Amount Received"]);
        return;
    }

    // Verify sum of individual payments matches total_amount_received and prevent duplicate schedules
    $paymentsSum = 0;
    $seenScheduleIds = [];
    foreach ($payments as $p) {
        $schedId = isset($p['emi_schedule_id']) ? (int)$p['emi_schedule_id'] : 0;
        if ($schedId <= 0) {
            http_response_code(400);
            echo json_encode(["error" => "Each payment must include a valid emi_schedule_id"]);
            return;
        }
        if (isset($seenScheduleIds[$schedId])) {
            http_response_code(400);
            echo json_encode(["error" => "Duplicate installment (schedule ID {$schedId}) in bulk payment submission"]);
            return;
        }
        $seenScheduleIds[$schedId] = true;
        $paymentsSum += (float)$p['amount_received'];
    }
    if (abs($total_amount_received - $paymentsSum) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of individual payments (" . $paymentsSum . ") must equal Total Amount Received (" . $total_amount_received . ")"]);
        return;
    }

    try {
        $idemKey = getIdempotencyKeyFromRequest($body);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', '/api/collections/bulk', computeIdempotencyHash('POST', '/api/collections/bulk', $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $bulkGroupCode = "BULK-" . time() . "-" . rand(1000, 9999);
        $allocatedCash = 0;
        $allocatedExcess = 0;
        $numPayments = count($payments);

        // Resolve canonical nominee name from DB when nominee_id is selected (never store raw search text)
        $nomineeNameCache = [];
        $resolveNomineeName = function ($nomId) use ($pdo, &$nomineeNameCache) {
            if (!$nomId) return null;
            if (array_key_exists($nomId, $nomineeNameCache)) return $nomineeNameCache[$nomId];
            $ns = $pdo->prepare("SELECT name FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
            $ns->execute([$nomId]);
            $name = $ns->fetchColumn();
            $nomineeNameCache[$nomId] = ($name !== false && trim((string)$name) !== '') ? trim((string)$name) : null;
            return $nomineeNameCache[$nomId];
        };
        if ($paid_by_nominee_id) {
            $paid_by_nominee_name = $resolveNomineeName($paid_by_nominee_id);
            if ($paid_by_nominee_name === null) {
                $paid_by_nominee_id = null;
            }
        }

        $batchScheduleIds = array_map('intval', array_keys($seenScheduleIds));
        $touchedLoanIds = [];

        for ($i = 0; $i < $numPayments; $i++) {
            $p = $payments[$i];
            $loan_id = (int)$p['loan_id'];
            $emi_schedule_id = (int)$p['emi_schedule_id'];
            $amt = (float)$p['amount_received'];
            $p_excess_used = isset($p['amount_excess']) ? (float)$p['amount_excess'] : 0.00;
            $doc_charges = isset($p['document_charges']) ? max(0.00, (float)$p['document_charges']) : 0.00;
            if ($doc_charges > $amt + 0.001) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Document charges cannot be more than the amount received for a payment"]);
                return;
            }
            $p_nom_id = isset($p['nominee_id']) && (int)$p['nominee_id'] > 0 ? (int)$p['nominee_id'] : $paid_by_nominee_id;
            $p_nom_name = $p_nom_id ? $resolveNomineeName($p_nom_id) : null;
            if ($p_nom_name === null) {
                $p_nom_id = null;
            }

            // Fetch loan with locking
            $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE");
            $stmt->execute([$loan_id]);
            $loan = $stmt->fetch();

            if (!$loan) {
                $pdo->rollBack();
                http_response_code(404);
                echo json_encode(["error" => "Loan ID {$loan_id} not found"]);
                return;
            }

            $currentExcess = (float)($loan['excess_balance'] ?? 0);
            if ($p_excess_used > 0 && $p_excess_used > $currentExcess + 0.01) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Insufficient loan excess balance for loan code {$loan['loan_code']} (Available: ₹{$currentExcess})"]);
                return;
            }

            // Get schedule row with locking
            $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE id = ? AND is_deleted = 0 FOR UPDATE");
            $stmt->execute([$emi_schedule_id]);
            $schedule = $stmt->fetch();

            if (!$schedule) {
                $pdo->rollBack();
                http_response_code(404);
                echo json_encode(["error" => "EMI schedule ID {$emi_schedule_id} not found"]);
                return;
            }

            if ($schedule['status'] === 'paid') {
                $pdo->rollBack();
                http_response_code(409);
                echo json_encode(["error" => "Installment #{$schedule['installment_number']} for loan ID {$loan_id} is already fully paid"]);
                return;
            }

            // Calculate cash, UPI, and excess split for this payment
            $p_cash = 0.00;
            $p_upi = 0.00;

            if ($payment_mode === 'Cash') {
                $p_cash = $amt;
                $p_upi = 0.00;
                $p_excess_used = 0.00;
            } elseif ($payment_mode === 'UPI') {
                $p_cash = 0.00;
                $p_upi = $amt;
                $p_excess_used = 0.00;
            } elseif ($payment_mode === 'Excess Balance') {
                $p_cash = 0.00;
                $p_upi = 0.00;
                $p_excess_used = $amt;
            } else { // Split or custom excess per loan
                if ($p_excess_used > 0) {
                    $remAmt = max(0, $amt - $p_excess_used);
                    $p_cash = round($amount_cash * ($remAmt / max(1, $total_amount_received - $amount_excess)), 2);
                    $p_upi = $remAmt - $p_cash;
                } else {
                    if ($i === $numPayments - 1) {
                        $p_cash = max(0.00, round($amount_cash - $allocatedCash, 2));
                    } else {
                        $p_cash = round($amount_cash * ($amt / $total_amount_received), 2);
                        $allocatedCash += $p_cash;
                    }
                    $p_upi = max(0.00, round($amt - $p_cash, 2));
                }
            }

            // Insert collection
            $stmt = $pdo->prepare("
                INSERT INTO collections 
                (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, document_charges, payment_mode, payment_date, remarks, collection_group, paid_by_nominee_id, paid_by_nominee_name, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([
                $loan_id, 
                $emi_schedule_id, 
                $amt, 
                $p_cash, 
                $p_upi, 
                $p_excess_used,
                $doc_charges,
                $payment_mode, 
                $payment_date, 
                $remarks, 
                $bulkGroupCode, 
                $p_nom_id,
                $p_nom_name,
                $payload['userId']
            ]);

            // Allocate EMI payment: selected EMI first, then chronologically to unpaid EMIs (skipping schedules explicitly targeted in this batch), then excess_balance
            $emiPayment = max(0.00, round($amt - $doc_charges, 2));
            $allocResult = allocatePaymentToLoanSchedules(
                $pdo,
                $loan_id,
                $schedule,
                $emiPayment,
                $payment_date,
                $payload['userId'],
                $batchScheduleIds
            );
            $surplusOverpaid = $allocResult['surplus_to_excess'];

            // Update loan excess balance
            $updatedExcessBalance = max(0.00, round($currentExcess - $p_excess_used + $surplusOverpaid, 2));
            $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
            $stmt->execute([$updatedExcessBalance, $payload['userId'], $loan_id]);
            $touchedLoanIds[$loan_id] = true;

            // Write to audit log for each collection
            $stmt = $pdo->prepare("
                SELECT l.loan_code, c.name 
                FROM loans l 
                JOIN customers c ON l.customer_id = c.id 
                WHERE l.id = ?
            ");
            $stmt->execute([$loan_id]);
            $loanDetails = $stmt->fetch();
            $loanCode = $loanDetails ? $loanDetails['loan_code'] : 'Unknown';
            $custName = $loanDetails ? $loanDetails['name'] : 'Unknown';

            logActivity($pdo, $payload['userId'], 'Payment Collected (Bulk)', "Collected ₹{$amt} ({$payment_mode}) from {$custName} for loan {$loanCode} (Bulk Code: {$bulkGroupCode})");
        }

        foreach (array_keys($touchedLoanIds) as $touchedLoanId) {
            updateLoanCompletionStatus($pdo, (int)$touchedLoanId, $payload['userId']);
        }

        $responseData = [
            "message" => "Bulk payments collected successfully", 
            "bulk_group" => $bulkGroupCode,
            "receipt_no" => receiptNumberFor($bulkGroupCode, null)
        ];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function computeEmiScheduleStatus($newPaidAmount, $amountDue) {
    if ($newPaidAmount >= $amountDue - 0.01) {
        return 'paid';
    }
    if ($newPaidAmount > 0.005) {
        return 'partially_paid';
    }
    return 'pending';
}

function updateLoanCompletionStatus($pdo, $loanId, $userId) {
    $stmt = $pdo->prepare("SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0");
    $stmt->execute([$loanId]);
    $allSchedules = $stmt->fetchAll(PDO::FETCH_COLUMN);
    if (empty($allSchedules)) {
        return;
    }
    foreach ($allSchedules as $status) {
        if ($status !== 'paid') {
            return;
        }
    }
    $stmt = $pdo->prepare("
        UPDATE loans
        SET status = 'completed',
            completed_at = COALESCE(completed_at, NOW()),
            is_recycled = 1,
            recycled_at = COALESCE(recycled_at, NOW()),
            recycled_by = NULL,
            recycle_reason = COALESCE(recycle_reason, 'auto_completed'),
            original_status = 'completed',
            updated_by = ?
        WHERE id = ?
    ");
    $stmt->execute([$userId, $loanId]);
}

/**
 * Allocates an EMI payment (excluding document charges) to the selected schedule first,
 * then cascades chronologically to subsequent (and any other unpaid) schedules of the same loan.
 * Only any remaining amount after all scheduled unpaid EMIs are settled goes to excess_balance.
 */
function allocatePaymentToLoanSchedules($pdo, $loanId, $selectedSchedule, $emiPayment, $paymentDate, $userId, $skipScheduleIds = []) {
    $selectedId = (int)$selectedSchedule['id'];
    $selectedPaid = (float)$selectedSchedule['amount_paid'];
    $selectedDue = (float)$selectedSchedule['amount_due'];
    $selectedStatus = $selectedSchedule['status'];

    if ($emiPayment <= 0.005) {
        return [
            'selected_status' => computeEmiScheduleStatus($selectedPaid, $selectedDue),
            'surplus_to_excess' => 0.00,
        ];
    }

    $remaining = $emiPayment;
    $remDue = max(0.00, round($selectedDue - $selectedPaid, 2));
    $paidToSelected = min($remaining, $remDue);
    $remaining = round($remaining - $paidToSelected, 2);

    if ($paidToSelected > 0.005) {
        $newPaid = round($selectedPaid + $paidToSelected, 2);
        $selectedStatus = computeEmiScheduleStatus($newPaid, $selectedDue);
        $stmt = $pdo->prepare("
            UPDATE emi_schedules
            SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$newPaid, $selectedStatus, $paymentDate, $userId, $selectedId]);
    } else {
        $selectedStatus = computeEmiScheduleStatus($selectedPaid, $selectedDue);
    }

    if ($remaining > 0.005) {
        $selectedInstNo = (int)$selectedSchedule['installment_number'];
        $stmt = $pdo->prepare("
            SELECT * FROM emi_schedules
            WHERE loan_id = ? AND id != ? AND is_deleted = 0 AND status != 'paid'
            ORDER BY (CASE WHEN installment_number > ? THEN 0 ELSE 1 END) ASC,
                     due_date ASC, installment_number ASC, id ASC
            FOR UPDATE
        ");
        $stmt->execute([$loanId, $selectedId, $selectedInstNo]);
        $otherSchedules = $stmt->fetchAll();

        $updStmt = $pdo->prepare("
            UPDATE emi_schedules
            SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ?
            WHERE id = ?
        ");

        foreach ($otherSchedules as $s) {
            if ($remaining <= 0.005) {
                break;
            }
            $sId = (int)$s['id'];
            if (!empty($skipScheduleIds) && in_array($sId, $skipScheduleIds, true)) {
                continue;
            }
            $sDue = (float)$s['amount_due'];
            $sPaid = (float)$s['amount_paid'];
            $sRemDue = max(0.00, round($sDue - $sPaid, 2));
            if ($sRemDue <= 0.005) {
                continue;
            }
            $alloc = min($remaining, $sRemDue);
            $remaining = round($remaining - $alloc, 2);
            $sNewPaid = round($sPaid + $alloc, 2);
            $sNewStatus = computeEmiScheduleStatus($sNewPaid, $sDue);
            $updStmt->execute([$sNewPaid, $sNewStatus, $paymentDate, $userId, $sId]);
        }
    }

    return [
        'selected_status' => $selectedStatus,
        'surplus_to_excess' => max(0.00, round($remaining, 2)),
    ];
}

function recalculateLoanSchedulesAndExcess($pdo, $loanId, $userId) {
    // 1. Reset all schedules for this loan
    $stmt = $pdo->prepare("
        UPDATE emi_schedules 
        SET amount_paid = 0.00, status = 'pending', paid_date = NULL, updated_by = ?
        WHERE loan_id = ? AND is_deleted = 0
    ");
    $stmt->execute([$userId, $loanId]);

    // 2. Reset loan excess balance and status to active
    $stmt = $pdo->prepare("
        UPDATE loans 
        SET excess_balance = 0.00, status = 'active', updated_by = ?
        WHERE id = ?
    ");
    $stmt->execute([$userId, $loanId]);

    // 3. Fetch all active collections for this loan ordered by payment_date ASC, id ASC
    $stmt = $pdo->prepare("
        SELECT * FROM collections 
        WHERE loan_id = ? AND is_deleted = 0 
        ORDER BY payment_date ASC, id ASC
    ");
    $stmt->execute([$loanId]);
    $collections = $stmt->fetchAll();

    // 4. Re-apply each collection
    foreach ($collections as $c) {
        $amount_received = (float)$c['amount_received'];
        $document_charges = (float)($c['document_charges'] ?? 0.00);
        $amount_excess = (float)$c['amount_excess'];
        $payment_date = $c['payment_date'];
        $emi_schedule_id = (int)$c['emi_schedule_id'];

        // Get loan current excess balance
        $stmt = $pdo->prepare("SELECT excess_balance FROM loans WHERE id = ? FOR UPDATE");
        $stmt->execute([$loanId]);
        $currentExcess = (float)$stmt->fetchColumn();

        // Get schedule
        $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE id = ? FOR UPDATE");
        $stmt->execute([$emi_schedule_id]);
        $schedule = $stmt->fetch();

        if (!$schedule) {
            // If the original schedule row was deleted or shifted, find earliest unpaid schedule for this loan
            $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 AND status != 'paid' ORDER BY installment_number ASC LIMIT 1");
            $stmt->execute([$loanId]);
            $schedule = $stmt->fetch();
            if ($schedule) {
                $emi_schedule_id = (int)$schedule['id'];
                $updCollStmt = $pdo->prepare("UPDATE collections SET emi_schedule_id = ? WHERE id = ?");
                $updCollStmt->execute([$emi_schedule_id, $c['id']]);
            }
        }

        if (!$schedule) {
            continue; // Safely skip rather than throwing fatal exception
        }

        // Calculate paid amount towards schedule & any surplus overpaid to excess_balance
        $emiPayment = max(0.00, $amount_received - $document_charges);
        $remDue = max(0.00, (float)$schedule['amount_due'] - (float)$schedule['amount_paid']);
        $paidToSchedule = min($emiPayment, $remDue);
        $surplusOverpaid = max(0.00, $emiPayment - $remDue);

        $newPaidAmount = (float)$schedule['amount_paid'] + $paidToSchedule;
        $newStatus = computeEmiScheduleStatus($newPaidAmount, (float)$schedule['amount_due']);

        // Update schedule (only set paid_date when an EMI amount was actually applied)
        if ($paidToSchedule > 0.005) {
            $stmt = $pdo->prepare("
                UPDATE emi_schedules 
                SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
                WHERE id = ?
            ");
            $stmt->execute([$newPaidAmount, $newStatus, $payment_date, $userId, $emi_schedule_id]);
        } else {
            $stmt = $pdo->prepare("
                UPDATE emi_schedules 
                SET amount_paid = ?, status = ?, updated_by = ? 
                WHERE id = ?
            ");
            $stmt->execute([$newPaidAmount, $newStatus, $userId, $emi_schedule_id]);
        }

        // Update loan excess balance
        $updatedExcessBalance = max(0.00, $currentExcess - $amount_excess + $surplusOverpaid);
        $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
        $stmt->execute([$updatedExcessBalance, $userId, $loanId]);
    }

    // 5. Final check if loan is now fully completed
    $stmt = $pdo->prepare("SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0");
    $stmt->execute([$loanId]);
    $allSchedules = $stmt->fetchAll(PDO::FETCH_COLUMN);

    $allPaid = true;
    foreach ($allSchedules as $status) {
        if ($status !== 'paid') {
            $allPaid = false;
            break;
        }
    }

    if (!empty($allSchedules) && $allPaid) {
        $stmt = $pdo->prepare("
            UPDATE loans
            SET status = 'completed',
                completed_at = COALESCE(completed_at, NOW()),
                is_recycled = 1,
                recycled_at = COALESCE(recycled_at, NOW()),
                recycled_by = NULL,
                recycle_reason = COALESCE(recycle_reason, 'auto_completed'),
                original_status = 'completed',
                updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$userId, $loanId]);
    }
}

function handleUpdateCollection($id) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $amount_received = isset($body['amount_received']) ? (float)$body['amount_received'] : null;
    $amount_cash = isset($body['amount_cash']) ? (float)$body['amount_cash'] : 0.00;
    $amount_upi = isset($body['amount_upi']) ? (float)$body['amount_upi'] : 0.00;
    $amount_excess = isset($body['amount_excess']) ? (float)$body['amount_excess'] : 0.00;
    $document_charges = isset($body['document_charges']) ? (float)$body['document_charges'] : 0.00;
    $payment_mode = isset($body['payment_mode']) ? trim($body['payment_mode']) : '';
    $payment_date = isset($body['payment_date']) ? trim($body['payment_date']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;

    if ($amount_received === null || $amount_received <= 0 || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (amount_received, payment_mode, payment_date) are required"]);
        return;
    }

    if ($amount_received < $document_charges) {
        http_response_code(400);
        echo json_encode(["error" => "Total Amount Received cannot be less than Document Charges"]);
        return;
    }

    $totalSplit = $amount_cash + $amount_upi + $amount_excess;
    if (abs($amount_received - $totalSplit) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of Cash, UPI, and Excess Balance amounts must equal Total Amount Received"]);
        return;
    }

    try {
        $idemKey = getIdempotencyKeyFromRequest($body);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/{$id}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'PUT', $idemEndpoint, computeIdempotencyHash('PUT', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // 1. Fetch current collection record
        $stmt = $pdo->prepare("SELECT * FROM collections WHERE id = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$id]);
        $collection = $stmt->fetch();

        if (!$collection) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Collection record not found"]);
            return;
        }

        $loanId = (int)$collection['loan_id'];
        $emi_schedule_id = isset($body['emi_schedule_id']) && $body['emi_schedule_id'] ? (int)$body['emi_schedule_id'] : (int)$collection['emi_schedule_id'];

        // 2. Update the collection record
        $stmt = $pdo->prepare("
            UPDATE collections 
            SET amount_received = ?, amount_cash = ?, amount_upi = ?, amount_excess = ?, document_charges = ?, payment_mode = ?, payment_date = ?, remarks = ?, emi_schedule_id = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$amount_received, $amount_cash, $amount_upi, $amount_excess, $document_charges, $payment_mode, $payment_date, $remarks, $emi_schedule_id, $payload['userId'], $id]);

        // 3. Recalculate
        try {
            recalculateLoanSchedulesAndExcess($pdo, $loanId, $payload['userId']);
        } catch (Exception $recErr) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => $recErr->getMessage()]);
            return;
        }

        // Fetch updated excess balance
        $stmt = $pdo->prepare("SELECT excess_balance FROM loans WHERE id = ?");
        $stmt->execute([$loanId]);
        $updatedExcess = (float)$stmt->fetchColumn();

        // Write to audit log
        logActivity($pdo, $payload['userId'], 'Payment Edited', "Edited payment ID {$id} for loan ID {$loanId}: New amount ₹{$amount_received}");

        $responseData = ["message" => "Payment updated successfully", "excess_balance" => $updatedExcess];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleUpdateBulkCollection($groupCode) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $payment_date = isset($body['payment_date']) ? trim($body['payment_date']) : '';
    $payment_mode = isset($body['payment_mode']) ? trim($body['payment_mode']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;
    $total_amount_received = isset($body['total_amount_received']) ? (float)$body['total_amount_received'] : 0.00;
    $amount_cash = isset($body['amount_cash']) ? (float)$body['amount_cash'] : 0.00;
    $amount_upi = isset($body['amount_upi']) ? (float)$body['amount_upi'] : 0.00;
    $amount_excess = isset($body['amount_excess']) ? (float)$body['amount_excess'] : 0.00;
    $payments = isset($body['payments']) ? $body['payments'] : [];

    if (empty($payments) || $total_amount_received <= 0 || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "Payments list, total amount, mode, and date are required"]);
        return;
    }

    $totalSplit = $amount_cash + $amount_upi + $amount_excess;
    if (abs($total_amount_received - $totalSplit) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of Cash, UPI, and Excess split amounts must equal Total Amount Received"]);
        return;
    }

    // Verify sum of individual payments matches total_amount_received and prevent duplicate schedules
    $paymentsSum = 0;
    $seenScheduleIds = [];
    foreach ($payments as $p) {
        $schedId = isset($p['emi_schedule_id']) ? (int)$p['emi_schedule_id'] : 0;
        if ($schedId <= 0) {
            http_response_code(400);
            echo json_encode(["error" => "Each payment must include a valid emi_schedule_id"]);
            return;
        }
        if (isset($seenScheduleIds[$schedId])) {
            http_response_code(400);
            echo json_encode(["error" => "Duplicate installment (schedule ID {$schedId}) in bulk payment submission"]);
            return;
        }
        $seenScheduleIds[$schedId] = true;
        $paymentsSum += (float)$p['amount_received'];
    }
    if (abs($total_amount_received - $paymentsSum) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of individual payments (" . $paymentsSum . ") must equal Total Amount Received (" . $total_amount_received . ")"]);
        return;
    }

    try {
        $idemKey = getIdempotencyKeyFromRequest($body);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/bulk/{$groupCode}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'PUT', $idemEndpoint, computeIdempotencyHash('PUT', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // 1. Fetch current collection group records to verify
        $stmt = $pdo->prepare("SELECT * FROM collections WHERE collection_group = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$groupCode]);
        $existingCollections = $stmt->fetchAll();

        if (empty($existingCollections)) {
            $passedIds = [];
            foreach ($payments as $p) {
                if (isset($p['id']) && $p['id']) {
                    $passedIds[] = (int)$p['id'];
                }
            }
            if (!empty($passedIds)) {
                $inClause = implode(',', array_fill(0, count($passedIds), '?'));
                $stmt = $pdo->prepare("SELECT * FROM collections WHERE id IN ($inClause) AND is_deleted = 0 FOR UPDATE");
                $stmt->execute($passedIds);
                $existingCollections = $stmt->fetchAll();
                
                // Update their groupCode to this groupCode
                $stmt = $pdo->prepare("UPDATE collections SET collection_group = ? WHERE id IN ($inClause)");
                $stmt->execute(array_merge([$groupCode], $passedIds));
            }
        }

        if (empty($existingCollections)) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Bulk collection group or associated payments not found"]);
            return;
        }

        // Map existing collections by ID for quick lookup
        $existingMap = [];
        $affectedLoanIds = [];
        foreach ($existingCollections as $ec) {
            $existingMap[(int)$ec['id']] = $ec;
            $affectedLoanIds[] = (int)$ec['loan_id'];
        }

        // Identify which collections are passed
        $passedIds = [];
        $targetLoanIds = [];
        foreach ($payments as $p) {
            if (isset($p['id']) && $p['id']) {
                $passedIds[] = (int)$p['id'];
                if (isset($existingMap[(int)$p['id']])) {
                    $targetLoanIds[] = (int)$existingMap[(int)$p['id']]['loan_id'];
                }
            }
            if (isset($p['loan_id']) && $p['loan_id']) {
                $targetLoanIds[] = (int)$p['loan_id'];
            }
        }
        $targetLoanIds = array_unique(array_filter($targetLoanIds));

        // Determine if this is a full batch edit (editing all loans in the group)
        $existingGroupLoanIds = array_unique(array_column($existingCollections, 'loan_id'));
        $isFullBatchEdit = (count($targetLoanIds) === count($existingGroupLoanIds));

        // Mark missing collections as deleted ONLY for the loans being updated (never delete other customers' loans in a shared bulk group)
        foreach ($existingCollections as $ec) {
            $ec_id = (int)$ec['id'];
            $ec_loan_id = (int)$ec['loan_id'];
            if (!in_array($ec_id, $passedIds)) {
                if ($isFullBatchEdit || in_array($ec_loan_id, $targetLoanIds)) {
                    if (collectionsHasCancelTracking()) {
                        $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, cancelled_at = NOW(), cancelled_by = ?, cancel_reason = 'Removed during collection edit', updated_by = ? WHERE id = ?");
                        $stmt->execute([$payload['userId'], $payload['userId'], $ec_id]);
                    } else {
                        $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
                        $stmt->execute([$payload['userId'], $ec_id]);
                    }
                    $affectedLoanIds[] = $ec_loan_id;
                }
            }
        }

        $allocatedCash = 0;
        $allocatedExcess = 0;
        $numPayments = count($payments);

        // 2. Update/Insert each collection in the bulk group
        for ($i = 0; $i < $numPayments; $i++) {
            $p = $payments[$i];
            $coll_id = isset($p['id']) ? (int)$p['id'] : null;
            $emi_schedule_id = isset($p['emi_schedule_id']) ? (int)$p['emi_schedule_id'] : 0;
            $amt = (float)$p['amount_received'];
            // Document charges: use the value sent by the client, otherwise keep the existing value
            if (isset($p['document_charges']) && $p['document_charges'] !== '' && $p['document_charges'] !== null) {
                $p_doc = max(0.00, (float)$p['document_charges']);
            } elseif ($coll_id && isset($existingMap[$coll_id])) {
                $p_doc = (float)($existingMap[$coll_id]['document_charges'] ?? 0.00);
            } else {
                $p_doc = 0.00;
            }
            if ($p_doc > $amt + 0.001) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Document charges cannot be more than the amount received for a payment"]);
                return;
            }

            // Calculate split for this payment
            $p_cash = 0.00;
            $p_upi = 0.00;
            $p_excess_used = 0.00;

            if ($payment_mode === 'Cash') {
                $p_cash = $amt;
            } elseif ($payment_mode === 'UPI') {
                $p_upi = $amt;
            } elseif ($payment_mode === 'Excess Balance') {
                $p_excess_used = $amt;
            } else { // Split
                if (isset($p['amount_excess']) && $p['amount_excess'] !== null && $p['amount_excess'] !== '') {
                    $p_excess_used = max(0.00, (float)$p['amount_excess']);
                } elseif ($amount_excess > 0 && $total_amount_received > 0) {
                    if ($i === $numPayments - 1) {
                        $p_excess_used = max(0.00, round($amount_excess - $allocatedExcess, 2));
                    } else {
                        $p_excess_used = round($amount_excess * ($amt / $total_amount_received), 2);
                        $allocatedExcess += $p_excess_used;
                    }
                }

                $remAmt = max(0.00, $amt - $p_excess_used);
                $netCashTotal = max(0.00, $total_amount_received - $amount_excess);

                if ($netCashTotal > 0 && $amount_cash > 0) {
                    if ($i === $numPayments - 1) {
                        $p_cash = max(0.00, round($amount_cash - $allocatedCash, 2));
                    } else {
                        $p_cash = round($amount_cash * ($remAmt / $netCashTotal), 2);
                        $allocatedCash += $p_cash;
                    }
                } else {
                    $p_cash = 0.00;
                }
                $p_upi = max(0.00, round($remAmt - $p_cash, 2));
            }

            if ($coll_id && isset($existingMap[$coll_id])) {
                // Update existing
                $ecLoanId = (int)$existingMap[$coll_id]['loan_id'];
                $updScheduleId = $emi_schedule_id ?: (int)$existingMap[$coll_id]['emi_schedule_id'];
                $stmt = $pdo->prepare("
                    UPDATE collections 
                    SET amount_received = ?, amount_cash = ?, amount_upi = ?, amount_excess = ?, document_charges = ?, payment_mode = ?, payment_date = ?, remarks = ?, emi_schedule_id = ?, updated_by = ?
                    WHERE id = ?
                ");
                $stmt->execute([$amt, $p_cash, $p_upi, $p_excess_used, $p_doc, $payment_mode, $payment_date, $remarks, $updScheduleId, $payload['userId'], $coll_id]);
                $affectedLoanIds[] = $ecLoanId;
            } else {
                $targetLoanId = isset($p['loan_id']) && $p['loan_id'] ? (int)$p['loan_id'] : (int)$existingCollections[0]['loan_id'];
                $insNomId = isset($p['nominee_id']) && !empty($p['nominee_id'])
                    ? (int)$p['nominee_id']
                    : ($existingCollections[0]['paid_by_nominee_id'] ?? null);
                $insNomName = isset($p['nominee_name']) && !empty($p['nominee_name'])
                    ? trim($p['nominee_name'])
                    : ($existingCollections[0]['paid_by_nominee_name'] ?? null);
                // Insert new collection into this group
                $stmt = $pdo->prepare("
                    INSERT INTO collections 
                    (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, document_charges, payment_mode, payment_date, remarks, collection_group, paid_by_nominee_id, paid_by_nominee_name, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([
                    $targetLoanId,
                    $emi_schedule_id,
                    $amt,
                    $p_cash,
                    $p_upi,
                    $p_excess_used,
                    $p_doc,
                    $payment_mode,
                    $payment_date,
                    $remarks,
                    $groupCode,
                    $insNomId,
                    $insNomName,
                    $payload['userId']
                ]);
                $affectedLoanIds[] = $targetLoanId;
            }
        }

        // 3. Recalculate all unique affected loans
        $uniqueLoanIds = array_unique(array_filter($affectedLoanIds));
        foreach ($uniqueLoanIds as $lId) {
            try {
                recalculateLoanSchedulesAndExcess($pdo, $lId, $payload['userId']);
            } catch (Exception $recErr) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Error in Loan ID {$lId}: " . $recErr->getMessage()]);
                return;
            }
        }

        // Write to audit log
        logActivity($pdo, $payload['userId'], 'Bulk Payment Edited', "Edited bulk group {$groupCode}: Total amount ₹{$total_amount_received}");

        $responseData = ["message" => "Bulk payments updated successfully"];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleDeleteCollection($id) {
    $payload = getAuthPayload();
    $cancelReason = getCancelReasonFromRequest();
    try {
        $idemKey = getIdempotencyKeyFromRequest([]);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/{$id}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'DELETE', $idemEndpoint, computeIdempotencyHash('DELETE', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // 1. Fetch current collection record
        $stmt = $pdo->prepare("SELECT * FROM collections WHERE id = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$id]);
        $collection = $stmt->fetch();

        if (!$collection) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Collection record not found"]);
            return;
        }

        $loanId = (int)$collection['loan_id'];

        // 2. Mark as cancelled (kept in the database so it can be listed and restored later)
        if (collectionsHasCancelTracking()) {
            $stmt = $pdo->prepare("
                UPDATE collections
                SET is_deleted = 1, cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ?, restored_at = NULL, restored_by = NULL, updated_by = ?
                WHERE id = ?
            ");
            $stmt->execute([$payload['userId'], $cancelReason, $payload['userId'], $id]);
        } else {
            $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
            $stmt->execute([$payload['userId'], $id]);
        }

        // 3. Recalculate
        try {
            recalculateLoanSchedulesAndExcess($pdo, $loanId, $payload['userId']);
        } catch (Exception $recErr) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => $recErr->getMessage()]);
            return;
        }

        logActivity($pdo, $payload['userId'], 'Payment Cancelled', "Cancelled payment ID {$id} for loan ID {$loanId}: Amount ₹{$collection['amount_received']}" . ($cancelReason ? " | Reason: {$cancelReason}" : ''));

        $responseData = ["message" => "Payment cancelled successfully"];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleDeleteBulkCollection($groupCode) {
    $payload = getAuthPayload();
    $cancelReason = getCancelReasonFromRequest();
    try {
        $idemKey = getIdempotencyKeyFromRequest([]);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/bulk/{$groupCode}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'DELETE', $idemEndpoint, computeIdempotencyHash('DELETE', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // 1. Fetch collections belonging to group
        $stmt = $pdo->prepare("SELECT * FROM collections WHERE collection_group = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$groupCode]);
        $existingCollections = $stmt->fetchAll();

        if (empty($existingCollections)) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Bulk collection group not found"]);
            return;
        }

        $affectedLoanIds = [];

        // 2. Mark as deleted
        foreach ($existingCollections as $ec) {
            $coll_id = (int)$ec['id'];
            $loanId = (int)$ec['loan_id'];
            $affectedLoanIds[] = $loanId;

            if (collectionsHasCancelTracking()) {
                $stmt = $pdo->prepare("
                    UPDATE collections
                    SET is_deleted = 1, cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ?, restored_at = NULL, restored_by = NULL, updated_by = ?
                    WHERE id = ?
                ");
                $stmt->execute([$payload['userId'], $cancelReason, $payload['userId'], $coll_id]);
            } else {
                $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
                $stmt->execute([$payload['userId'], $coll_id]);
            }
        }

        // 3. Recalculate
        $uniqueLoanIds = array_unique($affectedLoanIds);
        foreach ($uniqueLoanIds as $lId) {
            try {
                recalculateLoanSchedulesAndExcess($pdo, $lId, $payload['userId']);
            } catch (Exception $recErr) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Error in Loan ID {$lId}: " . $recErr->getMessage()]);
                return;
            }
        }

        logActivity($pdo, $payload['userId'], 'Bulk Payment Cancelled', "Cancelled bulk collection group {$groupCode}" . ($cancelReason ? " | Reason: {$cancelReason}" : ''));

        $responseData = ["message" => "Bulk payments cancelled successfully"];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

// ---------------------------------------------------------------------------
// Receipts, cancellation history and restore
// ---------------------------------------------------------------------------

// Receipt number shown to the customer: the bulk group code, or RCT-000123 for a single payment.
function receiptNumberFor($groupCode, $collectionId) {
    if (!empty($groupCode)) {
        return $groupCode;
    }
    return 'RCT-' . str_pad((string)(int)$collectionId, 6, '0', STR_PAD_LEFT);
}

// Stops the request with a clear message when the cancel-tracking migration has not been run yet.
function requireCancelTracking() {
    if (!collectionsHasCancelTracking()) {
        http_response_code(503);
        echo json_encode(["error" => "Database update pending: please run migration 20261009_225153_add_collection_cancel_restore_tracking.sql"]);
        return false;
    }
    return true;
}

// Optional cancellation reason sent as JSON body {"reason": "..."} or ?reason=...
function getCancelReasonFromRequest() {
    $body = getJsonBody();
    $reason = '';
    if (isset($body['reason'])) {
        $reason = trim((string)$body['reason']);
    } elseif (isset($_GET['reason'])) {
        $reason = trim((string)$_GET['reason']);
    }
    if ($reason === '') {
        return null;
    }
    return function_exists('mb_substr') ? mb_substr($reason, 0, 500) : substr($reason, 0, 500);
}

// GET /api/collections/receipt?id=123  or  ?group=BULK-...
// Returns everything needed to print a customer receipt (single or bulk).
function handleGetCollectionReceipt() {
    getAuthPayload();
    $pdo = getDbConnection();

    $collectionId = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    $groupCode = isset($_GET['group']) ? trim($_GET['group']) : '';

    if (!$collectionId && $groupCode === '') {
        http_response_code(400);
        echo json_encode(["error" => "Collection id or group code is required"]);
        return;
    }

    try {
        $tracking = collectionsHasCancelTracking();
        $cancelCols = $tracking
            ? "c.cancelled_at, c.cancel_reason, uc.name AS cancelled_by_name"
            : "NULL AS cancelled_at, NULL AS cancel_reason, NULL AS cancelled_by_name";
        $cancelJoin = $tracking ? "LEFT JOIN users uc ON c.cancelled_by = uc.id" : "";
        // Without tracking columns only active payments can be printed
        $cancelledCond = $tracking ? "c.cancelled_at IS NOT NULL" : "1 = 0";

        $select = "
            SELECT c.id, c.loan_id, c.emi_schedule_id, c.amount_received, c.amount_cash, c.amount_upi,
                   IFNULL(c.amount_excess, 0.00) AS amount_excess, IFNULL(c.document_charges, 0.00) AS document_charges,
                   c.payment_mode, c.payment_date, c.remarks, c.collection_group, c.paid_by_nominee_name,
                   c.is_deleted, c.created_at, {$cancelCols},
                   u.name AS collector_name,
                   es.installment_number, es.due_date,
                   l.loan_code, l.loan_type, l.loan_amount, l.emi_amount,
                   cust.id AS customer_id, cust.name AS customer_name, cust.customer_code, cust.mobile,
                   COALESCE(cust.nominee_name, nom.name) AS nominee_name
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            LEFT JOIN users u ON c.created_by = u.id
            {$cancelJoin}
        ";

        if ($groupCode === '' && $collectionId) {
            // A payment that belongs to a bulk entry prints the whole bulk receipt
            $stmt = $pdo->prepare("SELECT collection_group FROM collections WHERE id = ? LIMIT 1");
            $stmt->execute([$collectionId]);
            $foundGroup = $stmt->fetchColumn();
            if ($foundGroup) {
                $groupCode = $foundGroup;
            }
        }

        $isCancelled = false;
        if ($groupCode !== '') {
            // Active items of the group; if the whole entry was cancelled, show the cancelled items
            $stmt = $pdo->prepare($select . " WHERE c.collection_group = ? AND c.is_deleted = 0 ORDER BY cust.name ASC, l.loan_code ASC, es.installment_number ASC, c.id ASC");
            $stmt->execute([$groupCode]);
            $items = $stmt->fetchAll();
            if (empty($items)) {
                $stmt = $pdo->prepare($select . " WHERE c.collection_group = ? AND c.is_deleted = 1 AND {$cancelledCond} ORDER BY cust.name ASC, l.loan_code ASC, es.installment_number ASC, c.id ASC");
                $stmt->execute([$groupCode]);
                $items = $stmt->fetchAll();
                $isCancelled = !empty($items);
            }
        } else {
            $stmt = $pdo->prepare($select . " WHERE c.id = ? AND (c.is_deleted = 0 OR {$cancelledCond})");
            $stmt->execute([$collectionId]);
            $items = $stmt->fetchAll();
            $isCancelled = !empty($items) && (int)$items[0]['is_deleted'] === 1;
        }

        if (empty($items)) {
            http_response_code(404);
            echo json_encode(["error" => "Receipt not found"]);
            return;
        }

        // Current status of every loan on the receipt (paid installments and balance)
        $loanIds = array_values(array_unique(array_map(function ($i) { return (int)$i['loan_id']; }, $items)));
        $inClause = implode(',', array_fill(0, count($loanIds), '?'));
        $stmt = $pdo->prepare("
            SELECT l.id AS loan_id, l.excess_balance,
                   COUNT(es.id) AS total_installments,
                   SUM(CASE WHEN es.status = 'paid' THEN 1 ELSE 0 END) AS paid_installments,
                   COALESCE(SUM(GREATEST(es.amount_due - es.amount_paid, 0)), 0) AS outstanding_amount
            FROM loans l
            LEFT JOIN emi_schedules es ON es.loan_id = l.id AND es.is_deleted = 0
            WHERE l.id IN ($inClause)
            GROUP BY l.id, l.excess_balance
        ");
        $stmt->execute($loanIds);
        $loanStatus = [];
        foreach ($stmt->fetchAll() as $row) {
            $loanStatus[(int)$row['loan_id']] = [
                "total_installments" => (int)$row['total_installments'],
                "paid_installments" => (int)$row['paid_installments'],
                "outstanding_amount" => (float)$row['outstanding_amount'],
                "excess_balance" => (float)$row['excess_balance']
            ];
        }

        $totals = ["amount_received" => 0.0, "document_charges" => 0.0, "emi_amount" => 0.0, "amount_cash" => 0.0, "amount_upi" => 0.0, "amount_excess" => 0.0];
        $customers = [];
        foreach ($items as $idx => $it) {
            $received = (float)$it['amount_received'];
            $doc = (float)$it['document_charges'];
            $it['amount_received'] = $received;
            $it['document_charges'] = $doc;
            $it['emi_paid'] = max(0.0, $received - $doc);
            $it['amount_cash'] = (float)$it['amount_cash'];
            $it['amount_upi'] = (float)$it['amount_upi'];
            $it['amount_excess'] = (float)$it['amount_excess'];
            $it['loan_amount'] = (float)$it['loan_amount'];
            $it['emi_amount'] = (float)$it['emi_amount'];
            $it['installment_number'] = $it['installment_number'] !== null ? (int)$it['installment_number'] : null;
            $it['loan_status'] = isset($loanStatus[(int)$it['loan_id']]) ? $loanStatus[(int)$it['loan_id']] : null;
            $items[$idx] = $it;

            $totals['amount_received'] += $received;
            $totals['document_charges'] += $doc;
            $totals['emi_amount'] += $it['emi_paid'];
            $totals['amount_cash'] += $it['amount_cash'];
            $totals['amount_upi'] += $it['amount_upi'];
            $totals['amount_excess'] += $it['amount_excess'];
            $customers[(int)$it['customer_id']] = true;
        }
        foreach ($totals as $k => $v) {
            $totals[$k] = round($v, 2);
        }

        $first = $items[0];
        echo json_encode([
            "receipt_no" => receiptNumberFor($groupCode !== '' ? $groupCode : null, $first['id']),
            "is_bulk" => $groupCode !== '',
            "collection_group" => $groupCode !== '' ? $groupCode : null,
            "is_cancelled" => $isCancelled,
            "cancelled_at" => $isCancelled ? $first['cancelled_at'] : null,
            "cancel_reason" => $isCancelled ? $first['cancel_reason'] : null,
            "payment_date" => $first['payment_date'],
            "payment_mode" => $first['payment_mode'],
            "remarks" => $first['remarks'],
            "collector_name" => $first['collector_name'],
            "paid_by_nominee_name" => $first['paid_by_nominee_name'],
            "created_at" => $first['created_at'],
            "customer_count" => count($customers),
            "loan_count" => count($loanIds),
            "totals" => $totals,
            "items" => $items
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

// Checks that a cancelled payment can be restored (its loan and installment still exist).
function validateRestorable($row) {
    if ((int)$row['is_deleted'] !== 1 || empty($row['cancelled_at'])) {
        return "Payment ID {$row['id']} is not a cancelled entry";
    }
    if ((int)$row['loan_deleted'] === 1) {
        return "Loan {$row['loan_code']} has been deleted, so payment ID {$row['id']} cannot be restored";
    }
    if ($row['schedule_deleted'] === null || (int)$row['schedule_deleted'] === 1) {
        return "The installment of payment ID {$row['id']} (loan {$row['loan_code']}) no longer exists, so it cannot be restored";
    }
    return null;
}

// Restores cancelled collection rows, recalculates the affected loans and reports any change in excess balance.
function restoreCollectionRows($pdo, $rows, $userId) {
    $loanIds = array_values(array_unique(array_map(function ($r) { return (int)$r['loan_id']; }, $rows)));

    $excessBefore = [];
    $stmt = $pdo->prepare("SELECT excess_balance FROM loans WHERE id = ? FOR UPDATE");
    foreach ($loanIds as $lId) {
        $stmt->execute([$lId]);
        $excessBefore[$lId] = (float)$stmt->fetchColumn();
    }

    $upd = $pdo->prepare("UPDATE collections SET is_deleted = 0, restored_at = NOW(), restored_by = ?, updated_by = ? WHERE id = ?");
    foreach ($rows as $r) {
        $upd->execute([$userId, $userId, (int)$r['id']]);
    }

    foreach ($loanIds as $lId) {
        recalculateLoanSchedulesAndExcess($pdo, $lId, $userId);
    }

    $warnings = [];
    $stmt = $pdo->prepare("SELECT loan_code, excess_balance FROM loans WHERE id = ?");
    foreach ($loanIds as $lId) {
        $stmt->execute([$lId]);
        $row = $stmt->fetch();
        $after = (float)$row['excess_balance'];
        if ($after > $excessBefore[$lId] + 0.01) {
            $diff = number_format($after - $excessBefore[$lId], 2);
            $warnings[] = "Loan {$row['loan_code']}: installment was already paid by another entry, so ₹{$diff} was added to the excess balance.";
        }
    }
    return $warnings;
}

// POST /api/collections/{id}/restore
function handleRestoreCollection($id) {
    $payload = getAuthPayload();
    if (!requireCancelTracking()) {
        return;
    }
    try {
        $idemKey = getIdempotencyKeyFromRequest([]);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }
    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/{$id}/restore";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', $idemEndpoint, computeIdempotencyHash('POST', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("
            SELECT c.*, l.is_deleted AS loan_deleted, l.loan_code, es.is_deleted AS schedule_deleted
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            WHERE c.id = ?
            FOR UPDATE
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch();

        if (!$row) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Collection record not found"]);
            return;
        }

        $problem = validateRestorable($row);
        if ($problem) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => $problem]);
            return;
        }

        try {
            $warnings = restoreCollectionRows($pdo, [$row], $payload['userId']);
        } catch (Exception $recErr) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => "Cannot restore: " . $recErr->getMessage()]);
            return;
        }

        logActivity($pdo, $payload['userId'], 'Payment Restored', "Restored cancelled payment ID {$id} for loan {$row['loan_code']}: Amount ₹{$row['amount_received']}");

        $responseData = [
            "message" => "Payment restored successfully",
            "loan_id" => (int)$row['loan_id'],
            "collection_id" => (int)$row['id'],
            "collection_group" => $row['collection_group'],
            "warnings" => $warnings
        ];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

// POST /api/collections/bulk/{groupCode}/restore  - restores every cancelled payment of the bulk entry
function handleRestoreBulkCollection($groupCode) {
    $payload = getAuthPayload();
    if (!requireCancelTracking()) {
        return;
    }
    try {
        $idemKey = getIdempotencyKeyFromRequest([]);
    } catch (InvalidArgumentException $e) {
        http_response_code(400);
        echo json_encode(["error" => $e->getMessage()]);
        return;
    }
    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $idemEndpoint = "/api/collections/bulk/{$groupCode}/restore";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', $idemEndpoint, computeIdempotencyHash('POST', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("
            SELECT c.*, l.is_deleted AS loan_deleted, l.loan_code, es.is_deleted AS schedule_deleted
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            WHERE c.collection_group = ? AND c.is_deleted = 1 AND c.cancelled_at IS NOT NULL
            FOR UPDATE
        ");
        $stmt->execute([$groupCode]);
        $rows = $stmt->fetchAll();

        if (empty($rows)) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "No cancelled payments found for this bulk entry"]);
            return;
        }

        foreach ($rows as $row) {
            $problem = validateRestorable($row);
            if ($problem) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => $problem]);
                return;
            }
        }

        try {
            $warnings = restoreCollectionRows($pdo, $rows, $payload['userId']);
        } catch (Exception $recErr) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => "Cannot restore: " . $recErr->getMessage()]);
            return;
        }

        $total = array_sum(array_map(function ($r) { return (float)$r['amount_received']; }, $rows));
        logActivity($pdo, $payload['userId'], 'Bulk Payment Restored', "Restored cancelled bulk entry {$groupCode} (" . count($rows) . " payments, ₹" . number_format($total, 2, '.', '') . ")");

        $responseData = [
            "message" => "Bulk entry restored successfully",
            "restored_count" => count($rows),
            "collection_group" => $groupCode,
            "warnings" => $warnings
        ];
        $responseJson = idempotencyComplete($pdo, $payload['userId'], $idem, 200, $responseData);
        $pdo->commit();
        echo $responseJson;
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

// GET /api/collections/cancelled
// Filters: status (cancelled|restored|all), entryType (all|single|bulk), dateField (cancelled|payment|restored),
//          startDate, endDate, search (customer, loan, remarks, reason, receipt no), staffId (cancelled by), page, limit
function handleGetCancelledCollections() {
    getAuthPayload();
    if (!requireCancelTracking()) {
        return;
    }
    $pdo = getDbConnection();

    $status = isset($_GET['status']) ? trim($_GET['status']) : 'cancelled';
    $entryType = isset($_GET['entryType']) ? trim($_GET['entryType']) : 'all';
    $dateField = isset($_GET['dateField']) ? trim($_GET['dateField']) : 'cancelled';
    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : '';
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : '';
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $staffId = isset($_GET['staffId']) ? (int)$_GET['staffId'] : 0;
    $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : '20';

    try {
        $where = " WHERE c.cancelled_at IS NOT NULL";
        $params = [];

        if ($status === 'restored') {
            $where .= " AND c.is_deleted = 0 AND c.restored_at IS NOT NULL";
        } elseif ($status === 'all') {
            // every entry that was ever cancelled (still cancelled or restored later)
        } else {
            $where .= " AND c.is_deleted = 1";
        }

        if ($entryType === 'single') {
            $where .= " AND c.collection_group IS NULL";
        } elseif ($entryType === 'bulk') {
            $where .= " AND c.collection_group IS NOT NULL";
        }

        $dateColumn = "DATE(c.cancelled_at)";
        if ($dateField === 'payment') {
            $dateColumn = "c.payment_date";
        } elseif ($dateField === 'restored') {
            $dateColumn = "DATE(c.restored_at)";
        }
        if ($startDate !== '') {
            $where .= " AND {$dateColumn} >= ?";
            $params[] = $startDate;
        }
        if ($endDate !== '') {
            $where .= " AND {$dateColumn} <= ?";
            $params[] = $endDate;
        }

        if ($staffId > 0) {
            $where .= " AND c.cancelled_by = ?";
            $params[] = $staffId;
        }

        if ($search !== '') {
            $where .= " AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?
                          OR c.remarks LIKE ? OR c.cancel_reason LIKE ? OR c.collection_group LIKE ? OR c.paid_by_nominee_name LIKE ?
                          OR CONCAT('RCT-', LPAD(c.id, 6, '0')) LIKE ?)";
            $s = "%{$search}%";
            for ($i = 0; $i < 9; $i++) {
                $params[] = $s;
            }
        }

        $from = "
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            LEFT JOIN users u ON c.created_by = u.id
            LEFT JOIN users uc ON c.cancelled_by = uc.id
            LEFT JOIN users ur ON c.restored_by = ur.id
        ";
        $entryKey = "COALESCE(c.collection_group, CONCAT('C', c.id))";

        // Summary over all matching entries
        $stmt = $pdo->prepare("SELECT COUNT(DISTINCT {$entryKey}) AS total_entries, COUNT(*) AS total_payments, COALESCE(SUM(c.amount_received), 0) AS total_amount {$from} {$where}");
        $stmt->execute($params);
        $sum = $stmt->fetch();
        $totalEntries = (int)$sum['total_entries'];

        // One row per entry (a single payment, or a whole bulk entry)
        $entrySql = "
            SELECT {$entryKey} AS entry_key,
                   MAX(c.collection_group) AS collection_group,
                   MIN(c.id) AS first_id,
                   COUNT(*) AS payment_count,
                   COUNT(DISTINCT c.loan_id) AS loan_count,
                   COUNT(DISTINCT cust.id) AS customer_count,
                   SUM(c.amount_received) AS amount_received,
                   SUM(IFNULL(c.document_charges, 0)) AS document_charges,
                   SUM(c.amount_cash) AS amount_cash,
                   SUM(c.amount_upi) AS amount_upi,
                   SUM(IFNULL(c.amount_excess, 0)) AS amount_excess,
                   MIN(c.payment_date) AS payment_date,
                   MAX(c.payment_mode) AS payment_mode,
                   MAX(c.remarks) AS remarks,
                   MAX(c.cancel_reason) AS cancel_reason,
                   MAX(c.cancelled_at) AS cancelled_at,
                   MAX(uc.name) AS cancelled_by_name,
                   MAX(c.restored_at) AS restored_at,
                   MAX(ur.name) AS restored_by_name,
                   MIN(c.is_deleted) AS min_deleted,
                   MAX(u.name) AS collector_name,
                   MAX(c.paid_by_nominee_name) AS paid_by_nominee_name
            {$from} {$where}
            GROUP BY {$entryKey}
            ORDER BY MIN(c.created_at) ASC, MIN(c.id) ASC
        ";
        $entryParams = $params;
        if (strtolower((string)$limitParam) !== 'all') {
            $limitVal = max(1, min(500, (int)$limitParam ?: 20));
            $offsetVal = ($page - 1) * $limitVal;
            $entrySql .= " LIMIT {$limitVal} OFFSET {$offsetVal}";
        }
        $stmt = $pdo->prepare($entrySql);
        $stmt->execute($entryParams);
        $entries = $stmt->fetchAll();

        // Payment lines of the listed entries
        $itemsByKey = [];
        if (!empty($entries)) {
            $keys = array_column($entries, 'entry_key');
            $inClause = implode(',', array_fill(0, count($keys), '?'));
            $stmt = $pdo->prepare("
                SELECT {$entryKey} AS entry_key, c.id, c.loan_id, c.emi_schedule_id, c.amount_received,
                       IFNULL(c.document_charges, 0) AS document_charges, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0) AS amount_excess,
                       c.payment_mode, c.payment_date, c.remarks, c.is_deleted, c.cancelled_at, c.cancel_reason, c.restored_at,
                       l.loan_code, l.loan_type, l.is_deleted AS loan_deleted, cust.name AS customer_name, cust.customer_code, cust.mobile,
                       es.installment_number, es.is_deleted AS schedule_deleted
                {$from} {$where} AND {$entryKey} IN ($inClause)
                ORDER BY c.created_at ASC, c.id ASC
            ");
            $stmt->execute(array_merge($params, $keys));
            foreach ($stmt->fetchAll() as $it) {
                $it['amount_received'] = (float)$it['amount_received'];
                $it['document_charges'] = (float)$it['document_charges'];
                $it['amount_cash'] = (float)$it['amount_cash'];
                $it['amount_upi'] = (float)$it['amount_upi'];
                $it['amount_excess'] = (float)$it['amount_excess'];
                $it['is_deleted'] = (int)$it['is_deleted'];
                $it['installment_number'] = $it['installment_number'] !== null ? (int)$it['installment_number'] : null;
                $it['can_restore'] = $it['is_deleted'] === 1 && (int)$it['loan_deleted'] === 0
                    && $it['schedule_deleted'] !== null && (int)$it['schedule_deleted'] === 0;
                $itemsByKey[$it['entry_key']][] = $it;
            }
        }

        foreach ($entries as $ei => $e) {
            $items = isset($itemsByKey[$e['entry_key']]) ? $itemsByKey[$e['entry_key']] : [];
            $entries[$ei] = [
                "entry_key" => $e['entry_key'],
                "is_bulk" => $e['collection_group'] !== null,
                "collection_group" => $e['collection_group'],
                "collection_id" => (int)$e['first_id'],
                "receipt_no" => receiptNumberFor($e['collection_group'], $e['first_id']),
                "status" => ((int)$e['min_deleted'] === 1) ? 'cancelled' : 'restored',
                "payment_count" => (int)$e['payment_count'],
                "loan_count" => (int)$e['loan_count'],
                "customer_count" => (int)$e['customer_count'],
                "amount_received" => (float)$e['amount_received'],
                "document_charges" => (float)$e['document_charges'],
                "amount_cash" => (float)$e['amount_cash'],
                "amount_upi" => (float)$e['amount_upi'],
                "amount_excess" => (float)$e['amount_excess'],
                "payment_date" => $e['payment_date'],
                "payment_mode" => $e['payment_mode'],
                "remarks" => $e['remarks'],
                "cancel_reason" => $e['cancel_reason'],
                "cancelled_at" => $e['cancelled_at'],
                "cancelled_by_name" => $e['cancelled_by_name'],
                "restored_at" => $e['restored_at'],
                "restored_by_name" => $e['restored_by_name'],
                "collector_name" => $e['collector_name'],
                "paid_by_nominee_name" => $e['paid_by_nominee_name'],
                "can_restore" => count(array_filter($items, function ($i) { return $i['can_restore']; })) > 0,
                "items" => $items
            ];
        }

        echo json_encode([
            "data" => $entries,
            "total" => $totalEntries,
            "summary" => [
                "total_entries" => $totalEntries,
                "total_payments" => (int)$sum['total_payments'],
                "total_amount" => (float)$sum['total_amount']
            ]
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}
