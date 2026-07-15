<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/audit.php';

function handleGetSettings() {
    getAuthPayload(); // Require auth (any role)
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->query("SELECT * FROM loan_settings LIMIT 1");
        $settings = $stmt->fetch();
        
        if (!$settings) {
            echo json_encode([]);
            return;
        }

        // Cast numeric fields properly
        $settings['weekly_collection_day'] = (int)$settings['weekly_collection_day'];
        $settings['monthly_collection_day_week_number'] = (int)$settings['monthly_collection_day_week_number'];
        $settings['monthly_collection_day_of_week'] = (int)$settings['monthly_collection_day_of_week'];
        $settings['monthly_collection_date_number'] = (int)$settings['monthly_collection_date_number'];
        
        echo json_encode($settings);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleUpdateSettings() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $weeklyDay = isset($body['weekly_collection_day']) ? (int)$body['weekly_collection_day'] : 1;
    $monthlyType = isset($body['monthly_collection_type']) ? $body['monthly_collection_type'] : 'day_of_week';
    $monthlyWeekNum = isset($body['monthly_collection_day_week_number']) ? (int)$body['monthly_collection_day_week_number'] : 4;
    $monthlyDayOfWeek = isset($body['monthly_collection_day_of_week']) ? (int)$body['monthly_collection_day_of_week'] : 1;
    $monthlyDateNum = isset($body['monthly_collection_date_number']) ? (int)$body['monthly_collection_date_number'] : 4;

    $pdo = getDbConnection();
    try {
        $stmt = $pdo->query("SELECT id FROM loan_settings LIMIT 1");
        $existing = $stmt->fetch();

        if ($existing) {
            $stmt = $pdo->prepare("
                UPDATE loan_settings 
                SET weekly_collection_day = ?, monthly_collection_type = ?, 
                    monthly_collection_day_week_number = ?, monthly_collection_day_of_week = ?, 
                    monthly_collection_date_number = ?, updated_by = ?
                WHERE id = ?
            ");
            $stmt->execute([$weeklyDay, $monthlyType, $monthlyWeekNum, $monthlyDayOfWeek, $monthlyDateNum, $payload['userId'], $existing['id']]);
        } else {
            $stmt = $pdo->prepare("
                INSERT INTO loan_settings 
                (weekly_collection_day, monthly_collection_type, monthly_collection_day_week_number, monthly_collection_day_of_week, monthly_collection_date_number, updated_by) 
                VALUES (?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([$weeklyDay, $monthlyType, $monthlyWeekNum, $monthlyDayOfWeek, $monthlyDateNum, $payload['userId']]);
        }

        // Fetch user name for audit log
        $stmt = $pdo->prepare("SELECT name FROM users WHERE id = ?");
        $stmt->execute([$payload['userId']]);
        $userName = $stmt->fetchColumn() ?: 'Unknown';

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Settings Updated', "User {$userName} updated the loan collection settings.");

        echo json_encode(["message" => "Settings updated successfully"]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleGetDisbursementRules() {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->query("SELECT * FROM disbursement_settings ORDER BY loan_type, min_count ASC");
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['id'] = (int)$row['id'];
            $row['min_count'] = (int)$row['min_count'];
            $row['disburse_amount'] = (float)$row['disburse_amount'];
        }
        echo json_encode($rows);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleSaveDisbursementRule() {
    $payload = getAuthPayload();
    $body = getJsonBody();

    $loan_type = isset($body['loan_type']) ? trim($body['loan_type']) : '';
    $min_count = isset($body['min_count']) ? (int)$body['min_count'] : null;
    $disburse_amount = isset($body['disburse_amount']) ? (float)$body['disburse_amount'] : null;

    if (empty($loan_type) || $min_count === null || $disburse_amount === null) {
        http_response_code(400);
        echo json_encode(["error" => "All fields (loan_type, min_count, disburse_amount) are required"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("
            INSERT INTO disbursement_settings (loan_type, min_count, disburse_amount) 
            VALUES (?, ?, ?) 
            ON DUPLICATE KEY UPDATE disburse_amount = VALUES(disburse_amount)
        ");
        $stmt->execute([$loan_type, $min_count, $disburse_amount]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Disbursement Rule Saved', "Saved/Updated disbursement rule for {$loan_type} chit (Min paid dues: {$min_count}, Disburse: ₹{$disburse_amount})");

        echo json_encode(["message" => "Disbursement rule saved successfully"]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

function handleDeleteDisbursementRule($id) {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("SELECT * FROM disbursement_settings WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $rule = $stmt->fetch();

        if (!$rule) {
            http_response_code(404);
            echo json_encode(["error" => "Disbursement rule not found"]);
            return;
        }

        $stmt = $pdo->prepare("DELETE FROM disbursement_settings WHERE id = ?");
        $stmt->execute([$id]);

        // Audit Log
        $ruleInfo = "{$rule['loan_type']} chit, min paid: {$rule['min_count']}, amount: ₹{$rule['disburse_amount']}";
        logActivity($pdo, $payload['userId'], 'Disbursement Rule Deleted', "Deleted disbursement rule: {$ruleInfo}");

        echo json_encode(["message" => "Disbursement rule deleted successfully"]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}

