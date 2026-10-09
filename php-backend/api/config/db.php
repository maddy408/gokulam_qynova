<?php
// Load .env file if it exists to read environment variables (matching Node's dotenv)
$envPath = dirname(__DIR__) . '/.env';
if (file_exists($envPath)) {
    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if (empty($trimmed) || strpos($trimmed, '#') === 0) {
            continue;
        }
        $parts = explode('=', $trimmed, 2);
        if (count($parts) === 2) {
            $_ENV[trim($parts[0])] = trim($parts[1]);
        }
    }
}

// Database Configuration
define('DB_HOST', isset($_ENV['DB_HOST']) ? $_ENV['DB_HOST'] : 'localhost');
define('DB_USER', isset($_ENV['DB_USER']) ? $_ENV['DB_USER'] : 'root');
define('DB_PASS', isset($_ENV['DB_PASSWORD']) ? $_ENV['DB_PASSWORD'] : '');
define('DB_NAME', isset($_ENV['DB_NAME']) ? $_ENV['DB_NAME'] : 'gokulam_finance');

function getDbConnection() {
    static $pdo = null;
    if ($pdo === null) {
        try {
            $dsn = "mysql:host=" . DB_HOST . ";dbname=" . DB_NAME . ";charset=utf8mb4";
            $options = [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ];
            $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
            $pdo->exec("SET NAMES utf8mb4");
            
        } catch (PDOException $e) {
            error_log("Database connection failure: " . $e->getMessage());
            http_response_code(500);
            echo json_encode(["error" => "Database connection failure. Please try again shortly."]);
            exit(1);
        }
    }
    return $pdo;
}

// True when the cancel/restore tracking columns exist on `collections`
// (added by migrations/20261009_225153_add_collection_cancel_restore_tracking.sql).
// Lets the app keep working (with cancel history disabled) if the code is deployed before the migration runs.
function collectionsHasCancelTracking() {
    static $hasTracking = null;
    if ($hasTracking === null) {
        try {
            $stmt = getDbConnection()->query("
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'collections'
                  AND COLUMN_NAME IN ('cancelled_at', 'cancelled_by', 'cancel_reason', 'restored_at', 'restored_by')
            ");
            $hasTracking = ((int)$stmt->fetchColumn() === 5);
        } catch (Throwable $e) {
            $hasTracking = false;
        }
    }
    return $hasTracking;
}
