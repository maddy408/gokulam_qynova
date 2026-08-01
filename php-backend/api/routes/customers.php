<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function handleGetCustomers() {
    getAuthPayload();
    $pdo = getDbConnection();
    
    $page = isset($_GET['page']) ? (int)$_GET['page'] : null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : null;
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';

    try {
        if ($page && $limit) {
            $offset = ($page - 1) * $limit;

            if ($search !== '') {
                $stmt = $pdo->prepare("SELECT COUNT(*) FROM customers WHERE is_deleted = 0 AND (name LIKE ? OR mobile LIKE ? OR customer_code LIKE ?)");
                $searchLike = "%$search%";
                $stmt->execute([$searchLike, $searchLike, $searchLike]);
                $total = $stmt->fetchColumn();

                $stmt = $pdo->prepare("SELECT c.*, n.name AS nominee_name, n.mobile AS nominee_mobile FROM customers c LEFT JOIN customers n ON c.nominee_id = n.id WHERE c.is_deleted = 0 AND (c.name LIKE ? OR c.mobile LIKE ? OR c.customer_code LIKE ?) ORDER BY c.name ASC LIMIT ? OFFSET ?");
                $stmt->bindValue(1, $searchLike, PDO::PARAM_STR);
                $stmt->bindValue(2, $searchLike, PDO::PARAM_STR);
                $stmt->bindValue(3, $searchLike, PDO::PARAM_STR);
                $stmt->bindValue(4, $limit, PDO::PARAM_INT);
                $stmt->bindValue(5, $offset, PDO::PARAM_INT);
                $stmt->execute();
                $rows = $stmt->fetchAll();
            } else {
                $stmt = $pdo->query("SELECT COUNT(*) FROM customers WHERE is_deleted = 0");
                $total = $stmt->fetchColumn();

                $stmt = $pdo->prepare("SELECT c.*, n.name AS nominee_name, n.mobile AS nominee_mobile FROM customers c LEFT JOIN customers n ON c.nominee_id = n.id WHERE c.is_deleted = 0 ORDER BY c.name ASC LIMIT ? OFFSET ?");
                $stmt->bindValue(1, $limit, PDO::PARAM_INT);
                $stmt->bindValue(2, $offset, PDO::PARAM_INT);
                $stmt->execute();
                $rows = $stmt->fetchAll();
            }

            echo json_encode([
                "data" => $rows,
                "total" => $total
            ]);
            return;
        }

        if ($search !== '') {
            $stmt = $pdo->prepare("SELECT c.*, n.name AS nominee_name, n.mobile AS nominee_mobile FROM customers c LEFT JOIN customers n ON c.nominee_id = n.id WHERE c.is_deleted = 0 AND (c.name LIKE ? OR c.mobile LIKE ? OR c.customer_code LIKE ?) ORDER BY c.name ASC");
            $searchLike = "%$search%";
            $stmt->execute([$searchLike, $searchLike, $searchLike]);
            $rows = $stmt->fetchAll();
        } else {
            $stmt = $pdo->query("SELECT c.*, n.name AS nominee_name, n.mobile AS nominee_mobile FROM customers c LEFT JOIN customers n ON c.nominee_id = n.id WHERE c.is_deleted = 0 ORDER BY c.name ASC");
            $rows = $stmt->fetchAll();
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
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

    if (empty($name) || empty($mobile)) {
        http_response_code(400);
        echo json_encode(["error" => "Name and mobile number are mandatory"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        // Check if mobile number already exists
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM customers WHERE mobile = ? AND is_deleted = 0");
        $stmt->execute([$mobile]);
        if ($stmt->fetchColumn() > 0) {
            http_response_code(400);
            echo json_encode(["error" => "இந்த கைபேசி எண் ஏற்கனவே மற்றொரு வாடிக்கையாளருக்குப் பயன்படுத்தப்பட்டுள்ளது (Mobile number already exists)"]);
            return;
        }

        $pdo->beginTransaction();

        // Get last ID to generate customer code (hyphenless)
        $stmt = $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1");
        $lastId = $stmt->fetchColumn() ?: 0;
        $nextId = $lastId + 1;
        $customer_code = "GFCUST" . str_pad($nextId, 4, '0', STR_PAD_LEFT);

        $stmt = $pdo->prepare("
            INSERT INTO customers 
            (customer_code, name, mobile, address, check_numbers, customer_type, referer_name, referer_mobile, nominee_id, created_by) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$customer_code, $name, $mobile, $address, $check_numbers, $customer_type, $referer_name, $referer_mobile, $nominee_id, $payload['userId']]);
        $customerId = $pdo->lastInsertId();

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Customer Added', "Registered new customer {$name} ({$customer_code}) as {$customer_type} customer.");

        $pdo->commit();

        echo json_encode([
            "message" => "Customer created successfully",
            "customer" => [
                "id" => $customerId,
                "customer_code" => $customer_code,
                "name" => $name,
                "mobile" => $mobile,
                "address" => $address,
                "check_numbers" => $check_numbers,
                "customer_type" => $customer_type,
                "referer_name" => $referer_name,
                "referer_mobile" => $referer_mobile,
                "nominee_id" => $nominee_id
            ]
        ]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleUpdateCustomer($id) {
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

    if (empty($name) || empty($mobile)) {
        http_response_code(400);
        echo json_encode(["error" => "Name and mobile number are mandatory"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        // Check existing
        $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            http_response_code(404);
            echo json_encode(["error" => "Customer not found"]);
            return;
        }

        // Check if mobile number already exists for another customer
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM customers WHERE mobile = ? AND id != ? AND is_deleted = 0");
        $stmt->execute([$mobile, $id]);
        if ($stmt->fetchColumn() > 0) {
            http_response_code(400);
            echo json_encode(["error" => "இந்த கைபேசி எண் ஏற்கனவே மற்றொரு வாடிக்கையாளருக்குப் பயன்படுத்தப்பட்டுள்ளது (Mobile number already exists)"]);
            return;
        }

        $stmt = $pdo->prepare("
            UPDATE customers 
            SET name = ?, mobile = ?, address = ?, check_numbers = ?, customer_type = ?, referer_name = ?, referer_mobile = ?, nominee_id = ?, updated_by = ?
            WHERE id = ?
        ");
        $stmt->execute([$name, $mobile, $address, $check_numbers, $customer_type, $referer_name, $referer_mobile, $nominee_id, $payload['userId'], $id]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Customer Updated', "Updated customer details for {$name} ({$existing['customer_code']}).");

        echo json_encode(["message" => "Customer updated successfully"]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleDeleteCustomer($id) {
    $payload = getAuthPayload();
    $cascade = isset($_GET['cascade']) ? $_GET['cascade'] : 'false';
    $isCascade = ($cascade === 'true');

    $pdo = getDbConnection();
    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare("SELECT * FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();

        if (!$existing) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode(["error" => "Customer not found"]);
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

        $pdo->commit();
        echo json_encode(["message" => "Customer deleted successfully"]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}
