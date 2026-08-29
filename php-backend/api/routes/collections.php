<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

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
                u.name as created_by_name
            FROM collections c
            LEFT JOIN users u ON c.created_by = u.id
            WHERE c.collection_group IS NOT NULL AND c.is_deleted = 0
            GROUP BY c.collection_group
            ORDER BY MIN(c.id) DESC
            LIMIT 20
        ");
        $groups = $stmt->fetchAll();

        foreach ($groups as &$g) {
            $g['total_loans'] = (int)$g['total_loans'];
            $g['total_amount'] = (float)$g['total_amount'];
            $g['total_cash'] = (float)$g['total_cash'];
            $g['total_upi'] = (float)$g['total_upi'];
            $g['total_excess'] = (float)$g['total_excess'];

            $itemStmt = $pdo->prepare("
                SELECT 
                    c.id, c.loan_id, c.emi_schedule_id, c.amount_received, c.amount_cash, c.amount_upi, IFNULL(c.amount_excess, 0.00) as amount_excess, c.payment_mode, c.payment_date,
                    l.loan_code, cust.name as customer_name, cust.customer_code, cust.mobile, es.installment_number
                FROM collections c
                JOIN loans l ON c.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                JOIN emi_schedules es ON c.emi_schedule_id = es.id
                WHERE c.collection_group = ? AND c.is_deleted = 0
                ORDER BY c.id ASC
            ");
            $itemStmt->execute([$g['collection_group']]);
            $items = $itemStmt->fetchAll();
            foreach ($items as &$item) {
                $item['amount_received'] = (float)$item['amount_received'];
                $item['amount_cash'] = (float)$item['amount_cash'];
                $item['amount_upi'] = (float)$item['amount_upi'];
                $item['amount_excess'] = (float)$item['amount_excess'];
            }
            $g['items'] = $items;
        }

        echo json_encode($groups);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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
            http_response_code(400);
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

        // Calculate paid amount towards schedule & any surplus overpaid to excess_balance
        $emiPayment = max(0.00, $amount_received - $document_charges);
        $remDue = (float)$schedule['amount_due'] - (float)$schedule['amount_paid'];
        $paidToSchedule = min($emiPayment, $remDue);
        $surplusOverpaid = max(0.00, $emiPayment - $remDue);

        $newPaidAmount = (float)$schedule['amount_paid'] + $paidToSchedule;
        $newStatus = 'partially_paid';
        if ($newPaidAmount >= (float)$schedule['amount_due'] - 0.01) {
            $newStatus = 'paid';
        }

        $stmt = $pdo->prepare("
            UPDATE emi_schedules 
            SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
            WHERE id = ?
        ");
        $stmt->execute([$newPaidAmount, $newStatus, $payment_date, $payload['userId'], $emi_schedule_id]);

        // Update loan excess balance: subtract amount_excess used, add surplus overpaid
        $updatedExcessBalance = max(0, $currentExcess - $amount_excess + $surplusOverpaid);
        $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
        $stmt->execute([$updatedExcessBalance, $payload['userId'], $loan_id]);

        // Check if loan is now fully completed
        $stmt = $pdo->prepare("SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0");
        $stmt->execute([$loan_id]);
        $allSchedules = $stmt->fetchAll(PDO::FETCH_COLUMN);

        $allPaid = true;
        foreach ($allSchedules as $status) {
            if ($status !== 'paid') {
                $allPaid = false;
                break;
            }
        }

        if ($allPaid) {
            $stmt = $pdo->prepare("UPDATE loans SET status = 'completed', updated_by = ? WHERE id = ?");
            $stmt->execute([$payload['userId'], $loan_id]);
        }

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

        $pdo->commit();
        echo json_encode(["message" => "Payment collected successfully", "new_status" => $newStatus, "excess_balance" => $updatedExcessBalance]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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

    $paid_by_nominee_id = isset($body['nominee_id']) && !empty($body['nominee_id']) ? (int)$body['nominee_id'] : null;
    $paid_by_nominee_name = isset($body['nominee_name']) && !empty($body['nominee_name']) ? trim($body['nominee_name']) : null;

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

    // Verify sum of individual payments matches total_amount_received
    $paymentsSum = 0;
    foreach ($payments as $p) {
        $paymentsSum += (float)$p['amount_received'];
    }
    if (abs($total_amount_received - $paymentsSum) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of individual payments (" . $paymentsSum . ") must equal Total Amount Received (" . $total_amount_received . ")"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $bulkGroupCode = "BULK-" . time() . "-" . rand(1000, 9999);
        $allocatedCash = 0;
        $allocatedExcess = 0;
        $numPayments = count($payments);

        for ($i = 0; $i < $numPayments; $i++) {
            $p = $payments[$i];
            $loan_id = (int)$p['loan_id'];
            $emi_schedule_id = (int)$p['emi_schedule_id'];
            $amt = (float)$p['amount_received'];
            $p_excess_used = isset($p['amount_excess']) ? (float)$p['amount_excess'] : 0.00;
            $doc_charges = isset($p['document_charges']) ? (float)$p['document_charges'] : 0.00;
            $p_nom_id = isset($p['nominee_id']) && !empty($p['nominee_id']) ? (int)$p['nominee_id'] : $paid_by_nominee_id;
            $p_nom_name = isset($p['nominee_name']) && !empty($p['nominee_name']) ? trim($p['nominee_name']) : $paid_by_nominee_name;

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
                http_response_code(400);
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
                        $p_cash = $amount_cash - $allocatedCash;
                    } else {
                        $p_cash = round($amount_cash * ($amt / $total_amount_received), 2);
                        $allocatedCash += $p_cash;
                    }
                    $p_upi = max(0, $amt - $p_cash);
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

            // Update schedule status
            $emiPayment = max(0.00, $amt - $doc_charges);
            $remDue = (float)$schedule['amount_due'] - (float)$schedule['amount_paid'];
            $paidToSchedule = min($emiPayment, $remDue);
            $surplusOverpaid = max(0.00, $emiPayment - $remDue);

            $newPaidAmount = (float)$schedule['amount_paid'] + $paidToSchedule;
            $newStatus = 'partially_paid';
            if ($newPaidAmount >= (float)$schedule['amount_due'] - 0.01) {
                $newStatus = 'paid';
            }

            $stmt = $pdo->prepare("
                UPDATE emi_schedules 
                SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
                WHERE id = ?
            ");
            $stmt->execute([$newPaidAmount, $newStatus, $payment_date, $payload['userId'], $emi_schedule_id]);

            // Update loan excess balance
            $updatedExcessBalance = max(0.00, $currentExcess - $p_excess_used + $surplusOverpaid);
            $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
            $stmt->execute([$updatedExcessBalance, $payload['userId'], $loan_id]);

            // Check if loan is now completed
            $stmt = $pdo->prepare("SELECT status FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0");
            $stmt->execute([$loan_id]);
            $allSchedules = $stmt->fetchAll(PDO::FETCH_COLUMN);

            $allPaid = true;
            foreach ($allSchedules as $status) {
                if ($status !== 'paid') {
                    $allPaid = false;
                    break;
                }
            }

            if ($allPaid) {
                $stmt = $pdo->prepare("UPDATE loans SET status = 'completed', updated_by = ? WHERE id = ?");
                $stmt->execute([$payload['userId'], $loan_id]);
            }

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

        $pdo->commit();
        echo json_encode([
            "message" => "Bulk payments collected successfully", 
            "bulk_group" => $bulkGroupCode
        ]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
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
            throw new Exception("EMI schedule ID {$emi_schedule_id} not found during recalculation");
        }

        // Calculate paid amount towards schedule & any surplus overpaid to excess_balance
        $emiPayment = max(0.00, $amount_received - $document_charges);
        $remDue = (float)$schedule['amount_due'] - (float)$schedule['amount_paid'];
        $paidToSchedule = min($emiPayment, $remDue);
        $surplusOverpaid = max(0.00, $emiPayment - $remDue);

        $newPaidAmount = (float)$schedule['amount_paid'] + $paidToSchedule;
        $newStatus = 'partially_paid';
        if ($newPaidAmount >= (float)$schedule['amount_due'] - 0.01) {
            $newStatus = 'paid';
        }

        // Update schedule
        $stmt = $pdo->prepare("
            UPDATE emi_schedules 
            SET amount_paid = ?, status = ?, paid_date = ?, updated_by = ? 
            WHERE id = ?
        ");
        $stmt->execute([$newPaidAmount, $newStatus, $payment_date, $userId, $emi_schedule_id]);

        // Update loan excess balance
        $updatedExcessBalance = $currentExcess - $amount_excess + $surplusOverpaid;
        if ($updatedExcessBalance < -0.01) {
            throw new Exception("Insufficient excess balance at payment on date " . $payment_date . " (Resulting: ₹" . number_format($updatedExcessBalance, 2) . ")");
        }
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
        $stmt = $pdo->prepare("UPDATE loans SET status = 'completed', updated_by = ? WHERE id = ?");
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

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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

        // 2. Update the collection record
        $stmt = $pdo->prepare("
            UPDATE collections 
            SET amount_received = ?, amount_cash = ?, amount_upi = ?, amount_excess = ?, document_charges = ?, payment_mode = ?, payment_date = ?, remarks = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$amount_received, $amount_cash, $amount_upi, $amount_excess, $document_charges, $payment_mode, $payment_date, $remarks, $payload['userId'], $id]);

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

        $pdo->commit();
        echo json_encode(["message" => "Payment updated successfully", "excess_balance" => $updatedExcess]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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

    // Verify sum of individual payments matches total_amount_received
    $paymentsSum = 0;
    foreach ($payments as $p) {
        $paymentsSum += (float)$p['amount_received'];
    }
    if (abs($total_amount_received - $paymentsSum) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of individual payments (" . $paymentsSum . ") must equal Total Amount Received (" . $total_amount_received . ")"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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

        // Get common loan ID from existing collections in group
        $groupLoanId = (int)$existingCollections[0]['loan_id'];

        // Map existing collections by ID for quick lookup
        $existingMap = [];
        foreach ($existingCollections as $ec) {
            $existingMap[(int)$ec['id']] = $ec;
        }

        // Identify which collections are deleted
        $passedIds = [];
        foreach ($payments as $p) {
            if (isset($p['id']) && $p['id']) {
                $passedIds[] = (int)$p['id'];
            }
        }

        $affectedLoanIds = [$groupLoanId];

        // Mark missing collections in the group as deleted
        foreach ($existingCollections as $ec) {
            $ec_id = (int)$ec['id'];
            if (!in_array($ec_id, $passedIds)) {
                $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
                $stmt->execute([$payload['userId'], $ec_id]);
            }
        }

        $allocatedCash = 0;
        $numPayments = count($payments);

        // 2. Update/Insert each collection in the bulk group
        for ($i = 0; $i < $numPayments; $i++) {
            $p = $payments[$i];
            $coll_id = isset($p['id']) ? (int)$p['id'] : null;
            $emi_schedule_id = (int)$p['emi_schedule_id'];
            $amt = (float)$p['amount_received'];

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
                if ($i === $numPayments - 1) {
                    $p_cash = $amount_cash - $allocatedCash;
                } else {
                    $p_cash = round($amount_cash * ($amt / $total_amount_received), 2);
                    $allocatedCash += $p_cash;
                }
                $p_upi = max(0.00, $amt - $p_cash);
            }

            if ($coll_id && isset($existingMap[$coll_id])) {
                // Update existing
                $stmt = $pdo->prepare("
                    UPDATE collections 
                    SET amount_received = ?, amount_cash = ?, amount_upi = ?, amount_excess = ?, payment_mode = ?, payment_date = ?, remarks = ?, updated_by = ?
                    WHERE id = ?
                ");
                $stmt->execute([$amt, $p_cash, $p_upi, $p_excess_used, $payment_mode, $payment_date, $remarks, $payload['userId'], $coll_id]);
            } else {
                // Insert new collection into this group
                $stmt = $pdo->prepare("
                    INSERT INTO collections 
                    (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, payment_mode, payment_date, remarks, collection_group, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([
                    $groupLoanId,
                    $emi_schedule_id,
                    $amt,
                    $p_cash,
                    $p_upi,
                    $p_excess_used,
                    $payment_mode,
                    $payment_date,
                    $remarks,
                    $groupCode,
                    $payload['userId']
                ]);
            }
        }

        // 3. Recalculate all unique affected loans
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

        // Write to audit log
        logActivity($pdo, $payload['userId'], 'Bulk Payment Edited', "Edited bulk group {$groupCode}: Total amount ₹{$total_amount_received}");

        $pdo->commit();
        echo json_encode(["message" => "Bulk payments updated successfully"]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleDeleteCollection($id) {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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

        // 2. Mark as deleted
        $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
        $stmt->execute([$payload['userId'], $id]);

        // 3. Recalculate
        try {
            recalculateLoanSchedulesAndExcess($pdo, $loanId, $payload['userId']);
        } catch (Exception $recErr) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => $recErr->getMessage()]);
            return;
        }

        logActivity($pdo, $payload['userId'], 'Payment Cancelled', "Cancelled payment ID {$id} for loan ID {$loanId}: Amount ₹{$collection['amount_received']}");

        $pdo->commit();
        echo json_encode(["message" => "Payment cancelled successfully"]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleDeleteBulkCollection($groupCode) {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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

            $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1, updated_by = ? WHERE id = ?");
            $stmt->execute([$payload['userId'], $coll_id]);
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

        logActivity($pdo, $payload['userId'], 'Bulk Payment Cancelled', "Cancelled bulk collection group {$groupCode}");

        $pdo->commit();
        echo json_encode(["message" => "Bulk payments cancelled successfully"]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}
