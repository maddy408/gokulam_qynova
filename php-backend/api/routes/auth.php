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

        // Check if user is already logged in on another active session
        $isDev = isset($_ENV['NODE_ENV']) && $_ENV['NODE_ENV'] === 'development';
        if ($isDev) {
            // In development, clear the dev session by setting last_token to NULL, bypassing the block
            $stmt = $pdo->prepare("UPDATE users SET last_token = NULL WHERE id = ?");
            $stmt->execute([$user['id']]);
        } else if (!empty($user['last_token'])) {
            $existingPayload = JWT::verify($user['last_token']);
            if ($existingPayload) {
                http_response_code(400);
                echo json_encode(["error" => "User is already logged in on another device. Please log out from that device first."]);
                return;
            }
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
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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
        $stmt = $pdo->prepare("UPDATE users SET password = ? WHERE id = ?");
        $stmt->execute([$newHash, $payload['userId']]);

        // Audit Log
        logActivity($pdo, $payload['userId'], 'Password Changed', "User {$user['name']} changed their account password.");

        echo json_encode(["message" => "Password updated successfully"]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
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
        http_response_code(500);
        echo json_encode(["error" => "Database error: " . $e->getMessage()]);
    }
}
