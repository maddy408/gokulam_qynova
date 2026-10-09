<?php
require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../utils/auth.php';
require_once __DIR__ . '/../utils/audit.php';

function handleLogin() {
    $body = getJsonBody();
    $username = isset($body['username']) ? trim($body['username']) : '';
    $password = isset($body['password']) ? trim($body['password']) : '';

    if (empty($username) || empty($password)) {
        http_response_code(400);
        echo json_encode(["error" => "Username and password are required"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ? LIMIT 1");
        $stmt->execute([$username]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, $user['password'])) {
            http_response_code(401);
            echo json_encode(["error" => "Invalid credentials"]);
            return;
        }

        // Generate Token
        $payload = [
            "userId" => $user['id'],
            "username" => $user['username'],
            "role" => $user['role']
        ];
        $token = JWT::sign($payload);

        // Save last_token
        $stmt = $pdo->prepare("UPDATE users SET last_token = ? WHERE id = ?");
        $stmt->execute([$token, $user['id']]);

        // Audit Log
        logActivity($pdo, $user['id'], 'User Logged In', "User {$user['name']} ({$user['username']}) successfully logged in.");

        echo json_encode([
            "token" => $token,
            "user" => [
                "id" => $user['id'],
                "name" => $user['name'],
                "username" => $user['username'],
                "role" => $user['role']
            ]
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleVerify() {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("SELECT id, username, name, role, last_token FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$payload['userId']]);
        $user = $stmt->fetch();

        if (!$user) {
            http_response_code(401);
            echo json_encode(["error" => "User not found"]);
            return;
        }

        echo json_encode([
            "valid" => true,
            "user" => [
                "id" => $user['id'],
                "name" => $user['name'],
                "username" => $user['username'],
                "role" => $user['role']
            ]
        ]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleChangePassword() {
    $payload = getAuthPayload();
    $body = getJsonBody();
    $oldPassword = isset($body['oldPassword']) ? trim($body['oldPassword']) : '';
    $newPassword = isset($body['newPassword']) ? trim($body['newPassword']) : '';

    if (empty($oldPassword) || empty($newPassword)) {
        http_response_code(400);
        echo json_encode(["error" => "Old password and new password are required"]);
        return;
    }

    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("SELECT * FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$payload['userId']]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($oldPassword, $user['password'])) {
            http_response_code(400);
            echo json_encode(["error" => "Invalid old password"]);
            return;
        }

        $newHash = password_hash($newPassword, PASSWORD_BCRYPT);
        // Invalidate other sessions and update to fresh token
        $newPayload = [
            "userId" => $user['id'],
            "username" => $user['username'],
            "role" => $user['role']
        ];
        $newToken = JWT::sign($newPayload);

        $stmt = $pdo->prepare("UPDATE users SET password = ?, last_token = ? WHERE id = ?");
        $stmt->execute([$newHash, $newToken, $payload['userId']]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Password Changed', "User {$user['name']} changed their account password.");

        echo json_encode(["message" => "Password updated successfully", "token" => $newToken]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleLogout() {
    $payload = getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->prepare("UPDATE users SET last_token = NULL WHERE id = ?");
        $stmt->execute([$payload['userId']]);
        echo json_encode(["message" => "Logged out successfully"]);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}

function handleGetUsers() {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        $stmt = $pdo->query("SELECT id, username, name, role FROM users ORDER BY name ASC");
        $rows = $stmt->fetchAll();
        echo json_encode($rows);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}
