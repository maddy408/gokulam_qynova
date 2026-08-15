<?php
require_once __DIR__ . '/db.php';

function logProgress($message) {
    if (php_sapi_name() === 'cli') {
        echo $message . "\n";
    } else {
        error_log($message);
    }
}

function ensureColumnExists($pdo, $tableName, $columnName, $columnDef) {
    try {
        $pdo->query("SELECT {$columnName} FROM {$tableName} LIMIT 1");
    } catch (PDOException $e) {
        logProgress("Adding {$columnName} column to {$tableName} table...");
        try {
            $pdo->exec("ALTER TABLE {$tableName} ADD COLUMN {$columnName} {$columnDef}");
        } catch (PDOException $ex) {
            logProgress("Failed to add {$columnName} to {$tableName}: " . $ex->getMessage());
        }
    }
}

function ensureIndex($pdo, $tableName, $indexName, $columnName) {
    try {
        $stmt = $pdo->prepare("
            SELECT INDEX_NAME 
            FROM INFORMATION_SCHEMA.STATISTICS 
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? 
            LIMIT 1
        ");
        $stmt->execute([$tableName, $indexName]);
        $row = $stmt->fetch();

        if (!$row) {
            logProgress("Creating index {$indexName} on {$tableName}({$columnName})...");
            $pdo->exec("CREATE INDEX {$indexName} ON {$tableName} ({$columnName})");
        }
    } catch (PDOException $e) {
        logProgress("Failed to ensure index {$indexName}: " . $e->getMessage());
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
                        // Ignore table/constraint existing errors
                    }
                }
            }
        }

        // Dynamically ensure missing columns on users table
        ensureColumnExists($pdo, 'users', 'last_token', 'VARCHAR(500) NULL');

        // Dynamically ensure missing columns on customers table
        ensureColumnExists($pdo, 'customers', 'customer_type', "ENUM('default', 'special') DEFAULT 'default'");
        ensureColumnExists($pdo, 'customers', 'referer_name', 'VARCHAR(255) NULL');
        ensureColumnExists($pdo, 'customers', 'referer_mobile', 'VARCHAR(20) NULL');
        ensureColumnExists($pdo, 'customers', 'nominee_id', 'INT NULL');
        ensureColumnExists($pdo, 'customers', 'nominee_name', 'VARCHAR(255) NULL');
        ensureColumnExists($pdo, 'customers', 'aadhaar_number', 'VARCHAR(20) NULL');
        ensureColumnExists($pdo, 'customers', 'is_deleted', 'TINYINT(1) DEFAULT 0');

        // Foreign key for nominee_id if not present
        try {
            $pdo->exec("ALTER TABLE customers ADD FOREIGN KEY (nominee_id) REFERENCES customers(id) ON DELETE SET NULL");
        } catch (PDOException $e) {}

        // Make mobile optional on customers
        try {
            $pdo->exec("ALTER TABLE customers MODIFY COLUMN mobile VARCHAR(20) NULL DEFAULT ''");
        } catch (PDOException $e) {}

        // Dynamically ensure missing columns on loans table
        ensureColumnExists($pdo, 'loans', 'disbursed_amount', 'DECIMAL(15, 2) NULL');
        ensureColumnExists($pdo, 'loans', 'disbursed_date', 'DATE NULL');
        ensureColumnExists($pdo, 'loans', 'document_charges', 'DECIMAL(15, 2) DEFAULT 0.00');
        ensureColumnExists($pdo, 'loans', 'agreement_emi', 'DECIMAL(15, 2) DEFAULT NULL AFTER emi_amount');
        ensureColumnExists($pdo, 'loans', 'excess_balance', 'DECIMAL(15, 2) DEFAULT 0.00');
        ensureColumnExists($pdo, 'loans', 'disbursement_status', "VARCHAR(50) DEFAULT 'pending'");
        ensureColumnExists($pdo, 'loans', 'is_deleted', 'TINYINT(1) DEFAULT 0');

        // Dynamically ensure missing columns on collections table
        ensureColumnExists($pdo, 'collections', 'document_charges', 'DECIMAL(15, 2) DEFAULT 0.00');
        ensureColumnExists($pdo, 'collections', 'amount_excess', 'DECIMAL(15, 2) DEFAULT 0.00');
        ensureColumnExists($pdo, 'collections', 'collection_group', 'VARCHAR(50) NULL');
        ensureColumnExists($pdo, 'collections', 'is_deleted', 'TINYINT(1) DEFAULT 0');

        // Dynamically ensure missing columns on emi_schedules table
        ensureColumnExists($pdo, 'emi_schedules', 'is_deleted', 'TINYINT(1) DEFAULT 0');

        // Dynamically create loan_disbursements table if it doesn't exist
        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS loan_disbursements (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    loan_id INT NOT NULL,
                    disbursed_date DATE NOT NULL,
                    disbursed_amount DECIMAL(15, 2) NOT NULL,
                    document_charges DECIMAL(15, 2) DEFAULT 0.00,
                    new_emi_amount DECIMAL(15, 2) NULL,
                    remaining_balance DECIMAL(15, 2) DEFAULT 0.00,
                    remarks TEXT NULL,
                    created_by INT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
                    FOREIGN KEY (created_by) REFERENCES users(id)
                )
            ");
        } catch (PDOException $e) {
            logProgress("Error creating loan_disbursements table: " . $e->getMessage());
        }

        // Migration: Populate initial loan_disbursements entries for existing disbursed loans
        try {
            $existingLoansStmt = $pdo->query("
                SELECT id, disbursed_amount, disbursed_date, document_charges, emi_amount, created_by 
                FROM loans 
                WHERE is_deleted = 0 
                  AND disbursed_amount IS NOT NULL 
                  AND disbursed_amount > 0 
                  AND id NOT IN (SELECT DISTINCT loan_id FROM loan_disbursements)
            ");
            $loansToMigrate = $existingLoansStmt->fetchAll();
            if (!empty($loansToMigrate)) {
                logProgress("Migrating " . count($loansToMigrate) . " existing loan disbursements into loan_disbursements log table...");
                $insLogStmt = $pdo->prepare("
                    INSERT INTO loan_disbursements (loan_id, disbursed_date, disbursed_amount, document_charges, new_emi_amount, remaining_balance, remarks, created_by)
                    VALUES (?, ?, ?, ?, ?, 0.00, 'Initial Disbursement', ?)
                ");
                $updStatusStmt = $pdo->prepare("UPDATE loans SET disbursement_status = 'fully_disbursed' WHERE id = ?");
                foreach ($loansToMigrate as $lToMigrate) {
                    $disbDate = !empty($lToMigrate['disbursed_date']) ? substr($lToMigrate['disbursed_date'], 0, 10) : date('Y-m-d');
                    $insLogStmt->execute([
                        $lToMigrate['id'],
                        $disbDate,
                        $lToMigrate['disbursed_amount'],
                        $lToMigrate['document_charges'] ?? 0.00,
                        $lToMigrate['emi_amount'] ?? 0.00,
                        $lToMigrate['created_by']
                    ]);
                    $updStatusStmt->execute([$lToMigrate['id']]);
                }
            }
        } catch (PDOException $e) {
            logProgress("Migration error for loan_disbursements: " . $e->getMessage());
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

        // Performance Indexes
        ensureIndex($pdo, 'customers', 'idx_cust_deleted', 'is_deleted');
        ensureIndex($pdo, 'customers', 'idx_cust_type', 'customer_type');
        ensureIndex($pdo, 'customers', 'idx_cust_name', 'name');
        ensureIndex($pdo, 'customers', 'idx_cust_mobile', 'mobile');

        ensureIndex($pdo, 'loans', 'idx_loans_deleted', 'is_deleted');
        ensureIndex($pdo, 'loans', 'idx_loans_type', 'loan_type');
        ensureIndex($pdo, 'loans', 'idx_loans_status', 'status');

        ensureIndex($pdo, 'emi_schedules', 'idx_emi_deleted', 'is_deleted');
        ensureIndex($pdo, 'emi_schedules', 'idx_emi_status', 'status');

        ensureIndex($pdo, 'collections', 'idx_coll_deleted', 'is_deleted');

        logProgress("Database tables verified/created successfully.");
    } catch (Exception $e) {
        logProgress("Critical database initialization error: " . $e->getMessage());
    }
}
