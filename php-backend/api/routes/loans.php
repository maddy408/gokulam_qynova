<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';
require_once __DIR__ . '/../utils/idempotency.php';

// Helper to get N-th occurrence of a weekday in a month
function getNthWeekdayOfMonth($year, $month, $dayOfWeek, $n) {
    $date = new DateTime(sprintf("%04d-%02d-01", $year, $month));
    $count = 0;
    while ((int)$date->format('n') === $month) {
        if ((int)$date->format('w') === $dayOfWeek) {
            $count++;
            if ($count === $n) {
                return clone $date;
            }
        }
        $date->modify('+1 day');
    }
    // Fallback: last occurrence of dayOfWeek in month
    $date = new DateTime(sprintf("%04d-%02d-01", $year, $month));
    $date->modify('last day of this month');
    while ((int)$date->format('w') !== $dayOfWeek) {
        $date->modify('-1 day');
    }
    return $date;
}

// Helper to generate schedule dates
function generateScheduleDates($loanType, $startDateStr, $count, $settings) {
    $dates = [];
    $start = new DateTime($startDateStr);
    
    if ($loanType === 'weekly') {
        $targetDay = isset($settings['weekly_collection_day']) ? (int)$settings['weekly_collection_day'] : 1; // 1 = Monday
        $current = clone $start;
        while ((int)$current->format('w') !== $targetDay) {
            $current->modify('+1 day');
        }
        for ($i = 0; $i < $count; $i++) {
            $dates[] = $current->format('Y-m-d');
            $current->modify('+7 days');
        }
    } else {
        $year = (int)$start->format('Y');
        $month = (int)$start->format('n');
        
        if (isset($settings['monthly_collection_type']) && $settings['monthly_collection_type'] === 'date_of_month') {
            $targetDate = isset($settings['monthly_collection_date_number']) ? (int)$settings['monthly_collection_date_number'] : 4;
            if ((int)$start->format('j') > $targetDate) {
                $month++;
            }
            for ($i = 0; $i < $count; $i++) {
                $m = $month + $i;
                $y = $year + (int)(($m - 1) / 12);
                $m = (($m - 1) % 12) + 1;
                
                $lastDay = (int)(new DateTime("$y-$m-01"))->format('t');
                $actualDate = min($targetDate, $lastDay);
                $dates[] = sprintf("%04d-%02d-%02d", $y, $m, $actualDate);
            }
        } else {
            $dayOfWeek = isset($settings['monthly_collection_day_of_week']) ? (int)$settings['monthly_collection_day_of_week'] : 1;
            $current = clone $start;
            // Find first occurrence of dayOfWeek starting from start date
            while ((int)$current->format('w') !== $dayOfWeek) {
                $current->modify('+1 day');
            }
            for ($i = 0; $i < $count; $i++) {
                $dates[] = $current->format('Y-m-d');
                $current->modify('+28 days');
            }
        }
    }
    return $dates;
}

// Casts loan money fields and attaches each loan's active EMI schedules using a single query.
function attachSchedulesToLoans($pdo, $loans) {
    if (empty($loans)) {
        return $loans;
    }
    $loanIds = array_map(function ($l) { return (int)$l['id']; }, $loans);
    $inClause = implode(',', array_fill(0, count($loanIds), '?'));
    $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE loan_id IN ($inClause) AND is_deleted = 0 ORDER BY loan_id ASC, installment_number ASC");
    $stmt->execute($loanIds);
    $byLoan = [];
    foreach ($stmt->fetchAll() as $s) {
        $s['amount_due'] = (float)$s['amount_due'];
        $s['amount_paid'] = (float)$s['amount_paid'];
        $byLoan[(int)$s['loan_id']][] = $s;
    }
    foreach ($loans as $idx => $loan) {
        $loan['loan_amount'] = (float)$loan['loan_amount'];
        $loan['emi_amount'] = (float)$loan['emi_amount'];
        $loan['excess_balance'] = (float)($loan['excess_balance'] ?? 0.00);
        $loan['document_charges'] = (float)($loan['document_charges'] ?? 0.00);
        if ($loan['disbursed_amount'] !== null) {
            $loan['disbursed_amount'] = (float)$loan['disbursed_amount'];
        }
        $loan['schedules'] = isset($byLoan[(int)$loan['id']]) ? $byLoan[(int)$loan['id']] : [];
        $loans[$idx] = $loan;
    }
    return $loans;
}

