<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';
require_once __DIR__ . '/../utils/idempotency.php';

function handleGetCustomers() {
    getAuthPayload();
    $pdo = getDbConnection();
    
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limitParam = isset($_GET['limit']) ? $_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $nomineeFilter = isset($_GET['nomineeFilter']) ? trim($_GET['nomineeFilter']) : '';
    $sortBy = isset($_GET['sortBy']) ? trim($_GET['sortBy']) : 'name';
    $sortOrder = isset($_GET['sortOrder']) && strtolower($_GET['sortOrder']) === 'desc' ? 'DESC' : 'ASC';
    $compact = isset($_GET['compact']) && $_GET['compact'] === '1';

    try {
        if ($compact) {
            $stmt = $pdo->query("
                SELECT id, customer_code, name, mobile, address, customer_type, nominee_id, nominee_name
                FROM customers
                WHERE is_deleted = 0
                ORDER BY name ASC
            ");
            echo json_encode($stmt->fetchAll());
            return;
        }
        $baseWhere = "WHERE c.is_deleted = 0";
        $params = [];

        if ($search !== '') {
            $baseWhere .= " AND (c.name LIKE ? OR c.mobile LIKE ? OR c.customer_code LIKE ? OR c.aadhaar_number LIKE ? OR EXISTS (SELECT 1 FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0 AND l.loan_code LIKE ?))";
            $s = "%{$search}%";
            $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s; $params[] = $s;
        }

        if ($nomineeFilter === 'with') {
            $baseWhere .= " AND (c.nominee_id IS NOT NULL OR (c.nominee_name IS NOT NULL AND c.nominee_name != ''))";
        } else if ($nomineeFilter === 'without') {
            $baseWhere .= " AND (c.nominee_id IS NULL AND (c.nominee_name IS NULL OR c.nominee_name = ''))";
        }

        $sortMap = [
            'customer_code' => 'c.customer_code',
            'name' => 'c.name',
            'mobile' => 'c.mobile',
            'address' => 'c.address',
            'nominee_name' => 'COALESCE(c.nominee_name, n.name)',
            'created_at' => 'c.created_at'
        ];

        $orderCol = isset($sortMap[$sortBy]) ? $sortMap[$sortBy] : 'c.name';
        $orderClause = "ORDER BY {$orderCol} {$sortOrder}";

        $stmt = $pdo->prepare("SELECT COUNT(*) FROM customers c {$baseWhere}");
        $stmt->execute($params);
        $total = (int)$stmt->fetchColumn();

        $querySql = "SELECT c.*, COALESCE(c.nominee_name, n.name) AS nominee_name, n.mobile AS nominee_mobile,
                            (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes
                    FROM customers c 
                    LEFT JOIN customers n ON c.nominee_id = n.id 
                    {$baseWhere} 
                    {$orderClause}";

        if ($page && $limitParam && strtolower($limitParam) !== 'all') {
            $limitVal = max(1, (int)$limitParam);
            $offsetVal = max(0, ($page - 1) * $limitVal);
            $querySql .= " LIMIT {$limitVal} OFFSET {$offsetVal}";
            $stmt = $pdo->prepare($querySql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            echo json_encode([
                "data" => $rows,
                "total" => $total
            ]);
            return;
        }

        $stmt = $pdo->prepare($querySql);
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
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function findDuplicateCustomer($pdo, $name, $mobile, $aadhaarNumber, $excludeId = null) {
    $excludeSql = $excludeId ? " AND id != ?" : "";
    if ($mobile !== '') {
        $sql = "SELECT id, name, customer_code FROM customers WHERE is_deleted = 0 AND TRIM(mobile) = ?{$excludeSql} LIMIT 1";
        $params = $excludeId ? [$mobile, $excludeId] : [$mobile];
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $dup = $stmt->fetch();
        if ($dup) {
            return "Duplicate customer: mobile number {$mobile} is already registered to {$dup['name']} ({$dup['customer_code']})";
        }
    }
    if (!empty($aadhaarNumber)) {
        $sql = "SELECT id, name, customer_code FROM customers WHERE is_deleted = 0 AND TRIM(aadhaar_number) = ?{$excludeSql} LIMIT 1";
        $params = $excludeId ? [$aadhaarNumber, $excludeId] : [$aadhaarNumber];
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $dup = $stmt->fetch();
        if ($dup) {
            return "Duplicate customer: Aadhaar number {$aadhaarNumber} is already registered to {$dup['name']} ({$dup['customer_code']})";
        }
    }
    if ($mobile === '' && empty($aadhaarNumber)) {
        $sql = "SELECT id, name, customer_code FROM customers WHERE is_deleted = 0 AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND (mobile IS NULL OR TRIM(mobile) = ''){$excludeSql} LIMIT 1";
        $params = $excludeId ? [$name, $excludeId] : [$name];
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $dup = $stmt->fetch();
        if ($dup) {
            return "Duplicate customer: {$dup['name']} ({$dup['customer_code']}) already exists";
        }
    }
    return null;
}

function handleCreateCustomer() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $name = isset($body['name']) ? trim($body['name']) : '';
    $mobile = isset($body['mobile']) ? trim($body['mobile']) : '';
    $address = isset($body['address']) ? trim($body['address']) : null;
    $check_numbers = isset($body['check_numbers']) ? trim($body['check_numbers']) : null;
    $customer_type = isset($body['customer_type']) ? trim($body['customer_type']) : 'default';
    $referer_name = isset($body['referer_name']) ? trim($body['referer_name']) : null;
    $referer_mobile = isset($body['referer_mobile']) ? trim($body['referer_mobile']) : null;
    $nominee_id = isset($body['nominee_id']) && (int)$body['nominee_id'] > 0 ? (int)$body['nominee_id'] : null;
    $nominee_name = isset($body['nominee_name']) ? trim($body['nominee_name']) : null;
    $aadhaar_number = isset($body['aadhaar_number']) ? trim($body['aadhaar_number']) : null;

    if (empty($name)) {
        http_response_code(400);
        echo json_encode(["error" => "Name is mandatory"]);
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

        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'POST', '/api/customers', computeIdempotencyHash('POST', '/api/customers', $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // Lock the newest customer row so two users adding customers at the same time
        // cannot generate the same customer code
        $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1 FOR UPDATE");

        $dupError = findDuplicateCustomer($pdo, $name, $mobile, $aadhaar_number);
        if ($dupError !== null) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["error" => $dupError]);
            return;
        }

        // Auto-resolve or create nominee customer if nominee_name is provided without nominee_id
        if (!$nominee_id && !empty($nominee_name)) {
            $findNom = $pdo->prepare("SELECT id, name FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_deleted = 0 LIMIT 1");
            $findNom->execute([$nominee_name]);
            $existingNom = $findNom->fetch();
            if ($existingNom) {
                $nominee_id = (int)$existingNom['id'];
                $nominee_name = $existingNom['name'];
            } else {
                $stmtLastNom = $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1 FOR UPDATE");
                $lastNomId = $stmtLastNom->fetchColumn() ?: 0;
                $nCustCode = "GFCUST" . str_pad($lastNomId + 1, 4, '0', STR_PAD_LEFT);
                $insNom = $pdo->prepare("INSERT INTO customers (customer_code, name, mobile, customer_type, created_by) VALUES (?, ?, '', 'special', ?)");
                $insNom->execute([$nCustCode, $nominee_name, $payload['userId']]);
                $nominee_id = (int)$pdo->lastInsertId();
            }
        }

        if ($nominee_id) {
            $updNom = $pdo->prepare("UPDATE customers SET customer_type = 'special' WHERE id = ?");
            $updNom->execute([$nominee_id]);
        }

        $finalType = ($customer_type === 'special') ? 'special' : 'normal';

        // Get last ID to generate customer code (hyphenless)
        $stmt = $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1");
        $lastId = $stmt->fetchColumn() ?: 0;
        $nextId = $lastId + 1;
        $customer_code = "GFCUST" . str_pad($nextId, 4, '0', STR_PAD_LEFT);

        $stmt = $pdo->prepare("
            INSERT INTO customers 
            (customer_code, name, mobile, address, check_numbers, customer_type, referer_name, referer_mobile, nominee_id, nominee_name, aadhaar_number, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$customer_code, $name, $mobile, $address, $check_numbers, $finalType, $referer_name, $referer_mobile, $nominee_id, $nominee_name, $aadhaar_number, $payload['userId']]);
        $customerId = $pdo->lastInsertId();

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Customer Added', "Registered new customer {$name} ({$customer_code}) as {$finalType} customer.");

        $responseData = [
            "message" => "Customer created successfully",
            "customer" => [
                "id" => $customerId,
                "customer_code" => $customer_code,
                "name" => $name,
                "mobile" => $mobile,
                "address" => $address,
                "check_numbers" => $check_numbers,
                "customer_type" => $finalType,
                "referer_name" => $referer_name,
                "referer_mobile" => $referer_mobile,
                "nominee_id" => $nominee_id,
                "nominee_name" => $nominee_name,
                "aadhaar_number" => $aadhaar_number
            ]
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

function handleUpdateCustomer($id) {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $name = isset($body['name']) ? trim($body['name']) : '';
    $mobile = isset($body['mobile']) ? trim($body['mobile']) : '';
    $address = isset($body['address']) ? trim($body['address']) : null;
    $check_numbers = isset($body['check_numbers']) ? trim($body['check_numbers']) : null;
    $customer_type = isset($body['customer_type']) ? trim($body['customer_type']) : 'normal';
    $referer_name = isset($body['referer_name']) ? trim($body['referer_name']) : null;
    $referer_mobile = isset($body['referer_mobile']) ? trim($body['referer_mobile']) : null;
    $nominee_id = isset($body['nominee_id']) && (int)$body['nominee_id'] > 0 ? (int)$body['nominee_id'] : null;
    $nominee_name = isset($body['nominee_name']) ? trim($body['nominee_name']) : null;
    $aadhaar_number = isset($body['aadhaar_number']) ? trim($body['aadhaar_number']) : null;

    if (empty($name)) {
        http_response_code(400);
        echo json_encode(["error" => "Name is mandatory"]);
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

        $idemEndpoint = "/api/customers/{$id}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'PUT', $idemEndpoint, computeIdempotencyHash('PUT', $idemEndpoint, $body));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        // Check existing
        $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Customer not found"]);
            return;
        }

        $dupError = findDuplicateCustomer($pdo, $name, $mobile, $aadhaar_number, (int)$id);
        if ($dupError !== null) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["error" => $dupError]);
            return;
        }

        // Auto-resolve or create nominee customer if nominee_name is provided without nominee_id
        if (!$nominee_id && !empty($nominee_name)) {
            $findNom = $pdo->prepare("SELECT id, name FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_deleted = 0 LIMIT 1");
            $findNom->execute([$nominee_name]);
            $existingNom = $findNom->fetch();
            if ($existingNom) {
                $nominee_id = (int)$existingNom['id'];
                $nominee_name = $existingNom['name'];
            } else {
                $stmtLastNom = $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1 FOR UPDATE");
                $lastNomId = $stmtLastNom->fetchColumn() ?: 0;
                $nCustCode = "GFCUST" . str_pad($lastNomId + 1, 4, '0', STR_PAD_LEFT);
                $insNom = $pdo->prepare("INSERT INTO customers (customer_code, name, mobile, customer_type, created_by) VALUES (?, ?, '', 'special', ?)");
                $insNom->execute([$nCustCode, $nominee_name, $payload['userId']]);
                $nominee_id = (int)$pdo->lastInsertId();
            }
        }

        if ($nominee_id) {
            $updNom = $pdo->prepare("UPDATE customers SET customer_type = 'special' WHERE id = ?");
            $updNom->execute([$nominee_id]);
        }

        $finalType = ($customer_type === 'special' || $existing['customer_type'] === 'special') ? 'special' : 'normal';

        $stmt = $pdo->prepare("
            UPDATE customers 
            SET name = ?, mobile = ?, address = ?, check_numbers = ?, customer_type = ?, referer_name = ?, referer_mobile = ?, nominee_id = ?, nominee_name = ?, aadhaar_number = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$name, $mobile, $address, $check_numbers, $finalType, $referer_name, $referer_mobile, $nominee_id, $nominee_name, $aadhaar_number, $payload['userId'], $id]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Customer Updated', "Updated customer details for {$name} ({$existing['customer_code']}).");

        $responseData = ["message" => "Customer updated successfully"];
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

function handleDeleteCustomer($id) {
    $payload = getAuthPayload();
    $cascade = isset($_GET['cascade']) ? $_GET['cascade'] : 'false';
    $isCascade = ($cascade === 'true');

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

        $idemEndpoint = "/api/customers/{$id}?cascade={$cascade}";
        $idem = idempotencyBegin($pdo, $payload['userId'], $idemKey, 'DELETE', $idemEndpoint, computeIdempotencyHash('DELETE', $idemEndpoint, []));
        if (idempotencyHandlePrecheck($pdo, $idem)) {
            return;
        }

        $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Customer not found"]);
            return;
        }

        $dupError = findDuplicateCustomer($pdo, $name, $mobile, $aadhaar_number, (int)$id);
        if ($dupError !== null) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["error" => $dupError]);
            return;
        }

        // Soft delete customer
        $stmt = $pdo->prepare("UPDATE customers SET is_deleted = 1, updated_by = ? WHERE id = ?");
        $stmt->execute([$payload['userId'], $id]);

        $logMsg = "Deleted customer {$existing['name']} ({$existing['customer_code']})";

        if ($isCascade) {
            // Find loans
            $stmt = $pdo->prepare("SELECT id, loan_code FROM loans WHERE customer_id = ? AND is_deleted = 0");
            $stmt->execute([$id]);
            $loans = $stmt->fetchAll();

            if (count($loans) > 0) {
                $loanIds = array_column($loans, 'id');
                $loanCodes = implode(', ', array_column($loans, 'loan_code'));

                // Soft delete loans
                $stmt = $pdo->prepare("UPDATE loans SET is_deleted = 1, updated_by = ? WHERE customer_id = ?");
                $stmt->execute([$payload['userId'], $id]);

                // Soft delete schedules & collections
                $inClause = implode(',', array_fill(0, count($loanIds), '?'));
                
                $stmt = $pdo->prepare("UPDATE emi_schedules SET is_deleted = 1 WHERE loan_id IN ($inClause)");
                $stmt->execute($loanIds);

                $stmt = $pdo->prepare("UPDATE collections SET is_deleted = 1 WHERE loan_id IN ($inClause)");
                $stmt->execute($loanIds);

                $logMsg .= " and all associated loans ({$loanCodes}) & collections";
            }
        }

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Customer Deleted', $logMsg);

        $responseData = ["message" => "Customer deleted successfully"];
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

function handleSearchCustomers() {
    getAuthPayload();
    $pdo = getDbConnection();

    $q = isset($_GET['q']) ? preg_replace('/\s+/', ' ', trim($_GET['q'])) : '';
    $customerType = isset($_GET['customer_type']) ? trim($_GET['customer_type']) : '';
    $limit = isset($_GET['limit']) ? min(max((int)$_GET['limit'], 1), 50) : 20;

    if ($q === '') {
        echo json_encode([]);
        return;
    }

    try {
        $likeTerm = "%{$q}%";
        $prefixTerm = "{$q}%";

        $whereClause = "
            WHERE c.is_deleted = 0
              AND (
                LOWER(TRIM(c.name)) LIKE LOWER(?)
                OR LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?)
                OR LOWER(TRIM(COALESCE(c.customer_code, ''))) LIKE LOWER(?)
              )
        ";
        $params = [$likeTerm, $likeTerm, $likeTerm];

        if ($customerType !== '' && $customerType !== 'all') {
            $whereClause .= " AND c.customer_type = ?";
            $params[] = $customerType;
        }

        $sql = "
            SELECT
                c.id,
                c.customer_code,
                c.name,
                c.mobile,
                c.customer_type,
                COALESCE(c.nominee_name, nom.name) AS nominee_name
            FROM customers c
            LEFT JOIN customers nom ON c.nominee_id = nom.id
            {$whereClause}
            ORDER BY
                CASE
                    WHEN LOWER(TRIM(c.name)) LIKE LOWER(?) THEN 0
                    WHEN LOWER(TRIM(COALESCE(c.mobile, ''))) LIKE LOWER(?) THEN 1
                    ELSE 2
                END ASC,
                c.name ASC
            LIMIT {$limit}
        ";

        $stmt = $pdo->prepare($sql);
        $stmt->execute(array_merge($params, [$prefixTerm, $prefixTerm]));
        echo json_encode($stmt->fetchAll());
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleGetCustomerChitHistory($id) {
    getAuthPayload();
    $pdo = getDbConnection();

    $customerId = (int)$id;
    if ($customerId <= 0) {
        http_response_code(400);
        echo json_encode(["error" => "Invalid customer ID"]);
        return;
    }

    try {
        $stmt = $pdo->prepare("
            SELECT
                c.id,
                c.customer_code,
                c.name,
                c.mobile,
                c.address,
                c.customer_type,
                c.aadhaar_number,
                c.created_at,
                COALESCE(c.nominee_name, nom.name) AS nominee_name,
                nom.mobile AS nominee_mobile
            FROM customers c
            LEFT JOIN customers nom ON c.nominee_id = nom.id
            WHERE c.id = ? AND c.is_deleted = 0
        ");
        $stmt->execute([$customerId]);
        $customer = $stmt->fetch();

        if (!$customer) {
            http_response_code(404);
            echo json_encode(["error" => "Customer not found"]);
            return;
        }

        $stmt = $pdo->prepare("
            SELECT
                l.id,
                l.customer_id,
                l.loan_code,
                l.loan_amount,
                l.emi_amount,
                l.agreement_emi,
                l.loan_type,
                l.no_of_count,
                l.start_date,
                l.status,
                l.completed_at,
                l.is_recycled,
                l.recycled_at,
                l.recycle_reason,
                COALESCE(l.original_status, l.status) AS resolved_status,
                l.disbursed_amount,
                l.disbursed_date,
                l.document_charges,
                l.excess_balance,
                l.disbursement_status,
                l.created_at AS joining_date,
                COALESCE(es_agg.total_installments, 0) AS total_installments,
                COALESCE(es_agg.paid_installments, 0) AS paid_installments,
                COALESCE(es_agg.partially_paid_installments, 0) AS partially_paid_installments,
                COALESCE(es_agg.unpaid_installments, 0) AS unpaid_installments,
                COALESCE(es_agg.total_due, 0) AS total_due,
                COALESCE(es_agg.total_paid, 0) AS total_paid,
                COALESCE(es_agg.pending_amount, 0) AS pending_amount,
                es_agg.expected_completion_date,
                es_agg.last_schedule_paid_date,
                col_agg.last_collection_date,
                COALESCE(col_agg.total_collected, 0) AS total_collected,
                COALESCE(col_agg.total_doc_charges_collected, 0) AS total_doc_charges_collected
            FROM loans l
            LEFT JOIN (
                SELECT
                    loan_id,
                    COUNT(*) AS total_installments,
                    SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_installments,
                    SUM(CASE WHEN status = 'partially_paid' THEN 1 ELSE 0 END) AS partially_paid_installments,
                    SUM(CASE WHEN status != 'paid' THEN 1 ELSE 0 END) AS unpaid_installments,
                    SUM(amount_due) AS total_due,
                    SUM(amount_paid) AS total_paid,
                    SUM(GREATEST(0, amount_due - amount_paid)) AS pending_amount,
                    MAX(due_date) AS expected_completion_date,
                    MAX(paid_date) AS last_schedule_paid_date
                FROM emi_schedules
                WHERE is_deleted = 0
                  AND loan_id IN (SELECT id FROM loans WHERE customer_id = ? AND (is_deleted = 0 OR is_recycled = 1))
                GROUP BY loan_id
            ) es_agg ON es_agg.loan_id = l.id
            LEFT JOIN (
                SELECT
                    loan_id,
                    MAX(payment_date) AS last_collection_date,
                    SUM(amount_received) AS total_collected,
                    SUM(document_charges) AS total_doc_charges_collected
                FROM collections
                WHERE is_deleted = 0
                  AND loan_id IN (SELECT id FROM loans WHERE customer_id = ? AND (is_deleted = 0 OR is_recycled = 1))
                GROUP BY loan_id
            ) col_agg ON col_agg.loan_id = l.id
            WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1)
            ORDER BY
                CASE WHEN l.status = 'active' THEN 0 ELSE 1 END ASC,
                l.start_date DESC,
                l.id DESC
        ");
        $stmt->execute([$customerId, $customerId, $customerId]);
        $chitRows = $stmt->fetchAll();

        $stmt = $pdo->prepare("
            SELECT
                col.id,
                col.loan_id,
                col.emi_schedule_id,
                es.installment_number,
                col.amount_received,
                col.amount_cash,
                col.amount_upi,
                col.amount_excess,
                col.document_charges,
                col.payment_mode,
                col.payment_date,
                col.remarks,
                col.collection_group,
                col.paid_by_nominee_name,
                u.name AS collector_name
            FROM collections col
            INNER JOIN loans l ON col.loan_id = l.id
            LEFT JOIN emi_schedules es ON col.emi_schedule_id = es.id
            LEFT JOIN users u ON col.created_by = u.id
            WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1) AND col.is_deleted = 0
            ORDER BY col.payment_date DESC, col.id DESC
        ");
        $stmt->execute([$customerId]);
        $paymentRows = $stmt->fetchAll();

        $stmt = $pdo->prepare("
            SELECT
                ld.id,
                ld.loan_id,
                ld.disbursed_date,
                ld.disbursed_amount,
                ld.document_charges,
                ld.new_emi_amount,
                ld.remaining_balance,
                ld.remarks,
                u.name AS created_by_name
            FROM loan_disbursements ld
            INNER JOIN loans l ON ld.loan_id = l.id
            LEFT JOIN users u ON ld.created_by = u.id
            WHERE l.customer_id = ? AND (l.is_deleted = 0 OR l.is_recycled = 1) AND ld.is_deleted = 0
            ORDER BY ld.disbursed_date ASC, ld.id ASC
        ");
        $stmt->execute([$customerId]);
        $disbursementRows = $stmt->fetchAll();

        $paymentsByLoan = [];
        foreach ($paymentRows as $p) {
            $lid = (int)$p['loan_id'];
            if (!isset($paymentsByLoan[$lid])) $paymentsByLoan[$lid] = [];
            $p['amount_received'] = (float)$p['amount_received'];
            $p['amount_cash'] = (float)$p['amount_cash'];
            $p['amount_upi'] = (float)$p['amount_upi'];
            $p['amount_excess'] = (float)$p['amount_excess'];
            $p['document_charges'] = (float)$p['document_charges'];
            $paymentsByLoan[$lid][] = $p;
        }

        $disbursementsByLoan = [];
        foreach ($disbursementRows as $d) {
            $lid = (int)$d['loan_id'];
            if (!isset($disbursementsByLoan[$lid])) $disbursementsByLoan[$lid] = [];
            $d['disbursed_amount'] = (float)$d['disbursed_amount'];
            $d['document_charges'] = (float)$d['document_charges'];
            $d['new_emi_amount'] = $d['new_emi_amount'] !== null ? (float)$d['new_emi_amount'] : null;
            $d['remaining_balance'] = (float)$d['remaining_balance'];
            $disbursementsByLoan[$lid][] = $d;
        }

        $completedChits = 0;
        $runningChits = 0;
        $pendingChits = 0;
        $totalPendingAmount = 0.0;
        $chits = [];

        foreach ($chitRows as $row) {
            $lid = (int)$row['id'];
            $effectiveStatus = $row['resolved_status'] ?: $row['status'];
            $isCompleted = ($effectiveStatus === 'completed' || $effectiveStatus === 'foreclosed');
            $pendingAmt = (float)$row['pending_amount'];
            $totalInst = (int)$row['total_installments'] > 0 ? (int)$row['total_installments'] : (int)$row['no_of_count'];
            $paidInst = (int)$row['paid_installments'];
            $unpaidInst = (int)$row['unpaid_installments'];

            if ($isCompleted) {
                $completedChits++;
            } else {
                $runningChits++;
                if ($pendingAmt > 0 || $unpaidInst > 0) {
                    $pendingChits++;
                }
                $totalPendingAmount += $pendingAmt;
            }

            $actualCompletionDate = $isCompleted
                ? ($row['last_collection_date'] ?: ($row['last_schedule_paid_date'] ?: ($row['completed_at'] ?: null)))
                : null;
            $expectedCompletionDate = !$isCompleted
                ? ($row['expected_completion_date'] ?: null)
                : null;

            $chits[] = [
                'id' => $lid,
                'loan_code' => $row['loan_code'],
                'loan_amount' => (float)$row['loan_amount'],
                'emi_amount' => (float)$row['emi_amount'],
                'agreement_emi' => $row['agreement_emi'] !== null ? (float)$row['agreement_emi'] : null,
                'loan_type' => $row['loan_type'],
                'no_of_count' => (int)$row['no_of_count'],
                'status' => $effectiveStatus,
                'chit_status' => $isCompleted ? 'Completed' : 'Running',
                'is_recycled' => (bool)$row['is_recycled'],
                'recycled_at' => $row['recycled_at'] ?: null,
                'recycle_reason' => $row['recycle_reason'] ?: null,
                'joining_date' => $row['joining_date'] ?: null,
                'actual_start_date' => $row['start_date'] ?: null,
                'actual_completion_date' => $actualCompletionDate,
                'expected_completion_date' => $expectedCompletionDate,
                'total_installments' => $totalInst,
                'paid_installments' => $paidInst,
                'partially_paid_installments' => (int)$row['partially_paid_installments'],
                'unpaid_installments' => $unpaidInst,
                'total_due' => (float)$row['total_due'],
                'total_paid' => (float)$row['total_paid'],
                'pending_amount' => $pendingAmt,
                'total_collected' => (float)$row['total_collected'],
                'total_doc_charges_collected' => (float)$row['total_doc_charges_collected'],
                'disbursed_amount' => $row['disbursed_amount'] !== null ? (float)$row['disbursed_amount'] : null,
                'disbursed_date' => $row['disbursed_date'] ?: null,
                'disbursement_status' => $row['disbursement_status'] ?: 'pending',
                'excess_balance' => (float)$row['excess_balance'],
                'disbursements' => isset($disbursementsByLoan[$lid]) ? $disbursementsByLoan[$lid] : [],
                'payments' => isset($paymentsByLoan[$lid]) ? $paymentsByLoan[$lid] : []
            ];
        }

        echo json_encode([
            'customer' => $customer,
            'summary' => [
                'total_chits' => count($chits),
                'completed_chits' => $completedChits,
                'running_chits' => $runningChits,
                'pending_chits' => $pendingChits,
                'total_pending_amount' => round($totalPendingAmount, 2)
            ],
            'chits' => $chits
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}
