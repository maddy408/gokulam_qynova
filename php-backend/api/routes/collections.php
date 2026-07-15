<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function handleCreateCollection() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $loan_id = isset($body['loan_id']) ? (int)$body['loan_id'] : null;
    $emi_schedule_id = isset($body['emi_schedule_id']) ? (int)$body['emi_schedule_id'] : null;
    $amount_received = isset($body['amount_received']) ? (float)$body['amount_received'] : null;
    $amount_cash = isset($body['amount_cash']) ? (float)$body['amount_cash'] : 0.00;
    $amount_upi = isset($body['amount_upi']) ? (float)$body['amount_upi'] : 0.00;
    $payment_mode = isset($body['payment_mode']) ? trim($body['payment_mode']) : '';
    $payment_date = isset($body['payment_date']) ? trim($body['payment_date']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;

    if (!$loan_id || !$emi_schedule_id || !$amount_received || empty($payment_mode) || empty($payment_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (loan_id, emi_schedule_id, amount_received, payment_mode, payment_date) are required"]);
        return;
    }

    $totalSplit = $amount_cash + $amount_upi;
    if (abs($amount_received - $totalSplit) > 0.01) {
        http_response_code(400);
        echo json_encode(["error" => "Sum of Cash and UPI split amounts must equal the Total Amount Received"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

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
            (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$loan_id, $emi_schedule_id, $amount_received, $amount_cash, $amount_upi, $payment_mode, $payment_date, $remarks, $payload['userId']]);

        // Update schedule status
        $newPaidAmount = (float)$schedule['amount_paid'] + $amount_received;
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
        echo json_encode(["message" => "Payment collected successfully", "new_status" => $newStatus]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}