// Batch-fetches active collections, cancelled collections, and disbursements for multiple loans
// using chunked IN (...) queries (avoids N+1 queries and parameter limits).
function attachDetailsToLoans($pdo, $loans) {
    if (empty($loans)) {
        return $loans;
    }

    $loanIds = array_values(array_unique(array_map(function ($l) { return (int)$l['id']; }, $loans)));
    $collectionsByLoan = [];
    $cancelledByLoan = [];
    $disbursementsByLoan = [];
    $hasCancelTracking = collectionsHasCancelTracking();

    foreach (array_chunk($loanIds, 500) as $chunk) {
        $inClause = implode(',', array_fill(0, count($chunk), '?'));

        // 1. Active collections
        $stmt = $pdo->prepare("
            SELECT c.*, u.name as collector_name, es.installment_number
            FROM collections c
            LEFT JOIN users u ON c.created_by = u.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            WHERE c.loan_id IN ($inClause) AND c.is_deleted = 0
            ORDER BY c.loan_id ASC, c.created_at ASC, c.id ASC
        ");
        $stmt->execute($chunk);
        foreach ($stmt->fetchAll() as $c) {
            $c['amount_received'] = (float)$c['amount_received'];
            $c['amount_cash'] = (float)$c['amount_cash'];
            $c['amount_upi'] = (float)$c['amount_upi'];
            $c['amount_excess'] = (float)($c['amount_excess'] ?? 0.00);
            $c['document_charges'] = (float)($c['document_charges'] ?? 0.00);
            $collectionsByLoan[(int)$c['loan_id']][] = $c;
        }

        // 2. Cancelled collections
        if ($hasCancelTracking) {
            $stmt = $pdo->prepare("
                SELECT c.*, u.name as collector_name, uc.name as cancelled_by_name, es.installment_number
                FROM collections c
                LEFT JOIN users u ON c.created_by = u.id
                LEFT JOIN users uc ON c.cancelled_by = uc.id
                LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
                WHERE c.loan_id IN ($inClause) AND c.is_deleted = 1 AND c.cancelled_at IS NOT NULL
                ORDER BY c.loan_id ASC, c.created_at ASC, c.id ASC
            ");
            $stmt->execute($chunk);
            foreach ($stmt->fetchAll() as $cc) {
                $cc['amount_received'] = (float)$cc['amount_received'];
                $cc['amount_cash'] = (float)$cc['amount_cash'];
                $cc['amount_upi'] = (float)$cc['amount_upi'];
                $cc['amount_excess'] = (float)($cc['amount_excess'] ?? 0.00);
                $cc['document_charges'] = (float)($cc['document_charges'] ?? 0.00);
                $cancelledByLoan[(int)$cc['loan_id']][] = $cc;
            }
        }

        // 3. Disbursements
        $stmt = $pdo->prepare("
            SELECT ld.*, u.name as created_by_name
            FROM loan_disbursements ld
            LEFT JOIN users u ON ld.created_by = u.id
            WHERE ld.loan_id IN ($inClause) AND ld.is_deleted = 0
            ORDER BY ld.loan_id ASC, ld.disbursed_date ASC, ld.id ASC
        ");
        $stmt->execute($chunk);
        foreach ($stmt->fetchAll() as $d) {
            $d['disbursed_amount'] = (float)$d['disbursed_amount'];
            $d['document_charges'] = (float)$d['document_charges'];
            $d['new_emi_amount'] = $d['new_emi_amount'] !== null ? (float)$d['new_emi_amount'] : null;
            $d['remaining_balance'] = (float)$d['remaining_balance'];
            $disbursementsByLoan[(int)$d['loan_id']][] = $d;
        }
    }

    foreach ($loans as $idx => $loan) {
        $lid = (int)$loan['id'];
        $loan['collections'] = isset($collectionsByLoan[$lid]) ? $collectionsByLoan[$lid] : [];
        $loan['cancelled_collections'] = isset($cancelledByLoan[$lid]) ? $cancelledByLoan[$lid] : [];
        $loan['disbursements'] = isset($disbursementsByLoan[$lid]) ? $disbursementsByLoan[$lid] : [];
        $loans[$idx] = $loan;
    }
    return $loans;
}

function handleGetLoans() {
    getAuthPayload();
    $pdo = getDbConnection();
    
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $customer_type = isset($_GET['customer_type']) ? trim($_GET['customer_type']) : null;
    $status = isset($_GET['status']) ? trim($_GET['status']) : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $loan_type = isset($_GET['loan_type']) ? trim($_GET['loan_type']) : null;
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : null;
    $sortBy = isset($_GET['sortBy']) ? trim($_GET['sortBy']) : 'id';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'asc' ? 'ASC' : 'DESC';
    $includeSchedules = isset($_GET['include_schedules']) && $_GET['include_schedules'] === '1';
    $includeDetails = isset($_GET['include_details']) && $_GET['include_details'] === '1';

    try {
        $statsQuery = "
            SELECT
                COUNT(*) AS totalCount,
                SUM(CASE WHEN l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 THEN 1 ELSE 0 END) AS disbursedCount,
                IFNULL(SUM(CASE WHEN l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 THEN l.disbursed_amount ELSE 0 END), 0) AS disbursedAmount,
                SUM(CASE WHEN l.disbursed_amount IS NULL OR l.disbursed_amount = 0 THEN 1 ELSE 0 END) AS pendingCount,
                SUM(CASE WHEN l.status = 'completed' THEN 1 ELSE 0 END) AS completedCount
            FROM loans l
            JOIN customers c ON l.customer_id = c.id
            WHERE l.is_deleted = 0
        ";
        $countQuery = 'SELECT COUNT(*) as total FROM loans l JOIN customers c ON l.customer_id = c.id WHERE l.is_deleted = 0 AND l.is_recycled = 0';
        $listQuery = 'SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number, COALESCE(c.nominee_name, nom.name) as nominee_name FROM loans l JOIN customers c ON l.customer_id = c.id LEFT JOIN customers nom ON c.nominee_id = nom.id WHERE l.is_deleted = 0 AND l.is_recycled = 0';
        
        $params = [];
        if ($customer_type && $customer_type !== 'all') {
            if ($customer_type === 'default' || $customer_type === 'normal') {
                $statsQuery .= " AND c.customer_type IN ('normal', 'default')";
            } else {
                $statsQuery .= " AND c.customer_type = ?";
                $params[] = $customer_type;
            }
        }

        $listParams = [];
        if ($customer_type && $customer_type !== 'all') {
            if ($customer_type === 'default' || $customer_type === 'normal') {
                $countQuery .= " AND c.customer_type IN ('normal', 'default')";
                $listQuery .= " AND c.customer_type IN ('normal', 'default')";
            } else {
                $countQuery .= " AND c.customer_type = ?";
                $listQuery .= " AND c.customer_type = ?";
                $listParams[] = $customer_type;
            }
        }

        if ($status === 'disbursed' || $status === 'active') {
            $countQuery .= " AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 AND l.status != 'completed'";
            $listQuery .= " AND l.disbursed_amount IS NOT NULL AND l.disbursed_amount > 0 AND l.status != 'completed'";
        } else if ($status === 'pending' || $status === 'outstanding') {
            $countQuery .= " AND (l.disbursed_amount IS NULL OR l.disbursed_amount = 0)";
            $listQuery .= " AND (l.disbursed_amount IS NULL OR l.disbursed_amount = 0)";
        } else if ($status === 'completed') {
            $countQuery .= " AND l.status = 'completed'";
            $listQuery .= " AND l.status = 'completed'";
        }

        if ($search !== '') {
            $countQuery .= ' AND (c.name LIKE ? OR c.customer_code LIKE ? OR c.mobile LIKE ? OR l.loan_code LIKE ? OR c.aadhaar_number LIKE ?)';
            $listQuery .= ' AND (c.name LIKE ? OR c.customer_code LIKE ? OR c.mobile LIKE ? OR l.loan_code LIKE ? OR c.aadhaar_number LIKE ?)';
            $searchLike = "%{$search}%";
            $listParams[] = $searchLike;
            $listParams[] = $searchLike;
            $listParams[] = $searchLike;
            $listParams[] = $searchLike;
            $listParams[] = $searchLike;
        }

        if ($loan_type && $loan_type !== 'all') {
            $countQuery .= ' AND l.loan_type = ?';
            $listQuery .= ' AND l.loan_type = ?';
            $listParams[] = $loan_type;
        }

        if ($nomineeFilter === 'with') {
            $countQuery .= " AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != ''))";
            $listQuery .= " AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $countQuery .= " AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = ''))";
            $listQuery .= " AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = ''))";
        }

        $sortMap = [
            'loan_code' => 'l.loan_code',
            'customer_name' => 'c.name',
            'loan_amount' => 'l.loan_amount',
            'disbursed_amount' => 'l.disbursed_amount',
            'loan_type' => 'l.loan_type',
            'status' => 'l.status',
            'start_date' => 'l.start_date',
            'created_at' => 'l.created_at',
            'id' => 'l.id'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'l.id';
        $orderClause = "ORDER BY {$orderCol} {$sortOrder}";

        // Stats calculation (single query instead of 5 separate scans)
        $stmt = $pdo->prepare($statsQuery);
        $stmt->execute($params);
        $statsRow = $stmt->fetch();
        $totalCount = (int)($statsRow['totalCount'] ?? 0);
        $disbursedCount = (int)($statsRow['disbursedCount'] ?? 0);
        $disbursedAmount = (float)($statsRow['disbursedAmount'] ?? 0);
        $pendingCount = (int)($statsRow['pendingCount'] ?? 0);
        $completedCount = (int)($statsRow['completedCount'] ?? 0);

        $loans = [];
        $stmt = $pdo->prepare($countQuery);
        $stmt->execute($listParams);
        $total = (int)$stmt->fetchColumn();

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            
            $paginatedQuery = "{$listQuery} {$orderClause} LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->prepare($paginatedQuery);
            $stmt->execute($listParams);
            $loans = $stmt->fetchAll();
        } else {
            $fullQuery = "{$listQuery} {$orderClause}";
            $stmt = $pdo->prepare($fullQuery);
            $stmt->execute($listParams);
            $loans = $stmt->fetchAll();
        }

        foreach ($loans as &$loan) {
            $loan['loan_amount'] = (float)$loan['loan_amount'];
            $loan['emi_amount'] = (float)$loan['emi_amount'];
            $loan['excess_balance'] = (float)($loan['excess_balance'] ?? 0.00);
            $loan['document_charges'] = (float)($loan['document_charges'] ?? 0.00);
            if ($loan['disbursed_amount'] !== null) {
                $loan['disbursed_amount'] = (float)$loan['disbursed_amount'];
            }
        }
        unset($loan);

        if ($includeSchedules) {
            $loans = attachSchedulesToLoans($pdo, $loans);
        }
        if ($includeDetails) {
            $loans = attachDetailsToLoans($pdo, $loans);
        }

        $jsonOutput = json_encode([
            "loans" => $loans,
            "total" => $total,
            "stats" => [
                "totalCount" => $totalCount,
                "disbursedCount" => $disbursedCount,
                "disbursedAmount" => $disbursedAmount,
                "pendingCount" => $pendingCount,
                "completedCount" => $completedCount
            ]
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

        if ($jsonOutput === false) {
            http_response_code(500);
            echo json_encode(["error" => "JSON Encoding Error: " . json_last_error_msg()]);
        } else {
            echo $jsonOutput;
        }
    } catch (Throwable $e) {
        sendDbError($e);
    }
}

function handleSearchLoans() {
    getAuthPayload();
    $pdo = getDbConnection();
    $q = isset($_GET['q']) ? trim($_GET['q']) : '';
    $customer_type = isset($_GET['customer_type']) ? trim($_GET['customer_type']) : null;

    if (empty($q)) {
        echo json_encode([]);
        return;
    }

    try {
        $queryStr = "%$q%";
        $query = "
            SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type,
                   u.name as disbursed_by_name, u2.name as disburser_name
            FROM loans l 
            JOIN customers c ON l.customer_id = c.id
            LEFT JOIN users u ON l.created_by = u.id
            LEFT JOIN users u2 ON l.updated_by = u2.id
            WHERE l.is_deleted = 0 AND l.is_recycled = 0 AND (l.loan_code LIKE ? OR c.customer_code LIKE ? OR c.name LIKE ? OR c.mobile LIKE ?)
        ";
        $params = [$queryStr, $queryStr, $queryStr, $queryStr];
        
        if ($customer_type && $customer_type !== 'all') {
            if ($customer_type === 'default' || $customer_type === 'normal') {
                $query .= " AND c.customer_type IN ('normal', 'default')";
            } else {
                $query .= " AND c.customer_type = ?";
                $params[] = $customer_type;
            }
        }

        $query .= " ORDER BY l.id DESC LIMIT 50";
        
        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $loans = $stmt->fetchAll();

        // Fetch schedules for all loans in one query (instead of one query per loan)
        $loans = attachSchedulesToLoans($pdo, $loans);

        echo json_encode($loans);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleGetLoanById($id) {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("
            SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type,
                   u.name as disbursed_by_name, u2.name as disburser_name
            FROM loans l 
            JOIN customers c ON l.customer_id = c.id
            LEFT JOIN users u ON l.created_by = u.id
            LEFT JOIN users u2 ON l.updated_by = u2.id
            WHERE l.id = ? AND l.is_deleted = 0
            LIMIT 1
        ");
        $stmt->execute([$id]);
        $loan = $stmt->fetch();

        if (!$loan) {
            http_response_code(404);
            echo json_encode(["error" => "Loan agreement not found"]);
            return;
        }

        $loan['loan_amount'] = (float)$loan['loan_amount'];
        $loan['emi_amount'] = (float)$loan['emi_amount'];
        $loan['excess_balance'] = (float)($loan['excess_balance'] ?? 0.00);
        $loan['document_charges'] = (float)($loan['document_charges'] ?? 0.00);
        if ($loan['disbursed_amount'] !== null) {
            $loan['disbursed_amount'] = (float)$loan['disbursed_amount'];
        }

        // Fetch schedules
        $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 ORDER BY installment_number ASC");
        $stmt->execute([$id]);
        $schedules = $stmt->fetchAll();
        foreach ($schedules as &$s) {
            $s['amount_due'] = (float)$s['amount_due'];
            $s['amount_paid'] = (float)$s['amount_paid'];
        }
        $loan['schedules'] = $schedules;

        // Fetch collections history
        $stmt = $pdo->prepare("
            SELECT c.*, u.name as collector_name, es.installment_number
            FROM collections c
            LEFT JOIN users u ON c.created_by = u.id
            LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
            WHERE c.loan_id = ? AND c.is_deleted = 0
            ORDER BY c.created_at ASC, c.id ASC
        ");
        $stmt->execute([$id]);
        $collections = $stmt->fetchAll();
        foreach ($collections as &$c) {
            $c['amount_received'] = (float)$c['amount_received'];
            $c['amount_cash'] = (float)$c['amount_cash'];
            $c['amount_upi'] = (float)$c['amount_upi'];
            $c['amount_excess'] = (float)($c['amount_excess'] ?? 0.00);
        }
        $loan['collections'] = $collections;

        // Cancelled payments (can be restored from the collection page)
        $loan['cancelled_collections'] = [];
        if (collectionsHasCancelTracking()) {
            $stmt = $pdo->prepare("
                SELECT c.*, u.name as collector_name, uc.name as cancelled_by_name, es.installment_number
                FROM collections c
                LEFT JOIN users u ON c.created_by = u.id
                LEFT JOIN users uc ON c.cancelled_by = uc.id
                LEFT JOIN emi_schedules es ON c.emi_schedule_id = es.id
                WHERE c.loan_id = ? AND c.is_deleted = 1 AND c.cancelled_at IS NOT NULL
                ORDER BY c.created_at ASC, c.id ASC
            ");
            $stmt->execute([$id]);
            $cancelled = $stmt->fetchAll();
            foreach ($cancelled as $ci => $cc) {
                $cancelled[$ci]['amount_received'] = (float)$cc['amount_received'];
                $cancelled[$ci]['amount_cash'] = (float)$cc['amount_cash'];
                $cancelled[$ci]['amount_upi'] = (float)$cc['amount_upi'];
                $cancelled[$ci]['amount_excess'] = (float)($cc['amount_excess'] ?? 0.00);
                $cancelled[$ci]['document_charges'] = (float)($cc['document_charges'] ?? 0.00);
            }
            $loan['cancelled_collections'] = $cancelled;
        }

        // Fetch disbursements history
        $stmt = $pdo->prepare("
            SELECT ld.*, u.name as created_by_name 
            FROM loan_disbursements ld
            LEFT JOIN users u ON ld.created_by = u.id
            WHERE ld.loan_id = ? AND ld.is_deleted = 0
            ORDER BY ld.disbursed_date ASC, ld.id ASC
        ");
        $stmt->execute([$id]);
        $disbursements = $stmt->fetchAll();
        foreach ($disbursements as &$d) {
            $d['disbursed_amount'] = (float)$d['disbursed_amount'];
            $d['document_charges'] = (float)$d['document_charges'];
            $d['new_emi_amount'] = $d['new_emi_amount'] !== null ? (float)$d['new_emi_amount'] : null;
            $d['remaining_balance'] = (float)$d['remaining_balance'];
        }
        $loan['disbursements'] = $disbursements;

        echo json_encode($loan);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleCreateLoan() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $customer_id = isset($body['customer_id']) ? (int)$body['customer_id'] : null;
    $loan_code = isset($body['loan_code']) ? trim($body['loan_code']) : '';
    $loan_amount = isset($body['loan_amount']) ? (float)$body['loan_amount'] : null;
    $emi_amount = isset($body['emi_amount']) ? (float)$body['emi_amount'] : null;
    $loan_type = isset($body['loan_type']) ? trim($body['loan_type']) : '';
    $no_of_count = isset($body['no_of_count']) ? (int)$body['no_of_count'] : null;
    $start_date = isset($body['start_date']) ? trim($body['start_date']) : '';

    if (!$customer_id || !$loan_amount || !$emi_amount || empty($loan_type) || !$no_of_count || empty($start_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (customer_id, loan_amount, emi_amount, loan_type, no_of_count, start_date) are required"]);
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

        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', '/api/loans', computeIdempotencyHash('POST', '/api/loans', $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $finalLoanCode = $loan_code;
        if (empty($finalLoanCode)) {
            $prefix = ($loan_type === 'weekly') ? 'W' : 'M';
            $nextId = 1;

            // Find last sequential code
            // Lock the newest loan row so two users creating loans at the same time do not get the same code
            $pdo->query("SELECT id FROM loans ORDER BY id DESC LIMIT 1 FOR UPDATE");
            $stmt = $pdo->prepare("SELECT loan_code FROM loans WHERE loan_type = ? AND loan_code LIKE ? AND is_deleted = 0 ORDER BY id DESC LIMIT 1");
            $stmt->execute([$loan_type, "$prefix%"]);
            $lastCode = $stmt->fetchColumn();

            if ($lastCode) {
                $numericPart = (int)str_replace($prefix, '', $lastCode);
                $nextId = $numericPart + 1;
            } else {
                $stmt = $pdo->query("SELECT id FROM loans ORDER BY id DESC LIMIT 1");
                $lastId = $stmt->fetchColumn() ?: 0;
                $nextId = $lastId + 1;
            }

            // Ensure uniqueness
            $attempts = 0;
            $dupStmt = $pdo->prepare("SELECT id FROM loans WHERE loan_code = ?");
            do {
                $finalLoanCode = $prefix . str_pad($nextId, 4, '0', STR_PAD_LEFT);
                $dupStmt->execute([$finalLoanCode]);
                if (!$dupStmt->fetch()) {
                    break;
                }
                $nextId++;
                $attempts++;
            } while ($attempts < 100);
        } else {
            // Verify custom code
            $stmt = $pdo->prepare("SELECT id FROM loans WHERE loan_code = ?");
            $stmt->execute([$finalLoanCode]);
            if ($stmt->fetch()) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode(["error" => "Loan code \"{$finalLoanCode}\" is already in use. Please enter a unique code."]);
                return;
            }
        }

        // Insert Loan
        $stmt = $pdo->prepare("
            INSERT INTO loans 
            (customer_id, loan_code, loan_amount, emi_amount, agreement_emi, loan_type, no_of_count, start_date, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$customer_id, $finalLoanCode, $loan_amount, $emi_amount, $emi_amount, $loan_type, $no_of_count, $start_date, $payload['userId']]);
        $loanId = $pdo->lastInsertId();

        // Get settings
        $stmt = $pdo->query("SELECT * FROM loan_settings ORDER BY id DESC LIMIT 1");
        $settings = $stmt->fetch() ?: [
            "weekly_collection_day" => 1,
            "monthly_collection_type" => "day_of_week",
            "monthly_collection_day_week_number" => 4,
            "monthly_collection_day_of_week" => 1,
            "monthly_collection_date_number" => 4
        ];

        // Generate schedule
        $dueDates = generateScheduleDates($loan_type, $start_date, $no_of_count, $settings);
        $schedStmt = $pdo->prepare("
            INSERT INTO emi_schedules (loan_id, installment_number, due_date, amount_due, created_by) 
            VALUES (?, ?, ?, ?, ?)
        ");
        $createdSchedules = [];
        for ($i = 0; $i < count($dueDates); $i++) {
            $schedStmt->execute([$loanId, $i + 1, $dueDates[$i], $emi_amount, $payload['userId']]);
            $createdSchedules[] = [
                "id" => (int)$pdo->lastInsertId(),
                "installment_number" => $i + 1,
                "due_date" => $dueDates[$i],
                "amount_due" => (float)$emi_amount,
            ];
        }

        // Audit Log
        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$customer_id]);
        $customerName = $stmt->fetchColumn() ?: 'Unknown';
        
        logActivity($pdo, $payload['userId'], 'Loan Agreement Created', "Created loan agreement {$finalLoanCode} of ₹{$loan_amount} for {$customerName}");

        $responseData = [
            "message" => "Loan and schedules created successfully",
            "loan_id" => $loanId,
            "loan_code" => $finalLoanCode,
            "schedules" => $createdSchedules,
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

function handleUpdateLoan($id) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $customer_id = isset($body['customer_id']) ? (int)$body['customer_id'] : null;
    $loan_code = isset($body['loan_code']) ? trim($body['loan_code']) : '';
    $loan_amount = isset($body['loan_amount']) ? (float)$body['loan_amount'] : null;
    $emi_amount = isset($body['emi_amount']) ? (float)$body['emi_amount'] : null;
    $loan_type = isset($body['loan_type']) ? trim($body['loan_type']) : '';
    $no_of_count = isset($body['no_of_count']) ? (int)$body['no_of_count'] : null;
    $start_date = isset($body['start_date']) ? trim($body['start_date']) : '';

    if (!$customer_id || !$loan_amount || !$emi_amount || empty($loan_type) || !$no_of_count || empty($start_date)) {
        http_response_code(400);
        echo json_encode(["error" => "All required fields (customer_id, loan_amount, emi_amount, loan_type, no_of_count, start_date) must be provided"]);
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

        $idemEndpoint = "/api/loans/{$id}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'PUT', $idemEndpoint, computeIdempotencyHash('PUT', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan agreement not found"]);
            return;
        }

        $isDisbursed = ($existing['disbursed_amount'] !== null && (float)$existing['disbursed_amount'] > 0);

        // Clear disbursement if the disbursement date is before the new start date
        if ($isDisbursed && $existing['disbursed_date'] && substr($existing['disbursed_date'], 0, 10) < substr($start_date, 0, 10)) {
            $stmt = $pdo->prepare("
                UPDATE loans 
                SET disbursed_amount = NULL, disbursed_date = NULL, disbursement_status = 'pending', status = 'active', updated_by = ?
                WHERE id = ?
            ");
            $stmt->execute([$payload['userId'], $id]);
            
            $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1 WHERE loan_id = ?");
            $stmt->execute([$id]);
            
            $stmt = $pdo->prepare("UPDATE emi_schedules SET is_deleted = 1 WHERE loan_id = ?");
            $stmt->execute([$id]);
            
            $isDisbursed = false;
            $existing['disbursed_amount'] = null;
            $existing['disbursed_date'] = null;
            $existing['disbursement_status'] = 'pending';
            $existing['status'] = 'active';
        }

        // Check if any EMI payment has already been collected
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM emi_schedules WHERE loan_id = ? AND (status = 'paid' OR amount_paid > 0) AND is_deleted = 0");
        $stmt->execute([$id]);
        $k = (int)$stmt->fetchColumn();

        if ($no_of_count < $k) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => "Tenure count cannot be less than the number of already paid installments ({$k})"]);
            return;
        }

        $finalLoanCode = !empty($loan_code) ? $loan_code : $existing['loan_code'];

        $db_emi_amount = $emi_amount;
        if ($isDisbursed) {
            $db_emi_amount = (float)$existing['emi_amount'];
        }

        // Update Loan Record
        $stmt = $pdo->prepare("
            UPDATE loans 
            SET customer_id = ?, loan_code = ?, loan_amount = ?, emi_amount = ?, agreement_emi = ?, loan_type = ?, no_of_count = ?, start_date = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$customer_id, $finalLoanCode, $loan_amount, $db_emi_amount, $emi_amount, $loan_type, $no_of_count, $start_date, $payload['userId'], $id]);

        // Get settings
        $stmt = $pdo->query("SELECT * FROM loan_settings ORDER BY id DESC LIMIT 1");
        $settings = $stmt->fetch() ?: [
            "weekly_collection_day" => 1,
            "monthly_collection_type" => "day_of_week",
            "monthly_collection_day_week_number" => 4,
            "monthly_collection_day_of_week" => 1,
            "monthly_collection_date_number" => 4
        ];

        // Generate new schedules
        $dueDates = generateScheduleDates($loan_type, $start_date, $no_of_count, $settings);

        // Fetch existing active schedules
        $stmt = $pdo->prepare("SELECT * FROM emi_schedules WHERE loan_id = ? AND is_deleted = 0 ORDER BY installment_number ASC, id ASC");
        $stmt->execute([$id]);
        $activeSchedules = $stmt->fetchAll();
        $activeCount = count($activeSchedules);

        // Update existing active schedules or insert new ones
        for ($i = 0; $i < $no_of_count; $i++) {
            $due_date = $dueDates[$i];
            $sched_emi = $emi_amount;
            if ($isDisbursed && $existing['disbursed_date'] && substr($due_date, 0, 10) >= substr($existing['disbursed_date'], 0, 10)) {
                $sched_emi = $db_emi_amount;
            }

            if ($i < $activeCount) {
                $schedId = $activeSchedules[$i]['id'];
                $updStmt = $pdo->prepare("
                    UPDATE emi_schedules 
                    SET installment_number = ?, due_date = ?, amount_due = ? 
                    WHERE id = ?
                ");
                $updStmt->execute([$i + 1, $due_date, $sched_emi, $schedId]);
            } else {
                $insStmt = $pdo->prepare("
                    INSERT INTO emi_schedules (loan_id, installment_number, due_date, amount_due, created_by) 
                    VALUES (?, ?, ?, ?, ?)
                ");
                $insStmt->execute([$id, $i + 1, $due_date, $sched_emi, $payload['userId']]);
            }
        }

        // Soft delete any excess active schedules
        if ($activeCount > $no_of_count) {
            for ($i = $no_of_count; $i < $activeCount; $i++) {
                $schedId = $activeSchedules[$i]['id'];
                
                $delCollStmt = $pdo->prepare("UPDATE collections SET is_deleted = 1 WHERE emi_schedule_id = ?");
                $delCollStmt->execute([$schedId]);
                
                $delSchedStmt = $pdo->prepare("UPDATE emi_schedules SET is_deleted = 1 WHERE id = ?");
                $delSchedStmt->execute([$schedId]);
            }
        }

        // Audit log
        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$customer_id]);
        $customerName = $stmt->fetchColumn() ?: 'Unknown';

        logActivity($pdo, $payload['userId'], 'Loan Agreement Updated', "Updated loan agreement {$finalLoanCode} (₹{$loan_amount}) for customer {$customerName}");

        $responseData = ["message" => "Loan agreement updated successfully", "loan_id" => $id, "loan_code" => $finalLoanCode];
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

function handleGetLoanDisbursements($id) {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("
            SELECT ld.*, u.name as created_by_name 
            FROM loan_disbursements ld
            LEFT JOIN users u ON ld.created_by = u.id
            WHERE ld.loan_id = ? AND ld.is_deleted = 0
            ORDER BY ld.disbursed_date ASC, ld.id ASC
        ");
        $stmt->execute([$id]);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['disbursed_amount'] = (float)$r['disbursed_amount'];
            $r['document_charges'] = (float)$r['document_charges'];
            $r['new_emi_amount'] = $r['new_emi_amount'] !== null ? (float)$r['new_emi_amount'] : null;
            $r['remaining_balance'] = (float)$r['remaining_balance'];
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleDisburseLoan($id) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $disbursed_amount = isset($body['disbursed_amount']) ? (float)$body['disbursed_amount'] : null;
    $disbursed_date = isset($body['disbursed_date']) ? trim($body['disbursed_date']) : '';
    $new_emi_amount = isset($body['new_emi_amount']) ? (float)$body['new_emi_amount'] : null;
    $document_charges = isset($body['document_charges']) ? (float)$body['document_charges'] : 0.00;
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;
    $custom_remaining = isset($body['remaining_balance']) && $body['remaining_balance'] !== '' ? (float)$body['remaining_balance'] : null;

    if ($disbursed_amount === null || $disbursed_amount <= 0 || empty($disbursed_date) || $new_emi_amount === null) {
        http_response_code(400);
        echo json_encode(["error" => "Disbursed amount, disbursed date, and new EMI amount are required"]);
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

        $idemEndpoint = "/api/loans/{$id}/disburse";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', $idemEndpoint, computeIdempotencyHash('POST', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $loan = $stmt->fetch();

        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan not found"]);
            return;
        }

        // Validate disburse date is not prior to start date
        if (substr($disbursed_date, 0, 10) < substr($loan['start_date'], 0, 10)) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["error" => "Disbursement date cannot be before the loan start date (" . substr($loan['start_date'], 0, 10) . ")"]);
            return;
        }

        // Sum existing disbursements
        $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(disbursed_amount), 0) FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0");
        $sumStmt->execute([$id]);
        $previousDisbursed = (float)$sumStmt->fetchColumn();

        $eligibleAmount = (float)$loan['loan_amount'];
        $newTotalDisbursed = $previousDisbursed + $disbursed_amount;
        $calculatedRemaining = max(0.00, $eligibleAmount - $newTotalDisbursed);
        $remainingBalance = ($custom_remaining !== null) ? max(0.00, $custom_remaining) : $calculatedRemaining;
        $totalDocCharges = (float)($loan['document_charges'] ?? 0.00) + $document_charges;
        $disbursementStatus = ($remainingBalance <= 0) ? 'fully_disbursed' : 'partially_disbursed';

        // Insert into loan_disbursements
        $insStmt = $pdo->prepare("
            INSERT INTO loan_disbursements (loan_id, disbursed_date, disbursed_amount, document_charges, new_emi_amount, remaining_balance, remarks, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $insStmt->execute([$id, $disbursed_date, $disbursed_amount, $document_charges, $new_emi_amount, $remainingBalance, $remarks, $payload['userId']]);
        $disbursementId = (int)$pdo->lastInsertId();

        // Update Loan
        $updLoanStmt = $pdo->prepare("
            UPDATE loans 
            SET disbursed_amount = ?, disbursed_date = ?, emi_amount = ?, document_charges = ?, status = 'active', disbursement_status = ?, updated_by = ? 
            WHERE id = ?
        ");
        $updLoanStmt->execute([$newTotalDisbursed, $disbursed_date, $new_emi_amount, $totalDocCharges, $disbursementStatus, $payload['userId'], $id]);

        // Update remaining unpaid schedules starting from disburse date
        $stmt = $pdo->prepare("
            UPDATE emi_schedules 
            SET amount_due = ? 
            WHERE loan_id = ? AND due_date >= ? AND status != 'paid' AND is_deleted = 0
        ");
        $stmt->execute([$new_emi_amount, $id, $disbursed_date]);

        // Reset schedules before the new disbursement date to the original agreement EMI
        $stmt = $pdo->prepare("
            UPDATE emi_schedules es
            JOIN loans l ON es.loan_id = l.id
            SET es.amount_due = l.agreement_emi
            WHERE es.loan_id = ? AND es.due_date < ? AND es.is_deleted = 0
        ");
        $stmt->execute([$id, $disbursed_date]);

        // Audit Log
        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$loan['customer_id']]);
        $custName = $stmt->fetchColumn() ?: 'Unknown';

        logActivity($pdo, $payload['userId'], 'Loan Disbursed', "Disbursed ₹{$disbursed_amount} (Total: ₹{$newTotalDisbursed}, Remaining: ₹{$remainingBalance}) for loan {$loan['loan_code']} ({$custName})");

        $responseData = [
            "message" => "Loan disbursed successfully",
            "disbursement_id" => $disbursementId,
            "total_disbursed" => $newTotalDisbursed,
            "remaining_balance" => $remainingBalance,
            "disbursement_status" => $disbursementStatus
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

function handleUpdateLoanDisbursement($disbursementId) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $disbursed_amount = isset($body['disbursed_amount']) ? (float)$body['disbursed_amount'] : null;
    $disbursed_date = isset($body['disbursed_date']) ? trim($body['disbursed_date']) : '';
    $remarks = isset($body['remarks']) ? trim($body['remarks']) : null;
    $custom_remaining = isset($body['remaining_balance']) && $body['remaining_balance'] !== '' ? (float)$body['remaining_balance'] : null;
    $new_emi_amount = isset($body['new_emi_amount']) ? (float)$body['new_emi_amount'] : null;

    if ($disbursed_amount === null || $disbursed_amount <= 0 || empty($disbursed_date)) {
        http_response_code(400);
        echo json_encode(["error" => "Disbursed amount and disbursed date are required"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("SELECT * FROM loan_disbursements WHERE id = ? LIMIT 1");
        $stmt->execute([$disbursementId]);
        $existingLog = $stmt->fetch();

        if (!$existingLog) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Disbursement record not found"]);
            return;
        }

        $loanId = $existingLog['loan_id'];
        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$loanId]);
        $loan = $stmt->fetch();

        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan not found"]);
            return;
        }

        // Update the specific disbursement record
        $updStmt = $pdo->prepare("
            UPDATE loan_disbursements 
            SET disbursed_date = ?, disbursed_amount = ?, remaining_balance = ?, remarks = ?
            WHERE id = ?
        ");
        $updStmt->execute([$disbursed_date, $disbursed_amount, $custom_remaining !== null ? $custom_remaining : 0.00, $remarks, $disbursementId]);

        // Recalculate total disbursed for this loan
        $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(disbursed_amount), 0) FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0");
        $sumStmt->execute([$loanId]);
        $newTotalDisbursed = (float)$sumStmt->fetchColumn();

        $eligibleAmount = (float)$loan['loan_amount'];
        $calculatedRemaining = max(0.00, $eligibleAmount - $newTotalDisbursed);
        $remainingBalance = ($custom_remaining !== null) ? max(0.00, $custom_remaining) : $calculatedRemaining;
        $disbursementStatus = ($newTotalDisbursed <= 0) ? 'pending' : (($remainingBalance <= 0) ? 'fully_disbursed' : 'partially_disbursed');

        $updLoanStmt = $pdo->prepare("
            UPDATE loans 
            SET disbursed_amount = ?, disbursed_date = ?, disbursement_status = ?, updated_by = ? 
            WHERE id = ?
        ");
        $updLoanStmt->execute([$newTotalDisbursed, $disbursed_date, $disbursementStatus, $payload['userId'], $loanId]);

        if ($new_emi_amount !== null && $new_emi_amount > 0) {
            $stmt = $pdo->prepare("
                UPDATE loans SET emi_amount = ? WHERE id = ?
            ");
            $stmt->execute([$new_emi_amount, $loanId]);

            $stmt = $pdo->prepare("
                UPDATE emi_schedules 
                SET amount_due = ? 
                WHERE loan_id = ? AND due_date >= ? AND status != 'paid' AND is_deleted = 0
            ");
            $stmt->execute([$new_emi_amount, $loanId, $disbursed_date]);
        }

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Disbursement Record Updated', "Updated disbursement log entry #{$disbursementId} for loan {$loan['loan_code']} (Amount: ₹{$disbursed_amount})");

        $pdo->commit();
        echo json_encode(["message" => "Disbursement record updated successfully"]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleDeleteLoanDisbursement($disbursementId) {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("SELECT * FROM loan_disbursements WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$disbursementId]);
        $existingLog = $stmt->fetch();

        if (!$existingLog) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Disbursement record not found"]);
            return;
        }

        $loanId = $existingLog['loan_id'];

        // Soft delete record
        $delStmt = $pdo->prepare("UPDATE loan_disbursements SET is_deleted = 1 WHERE id = ?");
        $delStmt->execute([$disbursementId]);

        // Recalculate loan total disbursed
        $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(disbursed_amount), 0) FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0");
        $sumStmt->execute([$loanId]);
        $newTotalDisbursed = (float)$sumStmt->fetchColumn();

        $stmt = $pdo->prepare("SELECT loan_amount, agreement_emi, emi_amount, loan_code FROM loans WHERE id = ? LIMIT 1");
        $stmt->execute([$loanId]);
        $loan = $stmt->fetch();

        $eligibleAmount = (float)($loan['loan_amount'] ?? 0);
        $remainingBalance = max(0.00, $eligibleAmount - $newTotalDisbursed);
        $disbursementStatus = ($newTotalDisbursed <= 0) ? 'pending' : (($remainingBalance <= 0) ? 'fully_disbursed' : 'partially_disbursed');

        $latestStmt = $pdo->prepare("SELECT disbursed_date, new_emi_amount FROM loan_disbursements WHERE loan_id = ? AND is_deleted = 0 ORDER BY disbursed_date DESC, id DESC LIMIT 1");
        $latestStmt->execute([$loanId]);
        $latestDisb = $latestStmt->fetch();
        $latestDate = $latestDisb ? $latestDisb['disbursed_date'] : null;
        $latestEmi = ($latestDisb && $latestDisb['new_emi_amount'] !== null) ? (float)$latestDisb['new_emi_amount'] : null;

        // Reset unpaid schedules EMI amount
        $fallbackEmi = $latestEmi ?: (float)($loan['agreement_emi'] ?: $loan['emi_amount']);
        $updSchedStmt = $pdo->prepare("UPDATE emi_schedules SET amount_due = ? WHERE loan_id = ? AND status != 'paid' AND is_deleted = 0");
        $updSchedStmt->execute([$fallbackEmi, $loanId]);

        $updLoanStmt = $pdo->prepare("
            UPDATE loans 
            SET disbursed_amount = ?, disbursed_date = ?, emi_amount = ?, disbursement_status = ?, updated_by = ? 
            WHERE id = ?
        ");
        $updLoanStmt->execute([$newTotalDisbursed > 0 ? $newTotalDisbursed : null, $latestDate, $fallbackEmi, $disbursementStatus, $payload['userId'], $loanId]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Disbursement Record Deleted', "Deleted disbursement log entry #{$disbursementId} for loan {$loan['loan_code']}");

        $pdo->commit();
        echo json_encode(["message" => "Disbursement record deleted successfully"]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendDbError($e);
    }
}

function handleUpdateExcessBalance($id) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $amount = isset($body['amount']) ? (float)$body['amount'] : null;
    $action = isset($body['action']) ? trim($body['action']) : 'add'; // 'add' or 'set'

    if ($amount === null || $amount < 0) {
        http_response_code(400);
        echo json_encode(["error" => "Valid excess amount is required"]);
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

        $idemEndpoint = "/api/loans/{$id}/excess-balance";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'PUT', $idemEndpoint, computeIdempotencyHash('PUT', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 FOR UPDATE");
        $stmt->execute([$id]);
        $loan = $stmt->fetch();

        if (!$loan) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan not found"]);
            return;
        }

        $currentExcess = (float)($loan['excess_balance'] ?? 0);
        $newExcess = ($action === 'set') ? $amount : ($currentExcess + $amount);

        $stmt = $pdo->prepare("UPDATE loans SET excess_balance = ?, updated_by = ? WHERE id = ?");
        $stmt->execute([$newExcess, $payload['userId'], $id]);

        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$loan['customer_id']]);
        $custName = $stmt->fetchColumn() ?: 'Unknown';

        logActivity($pdo, $payload['userId'], 'Excess Balance Updated', "Updated excess balance for loan {$loan['loan_code']} ({$custName}) to ₹{$newExcess}");

        $responseData = ["message" => "Excess balance updated successfully", "excess_balance" => $newExcess];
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

function handleDeleteLoan($id) {
    $payload = getAuthPayload();
    if (strtolower(trim($payload['role'] ?? '')) !== 'admin') {
        http_response_code(403);
        echo json_encode(["error" => "Admin access required to move a chit to Recycle Bin"]);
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

        $idemEndpoint = "/api/loans/{$id}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'DELETE', $idemEndpoint, computeIdempotencyHash('DELETE', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("SELECT * FROM loans WHERE id = ? AND is_deleted = 0 AND is_recycled = 0 LIMIT 1 FOR UPDATE");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Loan agreement not found"]);
            return;
        }

        // Soft-archive into Recycle Bin without wiping schedules & collections history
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
        $stmt->execute([$payload['userId'], $existing['status'], $payload['userId'], $id]);

        // Audit log details
        $stmt = $pdo->prepare("SELECT name FROM customers WHERE id = ?");
        $stmt->execute([$existing['customer_id']]);
        $customerName = $stmt->fetchColumn() ?: 'Unknown';

        logActivity($pdo, $payload['userId'], 'Chit Moved to Recycle Bin', "Moved loan agreement {$existing['loan_code']} (₹{$existing['loan_amount']}) for customer {$customerName} to Recycle Bin");

        $responseData = ["message" => "Loan agreement and its collections deleted successfully"];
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

function handleGetLoansByNominee() {
    getAuthPayload();
    $pdo = getDbConnection();
    $nominee_id = isset($_GET['nominee_id']) ? (int)$_GET['nominee_id'] : null;

    if (!$nominee_id) {
        http_response_code(400);
        echo json_encode(["error" => "nominee_id is required"]);
        return;
    }

    try {
        $nomStmt = $pdo->prepare("SELECT id, name FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $nomStmt->execute([$nominee_id]);
        $nomineeRow = $nomStmt->fetch();
        $nomineeName = $nomineeRow ? trim((string)$nomineeRow['name']) : '';

        $nomCondition = "(c.nominee_id = ? OR c.id = ?)";
        $params = [$nominee_id, $nominee_id];
        if ($nomineeName !== '') {
            $nomCondition = "(c.nominee_id = ? OR c.id = ? OR (c.nominee_id IS NULL AND c.nominee_name IS NOT NULL AND TRIM(c.nominee_name) != '' AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))";
            $params[] = $nomineeName;
        }

        $query = "
            SELECT l.*, c.name as customer_name, c.customer_code, c.mobile, c.customer_type, c.aadhaar_number,
                   COALESCE(c.nominee_name, nom.name) as nominee_name
            FROM loans l 
            JOIN customers c ON l.customer_id = c.id
            LEFT JOIN customers nom ON c.nominee_id = nom.id
            WHERE l.is_deleted = 0 AND c.is_deleted = 0 AND l.status = 'active' AND {$nomCondition}
            ORDER BY l.id DESC
        ";
        
        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $loans = $stmt->fetchAll();

        // Fetch schedules for all loans in one query (instead of one query per loan)
        $loans = attachSchedulesToLoans($pdo, $loans);

        echo json_encode($loans);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}
