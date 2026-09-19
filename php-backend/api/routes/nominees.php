<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function handleGetNomineesSummary() {
    getAuthPayload();
    $pdo = getDbConnection();
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    
    try {
        $searchWhere = "";
        $params = [];
        if ($search !== '') {
            $searchWhere = " AND (s.name LIKE ? OR s.mobile LIKE ? OR s.customer_code LIKE ?)";
            $s = "%{$search}%";
            $params = [$s, $s, $s];
        }

        $query = "
            SELECT 
                s.id AS nominee_key,
                s.id AS nominee_id,
                s.name AS nominee_name,
                COALESCE(s.mobile, '') AS nominee_mobile,
                COALESCE(s.customer_code, '') AS nominee_customer_code,
                s.customer_type,
                (
                  SELECT COUNT(*) 
                  FROM customers c 
                  WHERE c.is_deleted = 0 
                    AND (c.nominee_id = s.id OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(s.name))))
                ) AS linked_customer_count
            FROM customers s
            WHERE s.is_deleted = 0 
              {$searchWhere}
            ORDER BY linked_customer_count DESC, s.name ASC
        ";

        $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
        $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $totalLinkedCustomers = 0;
        foreach ($rows as &$r) {
            $r['linked_customer_count'] = (int)$r['linked_customer_count'];
            $totalLinkedCustomers += $r['linked_customer_count'];
        }
        unset($r);

        $totalCount = count($rows);
        $paginatedRows = $rows;

        if ($page && $limitParam && strtolower((string)$limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $paginatedRows = array_slice($rows, $offsetVal, $limitVal);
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
        http_response_code(500);
        echo json_encode(["error" => "Error: " . $e->getMessage()]);
    }
}

function handleGetNomineeCustomers() {
    getAuthPayload();
    $pdo = getDbConnection();
    $nomineeId = isset($_GET['nominee_id']) && (int)$_GET['nominee_id'] > 0 ? (int)$_GET['nominee_id'] : null;
    $nomineeName = isset($_GET['nominee_name']) ? trim($_GET['nominee_name']) : null;

    try {
        $params = [];
        $where = "WHERE c.is_deleted = 0";
        
        if ($nomineeId !== null) {
            $where .= " AND c.nominee_id = ?";
            $params[] = $nomineeId;
        } else if ($nomineeName !== null && $nomineeName !== '') {
            $where .= " AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))";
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
                (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes,
                (SELECT COALESCE(SUM(l.loan_amount), 0) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS total_loan_amount,
                (SELECT COUNT(l.id) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loans_count
            FROM customers c
            {$where}
            ORDER BY c.name ASC
        ";

        $stmt = $pdo->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        foreach ($rows as &$r) {
            $r['total_loan_amount'] = (float)$r['total_loan_amount'];
            $r['active_loans_count'] = (int)$r['active_loans_count'];
        }
        unset($r);

        echo json_encode([
            "data" => $rows,
            "total" => count($rows)
        ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(["error" => "Error: " . $e->getMessage()]);
    }
}
