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

    if (!$loan_id || !$emi_schedule_id || $amount_received === null || $amount_received <= 0 || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (loan_id, emi_schedule_id, amount_received, payment_mode, payment_date) are required"]);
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
            (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, payment_mode, payment_date, remarks, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$loan_id, $emi_schedule_id, $amount_received, $amount_cash, $amount_upi, $amount_excess, $payment_mode, $payment_date, $remarks, $payload['userId']]);

        // Calculate paid amount towards schedule & any surplus overpaid to excess_balance
        $remDue = (float)$schedule['amount_due'] - (float)$schedule['amount_paid'];
        $paidToSchedule = min($amount_received, $remDue);
        $surplusOverpaid = max(0, $amount_received - $remDue);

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
                (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, amount_excess, payment_mode, payment_date, remarks, collection_group, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([
                $loan_id, 
                $emi_schedule_id, 
                $amt, 
                $p_cash, 
                $p_upi, 
                $p_excess_used,
                $payment_mode, 
                $payment_date, 
                $remarks, 
                $bulkGroupCode, 
                $payload['userId']
            ]);

            // Update schedule status
            $remDue = (float)$schedule['amount_due'] - (float)$schedule['amount_paid'];
            $paidToSchedule = min($amt, $remDue);
            $surplusOverpaid = max(0, $amt - $remDue);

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
            $updatedExcessBalance = max(0, $currentExcess - $p_excess_used + $surplusOverpaid);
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
