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
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : '';
    $sortBy = isset($_GET['sortBy']) && trim($_GET['sortBy']) !== '' ? trim($_GET['sortBy']) : 'created_at';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';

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
            if ($loanType === 'weekly_80') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
            } else if ($loanType === 'weekly') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
            } else {
                $baseWhere .= ' AND l.loan_type = ?';
                $params[] = $loanType;
            }
        }
        if ($customerId) {
            $baseWhere .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($staffId) {
            $baseWhere .= ' AND c.created_by = ?';
            $params[] = $staffId;
        }
        if ($search !== '') {
            $baseWhere .= ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }
        if ($nomineeFilter === 'with') {
            $baseWhere .= " AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $baseWhere .= " AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = ''))";
        }

        $sortMap = [
            'created_at' => 'c.created_at',
            'payment_date' => 'c.payment_date',
            'customer_name' => 'cust.name',
            'customer_code' => 'cust.customer_code',
            'mobile' => 'cust.mobile',
            'loan_code' => 'l.loan_code',
            'loan_type' => 'l.loan_type',
            'amount_received' => 'c.amount_received',
            'payment_mode' => 'c.payment_mode',
            'collector_name' => 'u.name'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'c.created_at';
        if ($orderCol === 'c.created_at') {
            $orderClause = "ORDER BY c.created_at {$sortOrder}, c.id {$sortOrder}";
        } else if ($sortBy === 'loan_code' || $orderCol === 'l.loan_code') {
            $orderClause = "ORDER BY LENGTH(l.loan_code) {$sortOrder}, l.loan_code {$sortOrder}, c.created_at ASC, c.id ASC";
        } else {
            $orderClause = "ORDER BY {$orderCol} {$sortOrder}, c.created_at ASC, c.id ASC";
        }

        $summaryQuery = "
            SELECT 
              COUNT(*) as total,
              COALESCE(SUM(GREATEST(c.amount_received - IFNULL(c.amount_excess, 0), 0)), 0) as totalCollected,
              COALESCE(SUM(c.amount_cash), 0) as totalCash,
              COALESCE(SUM(c.amount_upi), 0) as totalUpi,
              COALESCE(SUM(c.document_charges), 0) as totalDocumentCharges
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            {$baseWhere}
        ";
        $stmt = $pdo->prepare($summaryQuery);
        $stmt->execute($params);
        $summaryRow = $stmt->fetch();
        $total = (int)($summaryRow['total'] ?? 0);
        $summary = [
            'totalCollected' => (float)($summaryRow['totalCollected'] ?? 0),
            'totalCash' => (float)($summaryRow['totalCash'] ?? 0),
            'totalUpi' => (float)($summaryRow['totalUpi'] ?? 0),
            'totalDocumentCharges' => (float)($summaryRow['totalDocumentCharges'] ?? 0.00),
        ];

        $dataQuery = "
            SELECT c.*, l.loan_code, l.loan_type, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as collector_name
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN users u ON c.created_by = u.id
            {$baseWhere}
            {$orderClause}
        ";

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $dataQuery .= " LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->prepare($dataQuery);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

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

        $stmt = $pdo->prepare($dataQuery);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['amount_received'] = (float)$row['amount_received'];
            $row['amount_cash'] = (float)$row['amount_cash'];
            $row['amount_upi'] = (float)$row['amount_upi'];
            $row['document_charges'] = (float)($row['document_charges'] ?? 0.00);
        }

        if ($page || $limitParam) {
            echo json_encode([
                "data" => $rows,
                "total" => $total,
                "summary" => $summary
            ]);
            return;
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        sendDbError($e);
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
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : '';
    $sortBy = isset($_GET['sortBy']) && trim($_GET['sortBy']) !== '' ? trim($_GET['sortBy']) : 'created_at';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';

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
            if ($loanType === 'weekly_80') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
            } else if ($loanType === 'weekly') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
            } else {
                $baseWhere .= ' AND l.loan_type = ?';
                $params[] = $loanType;
            }
        }
        if ($customerId) {
            $baseWhere .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($staffId) {
            $baseWhere .= ' AND l.created_by = ?';
            $params[] = $staffId;
        }
        if ($search !== '') {
            $baseWhere .= ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }
        if ($nomineeFilter === 'with') {
            $baseWhere .= " AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $baseWhere .= " AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = ''))";
        }

        $sortMap = [
            'due_date' => 'es.due_date',
            'customer_name' => 'cust.name',
            'customer_code' => 'cust.customer_code',
            'mobile' => 'cust.mobile',
            'loan_code' => 'l.loan_code',
            'loan_type' => 'l.loan_type',
            'installment_number' => 'es.installment_number',
            'amount_due' => 'es.amount_due',
            'amount_paid' => 'es.amount_paid',
            'disbursed_by_name' => 'u.name'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'l.loan_code';
        if ($sortBy === 'loan_code' || $orderCol === 'l.loan_code') {
            $orderClause = "ORDER BY LENGTH(l.loan_code) {$sortOrder}, l.loan_code {$sortOrder}, es.id ASC";
        } else {
            $orderClause = "ORDER BY {$orderCol} {$sortOrder}, es.id ASC";
        }

        $summaryQuery = "
            SELECT 
              COUNT(*) as total,
              COALESCE(SUM(es.amount_due - es.amount_paid), 0) as totalOutstanding,
              COALESCE(SUM(es.amount_due), 0) as totalDue,
              COALESCE(SUM(es.amount_paid), 0) as totalPaid
            FROM emi_schedules es
            JOIN loans l ON es.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            {$baseWhere}
        ";
        $stmt = $pdo->prepare($summaryQuery);
        $stmt->execute($params);
        $summaryRow = $stmt->fetch();
        $total = (int)($summaryRow['total'] ?? 0);
        $summary = [
            'totalOutstanding' => (float)($summaryRow['totalOutstanding'] ?? 0),
            'totalDue' => (float)($summaryRow['totalDue'] ?? 0),
            'totalPaid' => (float)($summaryRow['totalPaid'] ?? 0),
        ];

        $dataQuery = "
            SELECT es.*, l.loan_code, l.loan_type, l.emi_amount, cust.name as customer_name, cust.customer_code, cust.mobile, COALESCE(cust.nominee_name, nom.name) as nominee_name, cust.aadhaar_number, u.name as disbursed_by_name
            FROM emi_schedules es
            JOIN loans l ON es.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            LEFT JOIN users u ON l.created_by = u.id
            {$baseWhere}
            {$orderClause}
        ";

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $dataQuery .= " LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->prepare($dataQuery);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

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

        $stmt = $pdo->prepare($dataQuery);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['amount_due'] = (float)$row['amount_due'];
            $row['amount_paid'] = (float)$row['amount_paid'];
            $row['emi_amount'] = (float)$row['emi_amount'];
        }

        if ($page || $limitParam) {
            echo json_encode([
                "data" => $rows,
                "total" => $total,
                "summary" => $summary
            ]);
            return;
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleGetAuditLogs() {
    getAuthPayload();
    $pdo = getDbConnection();

    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : null;
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : null;
    $status = isset($_GET['status']) ? trim($_GET['status']) : null;
    $staffId = isset($_GET['staffId']) ? (int)$_GET['staffId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $sortBy = isset($_GET['sortBy']) ? trim($_GET['sortBy']) : 'action_date';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'asc' ? 'ASC' : 'DESC';

    try {
        // Build index-friendly per-branch predicates so date & staff filters use indexes before UNION ALL
        $buildBranchFilter = function ($dateCol, $userCol) use ($startDate, $endDate, $staffId) {
            $clauses = [];
            $p = [];
            if ($startDate) {
                $clauses[] = "{$dateCol} >= ?";
                $p[] = $startDate . ' 00:00:00';
            }
            if ($endDate) {
                $clauses[] = "{$dateCol} <= ?";
                $p[] = $endDate . ' 23:59:59';
            }
            if ($staffId) {
                $clauses[] = "{$userCol} = ?";
                $p[] = $staffId;
            }
            return [implode(' AND ', $clauses), $p];
        };

        list($fAudit, $pAudit) = $buildBranchFilter('a.action_date', 'a.user_id');
        list($fCust, $pCust) = $buildBranchFilter('c.created_at', 'c.created_by');
        list($fLoan, $pLoan) = $buildBranchFilter('l.created_at', 'l.created_by');
        list($fDisb, $pDisb) = $buildBranchFilter('l.updated_at', 'l.updated_by');
        list($fCol, $pCol) = $buildBranchFilter('col.created_at', 'col.created_by');

        $unionParams = array_merge($pAudit, $pCust, $pLoan, $pDisb, $pCol);

        $unionQuery = "
            SELECT 
                a.action_type COLLATE utf8mb4_unicode_ci as action_type,
                a.action_date,
                IFNULL(u.name, 'System') COLLATE utf8mb4_unicode_ci as staff_name,
                a.details COLLATE utf8mb4_unicode_ci as details,
                a.user_id as user_id
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            " . ($fAudit ? "WHERE {$fAudit}" : "") . "

            UNION ALL

            SELECT 
                'Customer Registered' COLLATE utf8mb4_unicode_ci as action_type,
                c.created_at as action_date,
                IFNULL(u.name, 'System') COLLATE utf8mb4_unicode_ci as staff_name,
                CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')') COLLATE utf8mb4_unicode_ci as details,
                c.created_by as user_id
            FROM customers c
            LEFT JOIN users u ON c.created_by = u.id
            WHERE " . ($fCust ? "{$fCust} AND " : "") . "NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Customer Registered' 
                  AND al.details COLLATE utf8mb4_unicode_ci = CONCAT('Registered customer ', c.name, ' (', c.customer_code, ')') COLLATE utf8mb4_unicode_ci
            )

            UNION ALL

            SELECT 
                'Loan Agreement Created' COLLATE utf8mb4_unicode_ci as action_type,
                l.created_at as action_date,
                IFNULL(u.name, 'System') COLLATE utf8mb4_unicode_ci as staff_name,
                CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name) COLLATE utf8mb4_unicode_ci as details,
                l.created_by as user_id
            FROM loans l
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON l.created_by = u.id
            WHERE " . ($fLoan ? "{$fLoan} AND " : "") . "NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Loan Agreement Created' 
                  AND al.details COLLATE utf8mb4_unicode_ci = CONCAT('Created loan agreement ', l.loan_code, ' of ₹', l.loan_amount, ' for ', cust.name) COLLATE utf8mb4_unicode_ci
            )

            UNION ALL

            SELECT 
                'Loan Disbursed' COLLATE utf8mb4_unicode_ci as action_type,
                l.updated_at as action_date,
                IFNULL(u.name, 'System') COLLATE utf8mb4_unicode_ci as staff_name,
                CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')') COLLATE utf8mb4_unicode_ci as details,
                l.updated_by as user_id
            FROM loans l
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON l.updated_by = u.id
            WHERE l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0
              " . ($fDisb ? "AND {$fDisb}" : "") . "
              AND NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Loan Disbursed' 
                  AND al.details COLLATE utf8mb4_unicode_ci = CONCAT('Disbursed ₹', l.disbursed_amount, ' for loan ', l.loan_code, ' (', cust.name, ')') COLLATE utf8mb4_unicode_ci
              )

            UNION ALL

            SELECT 
                'Payment Collected' COLLATE utf8mb4_unicode_ci as action_type,
                col.created_at as action_date,
                IFNULL(u.name, 'System') COLLATE utf8mb4_unicode_ci as staff_name,
                CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code) COLLATE utf8mb4_unicode_ci as details,
                col.created_by as user_id
            FROM collections col
            JOIN loans l ON col.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN users u ON col.created_by = u.id
            WHERE " . ($fCol ? "{$fCol} AND " : "") . "NOT EXISTS (
                SELECT 1 FROM audit_logs al 
                WHERE al.action_type = 'Payment Collected' 
                  AND al.details COLLATE utf8mb4_unicode_ci = CONCAT('Collected ₹', col.amount_received, ' (', col.payment_mode, ') from ', cust.name, ' for loan ', l.loan_code) COLLATE utf8mb4_unicode_ci
            )
        ";

        $outerWhere = " WHERE 1=1";
        $params = $unionParams;

        if ($status && $status !== 'all') {
            $sLower = strtolower($status);
            if ($sLower === 'created') {
                $outerWhere .= " AND (combined.action_type LIKE '%Create%' OR combined.action_type LIKE '%Add%' OR combined.action_type LIKE '%Register%' OR combined.action_type LIKE '%Collected%' OR combined.action_type LIKE '%Disbursed%')";
            } else if ($sLower === 'updated') {
                $outerWhere .= " AND (combined.action_type LIKE '%Update%' OR combined.action_type LIKE '%Edit%')";
            } else if ($sLower === 'deleted') {
                $outerWhere .= " AND (combined.action_type LIKE '%Delete%' OR combined.action_type LIKE '%Cancel%')";
            } else {
                $outerWhere .= " AND combined.action_type LIKE ?";
                $params[] = "%{$status}%";
            }
        }
        if ($search !== '') {
            $outerWhere .= " AND (combined.action_type LIKE ? OR combined.staff_name LIKE ? OR combined.details LIKE ?)";
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s;
        }

        $sortMap = [
            'action_date' => 'combined.action_date',
            'action_type' => 'combined.action_type',
            'staff_name' => 'combined.staff_name',
            'details' => 'combined.details'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'combined.action_date';
        $orderClause = "ORDER BY {$orderCol} {$sortOrder}";

        $countQuery = "SELECT COUNT(*) as total FROM ({$unionQuery}) as combined {$outerWhere}";
        $stmt = $pdo->prepare($countQuery);
        $stmt->execute($params);
        $total = (int)$stmt->fetchColumn();

        $dataQuery = "SELECT * FROM ({$unionQuery}) as combined {$outerWhere} {$orderClause}";

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $dataQuery .= " LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->prepare($dataQuery);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            echo json_encode([
                "data" => $rows,
                "total" => $total
            ]);
            return;
        }

        $stmt = $pdo->prepare($dataQuery);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        if ($page || $limitParam) {
            echo json_encode([
                "data" => $rows,
                "total" => $total
            ]);
            return;
        }

        echo json_encode($rows);
    } catch (Throwable $e) {
        sendDbError($e);
    }
}

function handleGetPendingSummaryReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $customerId = isset($_GET['customerId']) ? (int)$_GET['customerId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : '';
    $sortBy = isset($_GET['sortBy']) && trim($_GET['sortBy']) !== '' ? trim($_GET['sortBy']) : 'created_at';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';

    try {
        $where = " WHERE l.is_deleted = 0 AND l.status = 'active'";
        $params = [];

        if ($loanType && $loanType !== 'all') {
            if ($loanType === 'weekly_80') {
                $where .= " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
            } else if ($loanType === 'weekly') {
                $where .= " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
            } else {
                $where .= ' AND l.loan_type = ?';
                $params[] = $loanType;
            }
        }
        if ($customerId) {
            $where .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($search !== '') {
            $where .= " AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)";
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }
        if ($nomineeFilter === 'with') {
            $where .= " AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $where .= " AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = ''))";
        }

        $sortMap = [
            'customer_name' => 'cust.name',
            'customer_code' => 'cust.customer_code',
            'mobile' => 'cust.mobile',
            'nominee_name' => 'COALESCE(cust.nominee_name, nom.name)',
            'loan_code' => 'l.loan_code',
            'loan_amount' => 'l.loan_amount',
            'disbursed_amount' => 'l.disbursed_amount',
            'total_paid' => 'total_paid',
            'pending_amount' => 'pending_amount',
            'pending_emi_count' => 'pending_emi_count'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'l.loan_code';
        if ($sortBy === 'loan_code' || $orderCol === 'l.loan_code') {
            $orderClause = "ORDER BY LENGTH(l.loan_code) {$sortOrder}, l.loan_code {$sortOrder}, l.id DESC";
        } else {
            $orderClause = "ORDER BY {$orderCol} {$sortOrder}, l.id DESC";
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
            {$orderClause}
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

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $totalCount = count($rows);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $pagedRows = array_slice($rows, $offsetVal, $limitVal);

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
        sendDbError($e);
    }
}

function handleGetCustomerCollectedReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : null;
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : null;
    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $customerId = isset($_GET['customerId']) ? (int)$_GET['customerId'] : null;
    $staffId = isset($_GET['staffId']) ? (int)$_GET['staffId'] : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : '';
    $sortBy = isset($_GET['sortBy']) && trim($_GET['sortBy']) !== '' ? trim($_GET['sortBy']) : 'created_at';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';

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
            if ($loanType === 'weekly_80') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
            } else if ($loanType === 'weekly') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
            } else {
                $baseWhere .= ' AND l.loan_type = ?';
                $params[] = $loanType;
            }
        }
        if ($customerId) {
            $baseWhere .= ' AND cust.id = ?';
            $params[] = $customerId;
        }
        if ($staffId) {
            $baseWhere .= ' AND c.created_by = ?';
            $params[] = $staffId;
        }
        if ($search !== '') {
            $baseWhere .= ' AND (cust.name LIKE ? OR cust.customer_code LIKE ? OR cust.mobile LIKE ? OR l.loan_code LIKE ?)';
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }
        if ($nomineeFilter === 'with') {
            $baseWhere .= " AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND cust.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $baseWhere .= " AND (cust.nominee_id IS NULL AND (cust.nominee_name IS NULL OR cust.nominee_name = ''))";
        }

        $sortMap = [
            'created_at' => 'MIN(c.created_at)',
            'loan_code' => 'MIN(l.loan_code)',
            'customer_name' => 'cust.name',
            'customer_code' => 'cust.customer_code',
            'mobile' => 'cust.mobile',
            'total_amount_paid' => 'total_amount_paid',
            'total_cash' => 'total_cash',
            'total_upi' => 'total_upi',
            'last_payment_date' => 'last_payment_date'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'MIN(c.created_at)';
        if ($orderCol === 'MIN(c.created_at)') {
            $orderClause = "ORDER BY MIN(c.created_at) {$sortOrder}, MIN(c.id) {$sortOrder}";
        } else if ($sortBy === 'loan_code' || $orderCol === 'MIN(l.loan_code)') {
            $orderClause = "ORDER BY LENGTH(MIN(l.loan_code)) {$sortOrder}, MIN(l.loan_code) {$sortOrder}, MIN(c.created_at) ASC, MIN(c.id) ASC";
        } else {
            $orderClause = "ORDER BY {$orderCol} {$sortOrder}, MIN(c.created_at) ASC, MIN(c.id) ASC";
        }

        $groupQuery = "
            SELECT 
                cust.id as customer_id,
                cust.name as customer_name,
                cust.customer_code,
                cust.mobile,
                cust.aadhaar_number,
                COALESCE(cust.nominee_name, nom.name) as nominee_name,
                MIN(l.loan_code) as min_loan_code,
                GROUP_CONCAT(DISTINCT l.loan_code ORDER BY l.loan_code ASC SEPARATOR ', ') as loan_code,
                GROUP_CONCAT(DISTINCT l.loan_type ORDER BY l.loan_type ASC SEPARATOR ', ') as loan_type,
                COALESCE(SUM(GREATEST(c.amount_received - IFNULL(c.amount_excess, 0), 0)), 0) as total_amount_paid,
                COALESCE(SUM(c.amount_cash), 0) as total_cash,
                COALESCE(SUM(c.amount_upi), 0) as total_upi,
                COALESCE(SUM(c.document_charges), 0) as total_document_charges,
                MAX(c.payment_date) as last_payment_date,
                COUNT(c.id) as payment_count
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            {$baseWhere}
            GROUP BY cust.id
            HAVING SUM(c.amount_received) > 0
            {$orderClause}
        ";

        $stmt = $pdo->prepare($groupQuery);
        $stmt->execute($params);
        $allRows = $stmt->fetchAll();

        $totalPaidCustomers = count($allRows);
        $totalCollectedAmount = 0;
        $totalCash = 0;
        $totalUpi = 0;
        $totalDocumentCharges = 0;

        foreach ($allRows as &$row) {
            $row['total_amount_paid'] = (float)$row['total_amount_paid'];
            $row['total_cash'] = (float)$row['total_cash'];
            $row['total_upi'] = (float)$row['total_upi'];
            $row['total_document_charges'] = (float)$row['total_document_charges'];
            $row['payment_count'] = (int)$row['payment_count'];

            $totalCollectedAmount += $row['total_amount_paid'];
            $totalCash += $row['total_cash'];
            $totalUpi += $row['total_upi'];
            $totalDocumentCharges += $row['total_document_charges'];
        }
        unset($row);

        $summary = [
            "totalPaidCustomers" => $totalPaidCustomers,
            "totalCollectedAmount" => $totalCollectedAmount,
            "totalCash" => $totalCash,
            "totalUpi" => $totalUpi,
            "totalDocumentCharges" => $totalDocumentCharges
        ];

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $pagedRows = array_slice($allRows, $offsetVal, $limitVal);

            echo json_encode([
                "data" => $pagedRows,
                "total" => $totalPaidCustomers,
                "summary" => $summary
            ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            return;
        }

        echo json_encode([
            "data" => $allRows,
            "total" => $totalPaidCustomers,
            "summary" => $summary
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

    } catch (Throwable $e) {
        sendDbError($e);
    }
}

function handleGetNomineeCollectedReport() {
    getAuthPayload();
    $pdo = getDbConnection();

    $startDate = isset($_GET['startDate']) ? trim($_GET['startDate']) : null;
    $endDate = isset($_GET['endDate']) ? trim($_GET['endDate']) : null;
    $loanType = isset($_GET['loanType']) ? trim($_GET['loanType']) : null;
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $sortBy = isset($_GET['sortBy']) && trim($_GET['sortBy']) !== '' ? trim($_GET['sortBy']) : 'created_at';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';

    try {
        $baseWhere = " WHERE c.is_deleted = 0 AND l.is_deleted = 0 AND (cust.nominee_id IS NOT NULL OR (cust.nominee_name IS NOT NULL AND TRIM(cust.nominee_name) != ''))";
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
            if ($loanType === 'weekly_80') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND l.no_of_count = 80";
            } else if ($loanType === 'weekly') {
                $baseWhere .= " AND l.loan_type = 'weekly' AND (l.no_of_count IS NULL OR l.no_of_count != 80)";
            } else {
                $baseWhere .= ' AND l.loan_type = ?';
                $params[] = $loanType;
            }
        }
        if ($search !== '') {
            $baseWhere .= ' AND (COALESCE(nom.name, cust.nominee_name) LIKE ? OR nom.mobile LIKE ? OR cust.name LIKE ?)';
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s;
        }

        $sortMap = [
            'created_at' => 'MIN(c.created_at)',
            'nominee_name' => 'nominee_name',
            'nominee_mobile' => 'nominee_mobile',
            'total_amount_paid' => 'total_amount_paid',
            'total_cash' => 'total_cash',
            'total_upi' => 'total_upi',
            'last_payment_date' => 'last_payment_date',
            'total_customers_paid' => 'total_customers_paid'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'MIN(c.created_at)';
        if ($orderCol === 'MIN(c.created_at)') {
            $orderClause = "ORDER BY MIN(c.created_at) {$sortOrder}, MIN(c.id) {$sortOrder}";
        } else {
            $orderClause = "ORDER BY {$orderCol} {$sortOrder}, MIN(c.created_at) ASC, MIN(c.id) ASC";
        }

        $groupQuery = "
            SELECT 
                COALESCE(cust.nominee_id, LOWER(TRIM(cust.nominee_name))) AS nominee_key,
                cust.nominee_id,
                COALESCE(nom.name, cust.nominee_name) AS nominee_name,
                COALESCE(nom.mobile, '') AS nominee_mobile,
                COALESCE(nom.customer_code, '') AS nominee_code,
                COUNT(DISTINCT cust.id) AS total_customers_paid,
                COUNT(c.id) AS payment_count,
                COALESCE(SUM(GREATEST(c.amount_received - IFNULL(c.amount_excess, 0), 0)), 0) AS total_amount_paid,
                COALESCE(SUM(c.amount_cash), 0) AS total_cash,
                COALESCE(SUM(c.amount_upi), 0) AS total_upi,
                MAX(c.payment_date) AS last_payment_date
            FROM collections c
            JOIN loans l ON c.loan_id = l.id
            JOIN customers cust ON l.customer_id = cust.id
            LEFT JOIN customers nom ON cust.nominee_id = nom.id
            {$baseWhere}
            GROUP BY nominee_key, cust.nominee_id, nominee_name, nominee_mobile, nominee_code
            HAVING SUM(c.amount_received) > 0
            {$orderClause}
        ";

        $stmt = $pdo->prepare($groupQuery);
        $stmt->execute($params);
        $allRows = $stmt->fetchAll();

        $totalPayingNominees = count($allRows);
        $totalCollectedAmount = 0;
        $totalCash = 0;
        $totalUpi = 0;

        foreach ($allRows as &$row) {
            $row['total_customers_paid'] = (int)$row['total_customers_paid'];
            $row['payment_count'] = (int)$row['payment_count'];
            $row['total_amount_paid'] = (float)$row['total_amount_paid'];
            $row['total_cash'] = (float)$row['total_cash'];
            $row['total_upi'] = (float)$row['total_upi'];

            $totalCollectedAmount += $row['total_amount_paid'];
            $totalCash += $row['total_cash'];
            $totalUpi += $row['total_upi'];
        }
        unset($row);

        $summary = [
            "totalPayingNominees" => $totalPayingNominees,
            "totalCollectedAmount" => $totalCollectedAmount,
            "totalCash" => $totalCash,
            "totalUpi" => $totalUpi
        ];

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $pagedRows = array_slice($allRows, $offsetVal, $limitVal);

            echo json_encode([
                "data" => $pagedRows,
                "total" => $totalPayingNominees,
                "summary" => $summary
            ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            return;
        }

        echo json_encode([
            "data" => $allRows,
            "total" => $totalPayingNominees,
            "summary" => $summary
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

    } catch (Throwable $e) {
        sendDbError($e);
    }
}



