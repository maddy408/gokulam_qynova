<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function normNomineeText($val) {
    return strtolower(trim(preg_replace('/\s+/', ' ', (string)($val ?? ''))));
}

function handleGetNomineesSummary() {
    getAuthPayload();
    $pdo = getDbConnection();
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    
    try {
        // Pre-aggregate linked customer counts in two single-pass GROUP BY queries (avoids O(N^2) correlated subqueries)
        $idCounts = [];
        $stmtId = $pdo->query("
            SELECT nominee_id, COUNT(*) AS cnt
            FROM customers
            WHERE is_deleted = 0 AND nominee_id IS NOT NULL
            GROUP BY nominee_id
        ");
        foreach ($stmtId->fetchAll() as $row) {
            $idCounts[(int)$row['nominee_id']] = (int)$row['cnt'];
        }

        $legacyCounts = [];
        $stmtLeg = $pdo->query("
            SELECT LOWER(TRIM(nominee_name)) AS nkey, COUNT(*) AS cnt
            FROM customers
            WHERE is_deleted = 0 AND nominee_id IS NULL AND nominee_name IS NOT NULL AND TRIM(nominee_name) != ''
            GROUP BY LOWER(TRIM(nominee_name))
        ");
        foreach ($stmtLeg->fetchAll() as $row) {
            $legacyCounts[$row['nkey']] = (int)$row['cnt'];
        }

        $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
        $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;

        $rows = [];
        if (!empty($idCounts) || !empty($legacyCounts)) {
            $stmt = $pdo->query("
                SELECT id AS nominee_id, name AS nominee_name, COALESCE(mobile, '') AS nominee_mobile,
                       COALESCE(address, '') AS nominee_address, COALESCE(customer_code, '') AS nominee_customer_code,
                       customer_type
                FROM customers
                WHERE is_deleted = 0
                ORDER BY id ASC
            ");
            foreach ($stmt->fetchAll() as $s) {
                $sid = (int)$s['nominee_id'];
                $sNameKey = strtolower(trim((string)$s['nominee_name']));
                $idCnt = $idCounts[$sid] ?? 0;
                $legCnt = ($sNameKey !== '' && isset($legacyCounts[$sNameKey])) ? $legacyCounts[$sNameKey] : 0;
                if ($idCnt > 0 || $legCnt > 0) {
                    $s['id_linked_count'] = $idCnt;
                    $s['legacy_linked_count'] = $legCnt;
                    $rows[] = $s;
                }
            }
        }

        $groupedMap = [];
        foreach ($rows as $r) {
            $idCount = (int)($r['id_linked_count'] ?? 0);
            $legacyCount = (int)($r['legacy_linked_count'] ?? 0);
            $identityKey = normNomineeText($r['nominee_name']) . '|' . normNomineeText($r['nominee_mobile']) . '|' . normNomineeText($r['nominee_address']);

            if (!isset($groupedMap[$identityKey])) {
                $groupedMap[$identityKey] = [
                    'nominee_key' => (int)$r['nominee_id'],
                    'nominee_id' => (int)$r['nominee_id'],
                    'nominee_ids' => [(int)$r['nominee_id']],
                    'nominee_name' => $r['nominee_name'],
                    'nominee_mobile' => $r['nominee_mobile'],
                    'nominee_address' => $r['nominee_address'],
                    'nominee_customer_code' => $r['nominee_customer_code'],
                    'nominee_customer_codes' => $r['nominee_customer_code'] !== '' ? [$r['nominee_customer_code']] : [],
                    'customer_type' => $r['customer_type'],
                    'id_linked_count' => $idCount,
                    'legacy_linked_count' => $legacyCount,
                    'linked_customer_count' => $idCount + $legacyCount,
                ];
            } else {
                $groupedMap[$identityKey]['nominee_ids'][] = (int)$r['nominee_id'];
                if ($r['nominee_customer_code'] !== '' && !in_array($r['nominee_customer_code'], $groupedMap[$identityKey]['nominee_customer_codes'], true)) {
                    $groupedMap[$identityKey]['nominee_customer_codes'][] = $r['nominee_customer_code'];
                }
                $groupedMap[$identityKey]['id_linked_count'] += $idCount;
                $groupedMap[$identityKey]['legacy_linked_count'] = max($groupedMap[$identityKey]['legacy_linked_count'], $legacyCount);
                $groupedMap[$identityKey]['linked_customer_count'] = $groupedMap[$identityKey]['id_linked_count'] + $groupedMap[$identityKey]['legacy_linked_count'];
            }
        }

        $consolidated = array_values($groupedMap);

        if ($search !== '') {
            $q = mb_strtolower($search, 'UTF-8');
            $consolidated = array_values(array_filter($consolidated, function ($item) use ($q) {
                if (mb_strpos(mb_strtolower((string)$item['nominee_name'], 'UTF-8'), $q) !== false) return true;
                if (mb_strpos(mb_strtolower((string)$item['nominee_mobile'], 'UTF-8'), $q) !== false) return true;
                foreach ($item['nominee_customer_codes'] as $code) {
                    if (mb_strpos(mb_strtolower((string)$code, 'UTF-8'), $q) !== false) return true;
                }
                return false;
            }));
        }

        usort($consolidated, function ($a, $b) {
            if ($b['linked_customer_count'] !== $a['linked_customer_count']) {
                return $b['linked_customer_count'] <=> $a['linked_customer_count'];
            }
            return strcasecmp((string)$a['nominee_name'], (string)$b['nominee_name']);
        });

        $totalLinkedCustomers = 0;
        foreach ($consolidated as $item) {
            $totalLinkedCustomers += $item['linked_customer_count'];
        }

        $totalCount = count($consolidated);
        $paginatedRows = $consolidated;

        if ($page && $limitParam && strtolower((string)$limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $paginatedRows = array_slice($consolidated, $offsetVal, $limitVal);
        }

        echo json_encode([
            "data" => $paginatedRows,
            "total" => $totalCount,
            "summary" => [
                "totalNominees" => $totalCount,
                "totalLinkedCustomers" => $totalLinkedCustomers
            ]
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    } catch (Throwable $e) {
        sendDbError($e);
    }
}

function handleGetNomineeCustomers() {
    getAuthPayload();
    $pdo = getDbConnection();
    $nomineeId = isset($_GET['nominee_id']) && (int)$_GET['nominee_id'] > 0 ? (int)$_GET['nominee_id'] : null;
    $nomineeIdsParam = isset($_GET['nominee_ids']) ? trim($_GET['nominee_ids']) : '';
    $nomineeName = isset($_GET['nominee_name']) ? trim($_GET['nominee_name']) : null;

    try {
        $params = [];
        $where = "WHERE c.is_deleted = 0";

        $parsedIds = [];
        if ($nomineeIdsParam !== '') {
            foreach (explode(',', $nomineeIdsParam) as $rawId) {
                $id = (int)trim($rawId);
                if ($id > 0) {
                    $parsedIds[] = $id;
                }
            }
        }
        
        if (count($parsedIds) > 0) {
            $placeholders = implode(', ', array_fill(0, count($parsedIds), '?'));
            if ($nomineeName !== null && $nomineeName !== '') {
                $where .= " AND (c.nominee_id IN ({$placeholders}) OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))";
                $params = array_merge($params, $parsedIds, [$nomineeName]);
            } else {
                $where .= " AND c.nominee_id IN ({$placeholders})";
                $params = array_merge($params, $parsedIds);
            }
        } else if ($nomineeId !== null) {
            if ($nomineeName !== null && $nomineeName !== '') {
                $where .= " AND (c.nominee_id = ? OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))";
                $params[] = $nomineeId;
                $params[] = $nomineeName;
            } else {
                $where .= " AND c.nominee_id = ?";
                $params[] = $nomineeId;
            }
        } else if ($nomineeName !== null && $nomineeName !== '') {
            $where .= " AND c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))";
            $params[] = $nomineeName;
        } else {
            echo json_encode(["data" => []]);
            return;
        }

        $query = "
            SELECT 
                c.id,
                c.customer_code,
                c.name as customer_name,
                c.mobile,
                c.aadhaar_number,
                c.address,
                c.customer_type,
                c.nominee_id,
                c.nominee_name,
                (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes,
                (SELECT COALESCE(SUM(l.loan_amount), 0) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS total_loan_amount,
                (SELECT COUNT(l.id) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loans_count
            FROM customers c
            {$where}
            ORDER BY c.name ASC, c.id ASC
        ";

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $customerIds = array_map(function ($r) {
            return (int)$r['id'];
        }, $rows);
        $loansByCustomer = [];

        if (count($customerIds) > 0) {
            $custPlaceholders = implode(', ', array_fill(0, count($customerIds), '?'));
            $loanStmt = $pdo->prepare("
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
                    l.disbursed_amount,
                    l.excess_balance
                FROM loans l
                WHERE l.customer_id IN ({$custPlaceholders}) AND l.is_deleted = 0
                ORDER BY l.start_date DESC, l.id DESC
            ");
            $loanStmt->execute($customerIds);
            $loanRows = $loanStmt->fetchAll();

            $loanIds = array_map(function ($l) {
                return (int)$l['id'];
            }, $loanRows);
            $scheduleStatsMap = [];

            if (count($loanIds) > 0) {
                $loanPlaceholders = implode(', ', array_fill(0, count($loanIds), '?'));
                $schedStmt = $pdo->prepare("
                    SELECT 
                        loan_id,
                        COUNT(*) AS schedule_count,
                        COALESCE(SUM(amount_due), 0) AS total_due,
                        COALESCE(SUM(amount_paid), 0) AS total_paid,
                        COALESCE(SUM(GREATEST(0, amount_due - amount_paid)), 0) AS schedule_outstanding
                    FROM emi_schedules
                    WHERE loan_id IN ({$loanPlaceholders}) AND is_deleted = 0
                    GROUP BY loan_id
                ");
                $schedStmt->execute($loanIds);
                foreach ($schedStmt->fetchAll() as $s) {
                    $scheduleStatsMap[(int)$s['loan_id']] = [
                        'schedule_count' => (int)($s['schedule_count'] ?? 0),
                        'total_due' => (float)($s['total_due'] ?? 0),
                        'total_paid' => (float)($s['total_paid'] ?? 0),
                        'schedule_outstanding' => (float)($s['schedule_outstanding'] ?? 0)
                    ];
                }
            }

            foreach ($loanRows as $l) {
                $loanId = (int)$l['id'];
                $custId = (int)$l['customer_id'];
                $stats = $scheduleStatsMap[$loanId] ?? null;
                $scheduleCount = $stats ? $stats['schedule_count'] : 0;
                $hasSchedules = $scheduleCount > 0;
                $status = $l['status'] ?: 'active';
                $isClosedStatus = ($status === 'completed' || $status === 'foreclosed');

                $loanObj = [
                    'id' => $loanId,
                    'customer_id' => $custId,
                    'loan_code' => $l['loan_code'],
                    'loan_amount' => (float)($l['loan_amount'] ?? 0),
                    'emi_amount' => (float)($l['emi_amount'] ?? 0),
                    'loan_type' => $l['loan_type'],
                    'no_of_count' => (int)($l['no_of_count'] ?? 0),
                    'start_date' => $l['start_date'],
                    'status' => $status,
                    'disbursed_amount' => $l['disbursed_amount'] !== null ? (float)$l['disbursed_amount'] : null,
                    'excess_balance' => (float)($l['excess_balance'] ?? 0),
                    'has_schedules' => $hasSchedules,
                    'schedule_count' => $scheduleCount,
                    'total_due' => $stats ? $stats['total_due'] : 0.0,
                    'total_paid' => $stats ? $stats['total_paid'] : 0.0,
                    'outstanding_balance' => $hasSchedules
                        ? $stats['schedule_outstanding']
                        : ($isClosedStatus ? 0.0 : null)
                ];

                if (!isset($loansByCustomer[$custId])) {
                    $loansByCustomer[$custId] = [];
                }
                $loansByCustomer[$custId][] = $loanObj;
            }
        }

        foreach ($rows as &$r) {
            $r['total_loan_amount'] = (float)$r['total_loan_amount'];
            $r['active_loans_count'] = (int)$r['active_loans_count'];
            $r['loans'] = $loansByCustomer[(int)$r['id']] ?? [];
        }
        unset($r);

        echo json_encode([
            "data" => $rows,
            "total" => count($rows)
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    } catch (Throwable $e) {
        sendDbError($e);
    }
}
