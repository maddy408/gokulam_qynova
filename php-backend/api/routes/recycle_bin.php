<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function requireRecycleBinAdmin() {
    $payload = getAuthPayload();
    $role = isset($payload['role']) ? strtolower(trim($payload['role'])) : '';
    if ($role !== 'admin') {
        http_response_code(403);
        echo json_encode(["error" => "Admin access required for Recycle Bin operations"]);
        exit;
    }
    return $payload;
}

function handleGetRecycleBin() {
    requireRecycleBinAdmin();
    $pdo = getDbConnection();

    $search = isset($_GET['search']) ? preg_replace('/\s+/', ' ', trim($_GET['search'])) : '';
    $reason = isset($_GET['reason']) ? trim($_GET['reason']) : 'all';
    $page = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limit = isset($_GET['limit']) ? min(max(1, (int)$_GET['limit']), 100) : 25;
    $offset = ($page - 1) * $limit;

    try {
        $whereClause = "WHERE l.is_recycled = 1";
        $params = [];

        if ($search !== '') {
            $s = "%{$search}%";
            $whereClause .= "
                AND (
                    LOWER(TRIM(c.name)) LIKE LOWER(?)
                    OR LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?)
                    OR LOWER(TRIM(COALESCE(c.customer_code, ''))) LIKE LOWER(?)
                    OR LOWER(TRIM(l.loan_code)) LIKE LOWER(?)
                )
            ";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }

        if ($reason === 'auto_completed' || $reason === 'manual_admin') {
            $whereClause .= " AND l.recycle_reason = ?";
            $params[] = $reason;
        }

        $stmt = $pdo->prepare("
            SELECT COUNT(*)
            FROM loans l
            INNER JOIN customers c ON l.customer_id = c.id
            {$whereClause}
        ");
        $stmt->execute($params);
        $total = (int)$stmt->fetchColumn();

        $stmt = $pdo->prepare("
            SELECT
                l.id,
                l.customer_id,
                l.loan_code,
                l.loan_amount,
                l.emi_amount,
                l.loan_type,
                l.no_of_count,
                l.start_date,
                l.status,
                l.completed_at,
                l.disbursed_amount,
                l.disbursed_date,
                l.created_at AS joining_date,
                l.is_recycled,
                l.recycled_at,
                l.recycled_by,
                l.recycle_reason,
                COALESCE(l.original_status, l.status) AS original_status,
                c.name AS customer_name,
                c.customer_code,
                c.mobile,
                u.name AS recycled_by_name,
                COALESCE(es_agg.total_installments, 0) AS total_installments,
                COALESCE(es_agg.paid_installments, 0) AS paid_installments,
                COALESCE(es_agg.unpaid_installments, 0) AS unpaid_installments,
                COALESCE(es_agg.total_paid, 0) AS total_paid,
                COALESCE(es_agg.pending_amount, 0) AS pending_amount,
                es_agg.last_schedule_paid_date,
                col_agg.last_collection_date
            FROM loans l
            INNER JOIN customers c ON l.customer_id = c.id
            LEFT JOIN users u ON l.recycled_by = u.id
            LEFT JOIN (
                SELECT
                    loan_id,
                    COUNT(*) AS total_installments,
                    SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_installments,
                    SUM(CASE WHEN status != 'paid' THEN 1 ELSE 0 END) AS unpaid_installments,
                    SUM(amount_paid) AS total_paid,
                    SUM(GREATEST(0, amount_due - amount_paid)) AS pending_amount,
                    MAX(paid_date) AS last_schedule_paid_date
                FROM emi_schedules
                WHERE is_deleted = 0
                GROUP BY loan_id
            ) es_agg ON es_agg.loan_id = l.id
            LEFT JOIN (
                SELECT loan_id, MAX(payment_date) AS last_collection_date
                FROM collections
                WHERE is_deleted = 0
                GROUP BY loan_id
            ) col_agg ON col_agg.loan_id = l.id
            {$whereClause}
            ORDER BY l.recycled_at DESC, l.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ");
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $items = [];
        foreach ($rows as $row) {
            $origStatus = $row['original_status'] ?: $row['status'];
            $isCompleted = ($origStatus === 'completed' || $origStatus === 'foreclosed');
            $completionDate = $isCompleted
                ? ($row['last_collection_date'] ?: ($row['last_schedule_paid_date'] ?: ($row['completed_at'] ?: null)))
                : null;

            $items[] = [
                'id' => (int)$row['id'],
                'customer_id' => (int)$row['customer_id'],
                'loan_code' => $row['loan_code'],
                'loan_amount' => (float)$row['loan_amount'],
                'emi_amount' => (float)$row['emi_amount'],
                'loan_type' => $row['loan_type'],
                'no_of_count' => (int)$row['no_of_count'],
                'joining_date' => $row['joining_date'] ?: null,
                'start_date' => $row['start_date'] ?: null,
                'completion_date' => $completionDate,
                'total_installments' => (int)$row['total_installments'] > 0 ? (int)$row['total_installments'] : (int)$row['no_of_count'],
                'paid_installments' => (int)$row['paid_installments'],
                'unpaid_installments' => (int)$row['unpaid_installments'],
                'total_paid' => (float)$row['total_paid'],
                'pending_amount' => (float)$row['pending_amount'],
                'original_status' => $origStatus,
                'recycled_at' => $row['recycled_at'] ?: null,
                'recycled_by' => $row['recycled_by'] ? (int)$row['recycled_by'] : null,
                'recycle_reason' => $row['recycle_reason'] ?: 'manual_admin',
                'moved_by_label' => ($row['recycle_reason'] === 'auto_completed')
                    ? 'Automatic'
                    : ($row['recycled_by_name'] ?: 'Admin'),
                'customer_name' => $row['customer_name'],
                'customer_code' => $row['customer_code'],
                'mobile' => $row['mobile'] ?: null,
                'disbursed_amount' => $row['disbursed_amount'] !== null ? (float)$row['disbursed_amount'] : null,
                'disbursed_date' => $row['disbursed_date'] ?: null,
            ];
        }

        echo json_encode([
            'items' => $items,
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleGetRecycleBinItem($id) {
    requireRecycleBinAdmin();
    $pdo = getDbConnection();
    $loanId = (int)$id;
    if ($loanId <= 0) {
        http_response_code(400);
        echo json_encode(["error" => "Invalid chit ID"]);
        return;
    }

    try {
        $stmt = $pdo->prepare("
            SELECT
                l.*,
                l.created_at AS joining_date,
                COALESCE(l.original_status, l.status) AS resolved_original_status,
                c.name AS customer_name,
                c.customer_code,
                c.mobile,
                c.address,
                COALESCE(c.nominee_name, nom.name) AS nominee_name,
                u.name AS recycled_by_name
            FROM loans l
            INNER JOIN customers c ON l.customer_id = c.id
            LEFT JOIN customers nom ON c.nominee_id = nom.id
            LEFT JOIN users u ON l.recycled_by = u.id
            WHERE l.id = ? AND l.is_recycled = 1
        ");
        $stmt->execute([$loanId]);
        $loan = $stmt->fetch();

        if (!$loan) {
            http_response_code(404);
            echo json_encode(["error" => "Archived chit record not found in Recycle Bin"]);
            return;
        }

        $stmt = $pdo->prepare("
            SELECT id, installment_number, due_date, amount_due, amount_paid, status, paid_date
            FROM emi_schedules
            WHERE loan_id = ? AND is_deleted = 0
            ORDER BY installment_number ASC
        ");
        $stmt->execute([$loanId]);
        $schedules = $stmt->fetchAll();

        $stmt = $pdo->prepare("
            SELECT
                col.id, col.emi_schedule_id, es.installment_number,
                col.amount_received, col.amount_cash, col.amount_upi, col.amount_excess,
                col.document_charges, col.payment_mode, col.payment_date, col.remarks,
                col.collection_group, u.name AS collector_name
            FROM collections col
            LEFT JOIN emi_schedules es ON col.emi_schedule_id = es.id
            LEFT JOIN users u ON col.created_by = u.id
            WHERE col.loan_id = ? AND col.is_deleted = 0
            ORDER BY col.payment_date DESC, col.id DESC
        ");
        $stmt->execute([$loanId]);
        $payments = $stmt->fetchAll();

        $stmt = $pdo->prepare("
            SELECT ld.*, u.name AS created_by_name
            FROM loan_disbursements ld
            LEFT JOIN users u ON ld.created_by = u.id
            WHERE ld.loan_id = ? AND ld.is_deleted = 0
            ORDER BY ld.disbursed_date ASC, ld.id ASC
        ");
        $stmt->execute([$loanId]);
        $disbursements = $stmt->fetchAll();

        $origStatus = $loan['resolved_original_status'];
        $isCompleted = ($origStatus === 'completed' || $origStatus === 'foreclosed');
        $lastPayDate = count($payments) > 0 ? $payments[0]['payment_date'] : null;
        $lastPaidSchedDate = null;
        foreach ($schedules as $s) {
            if (!empty($s['paid_date']) && ($lastPaidSchedDate === null || $s['paid_date'] > $lastPaidSchedDate)) {
                $lastPaidSchedDate = $s['paid_date'];
            }
        }
        $expectedCompletionDate = count($schedules) > 0 ? $schedules[count($schedules) - 1]['due_date'] : null;

        echo json_encode([
            'id' => (int)$loan['id'],
            'loan_code' => $loan['loan_code'],
            'loan_amount' => (float)$loan['loan_amount'],
            'emi_amount' => (float)$loan['emi_amount'],
            'loan_type' => $loan['loan_type'],
            'no_of_count' => (int)$loan['no_of_count'],
            'original_status' => $origStatus,
            'joining_date' => $loan['joining_date'] ?: null,
            'start_date' => $loan['start_date'] ?: null,
            'completion_date' => $isCompleted ? ($lastPayDate ?: ($lastPaidSchedDate ?: ($loan['completed_at'] ?: null))) : null,
            'expected_completion_date' => !$isCompleted ? $expectedCompletionDate : null,
            'recycled_at' => $loan['recycled_at'] ?: null,
            'recycle_reason' => $loan['recycle_reason'] ?: 'manual_admin',
            'moved_by_label' => ($loan['recycle_reason'] === 'auto_completed') ? 'Automatic' : ($loan['recycled_by_name'] ?: 'Admin'),
            'disbursed_amount' => $loan['disbursed_amount'] !== null ? (float)$loan['disbursed_amount'] : null,
            'disbursed_date' => $loan['disbursed_date'] ?: null,
            'customer' => [
                'id' => (int)$loan['customer_id'],
                'name' => $loan['customer_name'],
                'customer_code' => $loan['customer_code'],
                'mobile' => $loan['mobile'] ?: null,
                'address' => $loan['address'] ?: null,
                'nominee_name' => $loan['nominee_name'] ?: null,
            ],
            'schedules' => $schedules,
            'payments' => $payments,
            'disbursements' => $disbursements,
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleMoveLoanToRecycleBin($id) {
    $payload = requireRecycleBinAdmin();
    $pdo = getDbConnection();
    $loanId = (int)$id;
    if ($loanId <= 0) {
        http_response_code(400);
        echo json_encode(["error" => "Invalid chit ID"]);
        return;
    }

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_recycled = 0 AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$loanId]);
        $loan = $stmt->fetch();

        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Active chit not found or already in Recycle Bin"]);
            return;
        }

        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$loan['customer_id']]);
        $custName = $stmt->fetchColumn() ?: 'Unknown';

        $stmt = $pdo->prepare("
            UPDATE loans
            SET is_recycled = 1,
                is_deleted = 1,
                recycled_at = NOW(),
                recycled_by = ?,
                recycle_reason = 'manual_admin',
                original_status = ?,
                updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$payload['userId'], $loan['status'], $payload['userId'], $loanId]);

        logActivity($pdo, $payload['userId'], 'Chit Moved to Recycle Bin', "Admin moved chit {$loan['loan_code']} ({$custName}, status: {$loan['status']}) to Recycle Bin");
        $pdo->commit();
        echo json_encode(["message" => "Chit moved to Recycle Bin successfully", "id" => $loanId]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        sendDbError($e);
    }
}

function handleRestoreFromRecycleBin($id) {
    $payload = requireRecycleBinAdmin();
    $pdo = getDbConnection();
    $loanId = (int)$id;
    if ($loanId <= 0) {
        http_response_code(400);
        echo json_encode(["error" => "Invalid chit ID"]);
        return;
    }

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_recycled = 1 FOR UPDATE");
        $stmt->execute([$loanId]);
        $loan = $stmt->fetch();

        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Chit record not found in Recycle Bin"]);
            return;
        }

        $restoredStatus = $loan['original_status'] ?: ($loan['status'] ?: 'active');
        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$loan['customer_id']]);
        $custName = $stmt->fetchColumn() ?: 'Unknown';

        $stmt = $pdo->prepare("
            UPDATE loans
            SET is_recycled = 0,
                is_deleted = 0,
                status = ?,
                recycled_at = NULL,
                recycled_by = NULL,
                recycle_reason = NULL,
                original_status = NULL,
                updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$restoredStatus, $payload['userId'], $loanId]);

        logActivity($pdo, $payload['userId'], 'Chit Restored from Recycle Bin', "Admin restored chit {$loan['loan_code']} ({$custName}) with status: {$restoredStatus}");
        $pdo->commit();
        echo json_encode([
            "message" => "Chit restored successfully",
            "id" => $loanId,
            "restored_status" => $restoredStatus,
        ]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        sendDbError($e);
    }
}
