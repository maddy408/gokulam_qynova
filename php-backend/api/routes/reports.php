<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function handleGetCollectedReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : null;
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : null;
    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $customerId = isset($_GET['customerId']) ? (int)$_GET['customerId'] : null;
    $staffId = isset($_GET['staffId']) ? (int)$_GET['staffId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : null;

    try {
        $baseWhere = ' WHERE c.is_deleted = 0 AND l.is_deleted = 0';
        $params = [];

        if ($startDate) {
            $baseWhere .= ' AND c.payment_date >= ?';
            $params[] = $startDate;
        }
        if ($endDate) {
            $baseWhere .= ' AND c.payment_date <= ?';
            $params[] = $endDate;
        }
        if ($loanType && $loanType !== 'all') {
            $baseWhere .= ' AND l.loan_type = ?';
            $params[] = $loanType;
        }
        if ($customerId) {
            $baseWhere .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($staffId) {
            $baseWhere .= ' AND c.created_by = ?';
            $params[] = $staffId;
        }

        if ($page && $limit) {
            $offset = ($page - 1) * $limit;

            // Total count
            $countQuery = "
                SELECT COUNT(*) as total
                FROM collections c
                JOIN loans l ON c.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                {$baseWhere}
            ";
            $stmt = $pdo->prepare($countQuery);
            $stmt->execute($params);
            $total = (int)$stmt->fetchColumn();

            $offsetVal = max(0, ($page - 1) * $limit);
            $limitVal = max(1, $limit);

            // Paginated List
            $dataQuery = "
                SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as collector_name
                FROM collections c
                JOIN loans l ON c.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                LEFT JOIN customers nom ON cust.nominee_id = nom.id
                LEFT JOIN users u ON c.created_by = u.id
                {$baseWhere}
                ORDER BY c.payment_date DESC, c.id DESC
                LIMIT {$limitVal} OFFSET {$offsetVal}
            ";
            $stmt = $pdo->prepare($dataQuery);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            // Aggregate sums
            $sumQuery = "
                SELECT 
                  COALESCE(SUM(c.amount_received), 0) as totalCollected,
                  COALESCE(SUM(c.amount_cash), 0) as totalCash,
                  COALESCE(SUM(c.amount_upi), 0) as totalUpi,
                  COALESCE(SUM(c.document_charges), 0) as totalDocumentCharges
                FROM collections c
                JOIN loans l ON c.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                {$baseWhere}
            ";
            $stmt = $pdo->prepare($sumQuery);
            $stmt->execute($params);
            $summary = $stmt->fetch();

            // Cast sums
            $summary['totalCollected'] = (float)$summary['totalCollected'];
            $summary['totalCash'] = (float)$summary['totalCash'];
            $summary['totalUpi'] = (float)$summary['totalUpi'];
            $summary['totalDocumentCharges'] = (float)($summary['totalDocumentCharges'] ?? 0.00);

            foreach ($rows as &$row) {
                $row['amount_received'] = (float)$row['amount_received'];
                $row['amount_cash'] = (float)$row['amount_cash'];
                $row['amount_upi'] = (float)$row['amount_upi'];
                $row['document_charges'] = (float)($row['document_charges'] ?? 0.00);
            }

            echo json_encode([
                "data" => $rows,
                "total" => $total,
                "summary" => $summary
            ]);
            return;
        }

        // Full non-paginated list
        $dataQuery = "
            SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as collector_name
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN users u ON c.created_by = u.id
            {$baseWhere}
            ORDER BY c.payment_date DESC, c.id DESC
        ";
        $stmt = $pdo->prepare($dataQuery);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['amount_received'] = (float)$row['amount_received'];
            $row['amount_cash'] = (float)$row['amount_cash'];
            $row['amount_upi'] = (float)$row['amount_upi'];
            $row['document_charges'] = (float)($row['document_charges'] ?? 0.00);
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleGetPendingReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : null;
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : null;
    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $customerId = isset($_GET['customerId']) ? (int)$_GET['customerId'] : null;
    $staffId = isset($_GET['staffId']) ? (int)$_GET['staffId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : null;

    try {
        $baseWhere = " WHERE es.status != 'paid' AND es.is_deleted = 0 AND l.is_deleted = 0";
        $params = [];

        if ($startDate) {
            $baseWhere .= ' AND es.due_date >= ?';
            $params[] = $startDate;
        }
        if ($endDate) {
            $baseWhere .= ' AND es.due_date <= ?';
            $params[] = $endDate;
        }
        if ($loanType && $loanType !== 'all') {
            $baseWhere .= ' AND l.loan_type = ?';
            $params[] = $loanType;
        }
        if ($customerId) {
            $baseWhere .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($staffId) {
            $baseWhere .= ' AND l.created_by = ?';
            $params[] = $staffId;
        }

        if ($page && $limit) {
            $offset = ($page - 1) * $limit;

            // Total count
            $countQuery = "
                SELECT COUNT(*) as total
                FROM emi_schedules es
                JOIN loans l ON es.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                {$baseWhere}
            ";
            $stmt = $pdo->prepare($countQuery);
            $stmt->execute($params);
            $total = (int)$stmt->fetchColumn();

            $offsetVal = max(0, ($page - 1) * $limit);
            $limitVal = max(1, $limit);

            // Paginated List
            $dataQuery = "
                SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as disbursed_by_name
                FROM emi_schedules es
                JOIN loans l ON es.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                LEFT JOIN customers nom ON cust.nominee_id = nom.id
                LEFT JOIN users u ON l.created_by = u.id
                {$baseWhere}
                ORDER BY es.due_date ASC, es.id ASC
                LIMIT {$limitVal} OFFSET {$offsetVal}
            ";
            $stmt = $pdo->prepare($dataQuery);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            // Aggregate sums
            $sumQuery = "
                SELECT 
                  COALESCE(SUM(es.amount_due - es.amount_paid), 0) as totalOutstanding,
                  COALESCE(SUM(es.amount_due), 0) as totalDue,
                  COALESCE(SUM(es.amount_paid), 0) as totalPaid
                FROM emi_schedules es
                JOIN loans l ON es.loan_id = l.id
                JOIN customers cust ON l.customer_id = cust.id
                {$baseWhere}
            ";
            $stmt = $pdo->prepare($sumQuery);
            $stmt->execute($params);
            $summary = $stmt->fetch();

            // Cast sums
            $summary['totalOutstanding'] = (float)$summary['totalOutstanding'];
            $summary['totalDue'] = (float)$summary['totalDue'];
            $summary['totalPaid'] = (float)$summary['totalPaid'];

            foreach ($rows as &$row) {
                $row['amount_due'] = (float)$row['amount_due'];
                $row['amount_paid'] = (float)$row['amount_paid'];
                $row['emi_amount'] = (float)$row['emi_amount'];
            }

            echo json_encode([
                "data" => $rows,
                "total" => $total,
                "summary" => $summary
            ]);
            return;
        }

        // Full non-paginated list
        $dataQuery = "
            SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as disbursed_by_name
            FROM emi_schedules es
            JOIN loans l ON es.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN users u ON l.created_by = u.id
            {$baseWhere}
            ORDER BY es.due_date ASC, es.id ASC
        ";
        $stmt = $pdo->prepare($dataQuery);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['amount_due'] = (float)$row['amount_due'];
            $row['amount_paid'] = (float)$row['amount_paid'];
            $row['emi_amount'] = (float)$row['emi_amount'];
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleGetAuditLogs() {
    getAuthPayload();
    $pdo = getDbConnection();

    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : null;

    try {
        $unionQuery = "
            SELECT 
                a.action_type,
                a.action_date,
                IFNULL(u.name, 'System') as staff_name,
                a.details
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id

            UNION ALL

            SELECT 
                'Customer Registered' as action_type,
                c.created_at as action_date,
                IFNULL(u.name, 'System') as staff_name,
                CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')') as details
            FROM customers c
            LEFT JOIN users u ON c.created_by = u.id
            WHERE NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Customer Registered' 
                  AND al.details = CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')')
            )

            UNION ALL

            SELECT 
                'Loan Agreement Created' as action_type,
                l.created_at as action_date,
                IFNULL(u.name, 'System') as staff_name,
                CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name) as details
            FROM loans l
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON l.created_by = u.id
            WHERE NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Loan Agreement Created' 
                  AND al.details = CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name)
            )

            UNION ALL

            SELECT 
                'Loan Disbursed' as action_type,
                l.updated_at as action_date,
                IFNULL(u.name, 'System') as staff_name,
                CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')') as details
            FROM loans l
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON l.updated_by = u.id
            WHERE l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0
              AND NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Loan Disbursed' 
                  AND al.details = CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')')
              )

            UNION ALL

            SELECT 
                'Payment Collected' as action_type,
                col.created_at as action_date,
                IFNULL(u.name, 'System') as staff_name,
                CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code) as details
            FROM collections col
            JOIN loans l ON col.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON col.created_by = u.id
            WHERE NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Payment Collected' 
                  AND al.details = CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code)
            )
        ";

        if ($page && $limit) {
            $offsetVal = max(0, ($page - 1) * $limit);
            $limitVal = max(1, $limit);

            $countQuery = "SELECT COUNT(*) as total FROM ({$unionQuery}) as combined";
            $total = (int)$pdo->query($countQuery)->fetchColumn();

            $dataQuery = "{$unionQuery} ORDER BY action_date DESC LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->query($dataQuery);
            $rows = $stmt->fetchAll();

            echo json_encode([
                "data" => $rows,
                "total" => $total
            ]);
            return;
        }

        $dataQuery = "{$unionQuery} ORDER BY action_date DESC LIMIT 100";
        $rows = $pdo->query($dataQuery)->fetchAll();
        echo json_encode($rows);
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(["error" => "Error: " . $e->getMessage()]);
    }
}

function handleGetPendingSummaryReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $customerId = isset($_GET['customerId']) ? (int)$_GET['customerId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : null;

    try {
        $where = " WHERE l.is_deleted = 0 AND l.status = 'active'";
        $params = [];

        if ($loanType && $loanType !== 'all') {
            $where .= ' AND l.loan_type = ?';
            $params[] = $loanType;
        }
        if ($customerId) {
            $where .= ' AND cust.id = ?';
            $params[] = $customerId;
        }

        $query = "
            SELECT 
                l.id as loan_id,
                l.loan_code,
                l.loan_type,
                l.loan_amount,
                l.emi_amount,
                l.no_of_count,
                l.disbursed_amount,
                l.status as loan_status,
                cust.id as customer_id,
                cust.name as customer_name,
                cust.customer_code,
                cust.mobile,
                cust.aadhaar_number,
                COALESCE(cust.nominee_name, nom.name) as nominee_name,
                COALESCE(SUM(es.amount_paid), 0) as total_paid,
                COALESCE(SUM(CASE WHEN es.status != 'paid' AND es.due_date <= CURDATE() THEN (es.amount_due - es.amount_paid) ELSE 0 END), 0) as pending_amount,
                COUNT(CASE WHEN es.status != 'paid' AND es.due_date <= CURDATE() THEN 1 END) as pending_emi_count
            FROM loans l
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN emi_schedules es ON l.id = es.loan_id AND es.is_deleted = 0
            {$where}
            GROUP BY l.id, cust.id
            HAVING pending_amount > 0 OR pending_emi_count > 0
            ORDER BY cust.name ASC, l.id DESC
        ";

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $totalLoanAmount = 0;
        $totalDisbursed = 0;
        $totalPaid = 0;
        $totalPending = 0;

        foreach ($rows as &$r) {
            $r['loan_amount'] = (float)$r['loan_amount'];
            $r['emi_amount'] = (float)$r['emi_amount'];
            $r['disbursed_amount'] = (float)($r['disbursed_amount'] ?? 0);
            $r['total_paid'] = (float)$r['total_paid'];
            $r['pending_amount'] = (float)$r['pending_amount'];
            $r['pending_emi_count'] = (int)$r['pending_emi_count'];

            $totalLoanAmount += $r['loan_amount'];
            $totalDisbursed += $r['disbursed_amount'];
            $totalPaid += $r['total_paid'];
            $totalPending += $r['pending_amount'];
        }
        unset($r);

        $summary = [
            "totalLoans" => count($rows),
            "totalLoanAmount" => $totalLoanAmount,
            "totalDisbursed" => $totalDisbursed,
            "totalPaid" => $totalPaid,
            "totalPending" => $totalPending
        ];

        if ($page && $limit) {
            $totalCount = count($rows);
            $offsetVal = max(0, ($page - 1) * $limit);
            $pagedRows = array_slice($rows, $offsetVal, $limit);

            echo json_encode([
                "data" => $pagedRows,
                "total" => $totalCount,
                "summary" => $summary
            ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            return;
        }

        echo json_encode([
            "data" => $rows,
            "total" => count($rows),
            "summary" => $summary
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(["error" => "Error: " . $e->getMessage()]);
    }
}

