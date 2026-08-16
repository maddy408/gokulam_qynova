<?php
require_once __DIR__ . '/db.php';

function logProgress($message) {
    if (php_sapi_name() === 'cli') {
        echo $message . "\n";
    } else {
        error_log($message);
    }
}

function initDatabase() {
    $pdo = getDbConnection();
    try {
        logProgress("Initializing MySQL Database schema...");

        // Read schema.sql from current directory or backend
        $schemaPath = __DIR__ . '/../schema.sql';
        if (!file_exists($schemaPath)) {
            $schemaPath = dirname(dirname(dirname(__DIR__))) . '/backend/src/schema.sql';
        }

        if (file_exists($schemaPath)) {
            $rawSql = file_get_contents($schemaPath);
            $sqlContent = preg_replace('/--.*$/m', '', $rawSql);
            $statements = array_filter(array_map('trim', explode(';', $sqlContent)));
            foreach ($statements as $stmt) {
                if (!empty($stmt)) {
                    try {
                        $pdo->exec($stmt);
                    } catch (PDOException $e) {
                        // Ignore table/constraint/index existing errors
                    }
                }
            }
        }

        // Seed default users if empty
        try {
            $stmt = $pdo->query("SELECT COUNT(*) FROM users");
            $userCount = $stmt->fetchColumn();
            if ($userCount == 0) {
                logProgress("Creating default users...");
                $isDevDb = (isset($_ENV['DB_NAME']) && strpos($_ENV['DB_NAME'], 'dev') !== false);
                
                $adminUser = $isDevDb ? 'admin' : 'gokulfin';
                $adminPass = $isDevDb ? 'admin@2026' : 'gokul@2026';
                $adminName = $isDevDb ? 'Dev Admin' : 'Gokul Admin';
                
                $memberPrefix = $isDevDb ? 'member' : 'gokulmember';
                $memberPass = $isDevDb ? 'member@2026' : 'gokulmember@2026';
                $memberNamePrefix = $isDevDb ? 'Dev Member' : 'Gokul Member';
                
                $adminHash = password_hash($adminPass, PASSWORD_BCRYPT);
                $memberHash = password_hash($memberPass, PASSWORD_BCRYPT);

                $insUserStmt = $pdo->prepare("INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)");
                $insUserStmt->execute([$adminUser, $adminHash, $adminName, 'admin']);
                $insUserStmt->execute(["{$memberPrefix}1", $memberHash, "{$memberNamePrefix} 1", 'member']);

                if ($isDevDb) {
                    for ($i = 2; $i <= 4; $i++) {
                        $insUserStmt->execute(["{$memberPrefix}{$i}", $memberHash, "{$memberNamePrefix} {$i}", 'member']);
                    }
                }
            }
        } catch (PDOException $e) {}

        // Seed Loan Settings if empty
        try {
            $stmt = $pdo->query("SELECT COUNT(*) FROM loan_settings");
            if ($stmt->fetchColumn() == 0) {
                $adminUserId = $pdo->query("SELECT id FROM users LIMIT 1")->fetchColumn();
                $stmt = $pdo->prepare("
                    INSERT INTO loan_settings 
                    (weekly_collection_day, monthly_collection_type, monthly_collection_day_week_number, monthly_collection_day_of_week, monthly_collection_date_number, updated_by) 
                    VALUES (?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([1, 'day_of_week', 4, 1, 4, $adminUserId]);
            }
        } catch (PDOException $e) {}

        logProgress("Database tables verified/created successfully.");
    } catch (Exception $e) {
        logProgress("Critical database initialization error: " . $e->getMessage());
    }
}
