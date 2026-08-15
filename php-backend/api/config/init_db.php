<?php
require_once __DIR__ . '/db.php';

function logProgress($message) {
    if (php_sapi_name() === 'cli') {
        echo $message . "\n";
    } else {
        error_log($message);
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

        // Read schema.sql from current directory
        $schemaPath = dirname(__DIR__) . '/schema.sql';
        if (!file_exists($schemaPath)) {
            $schemaPath = dirname(dirname(dirname(__DIR__))) . '/backend/src/schema.sql';
        }

        if (file_exists($schemaPath)) {
            $rawSql = file_get_contents($schemaPath);
            // Strip comments and execute SQL
            $sqlContent = preg_replace('/--.*$/m', '', $rawSql);
            $statements = array_filter(array_map('trim', explode(';', $sqlContent)));
            foreach ($statements as $stmt) {
                if (!empty($stmt)) {
                    $pdo->exec($stmt);
                }
            }
        }

        // Dynamically alter users table to add last_token if it doesn't exist
        try {
            $pdo->query("SELECT last_token FROM users LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding last_token column to users table...");
            $pdo->exec("ALTER TABLE users ADD COLUMN last_token VARCHAR(500) NULL");
        }

        // Dynamically alter loans table to add disbursed_amount and disbursed_date if they don't exist
        try {
            $pdo->query("SELECT disbursed_amount FROM loans LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding disbursed_amount and disbursed_date columns to loans table...");
            $pdo->exec("ALTER TABLE loans ADD COLUMN disbursed_amount DECIMAL(15, 2) NULL, ADD COLUMN disbursed_date DATE NULL");
        }

        // Dynamically alter loans table to add document_charges if it doesn't exist
        try {
            $pdo->query("SELECT document_charges FROM loans LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding document_charges column to loans table...");
            $pdo->exec("ALTER TABLE loans ADD COLUMN document_charges DECIMAL(15, 2) DEFAULT 0.00");
        }

        // Dynamically alter loans table to add agreement_emi if it doesn't exist
        try {
            $pdo->query("SELECT agreement_emi FROM loans LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding agreement_emi column to loans table...");
            $pdo->exec("ALTER TABLE loans ADD COLUMN agreement_emi DECIMAL(15, 2) DEFAULT NULL AFTER emi_amount");
            $pdo->exec("UPDATE loans SET agreement_emi = emi_amount WHERE agreement_emi IS NULL");
        }

        // Dynamically alter customers table to add customer_type if it doesn't exist
        try {
            $pdo->query("SELECT customer_type FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding customer_type column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN customer_type ENUM('default', 'special') DEFAULT 'default'");
        }

        // Dynamically alter collections table to add document_charges if it doesn't exist
        try {
            $pdo->query("SELECT document_charges FROM collections LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding document_charges column to collections table...");
            $pdo->exec("ALTER TABLE collections ADD COLUMN document_charges DECIMAL(15, 2) DEFAULT 0.00");
        }

        // Dynamically alter customers table to add referer_name if it doesn't exist
        try {
            $pdo->query("SELECT referer_name FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding referer_name column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN referer_name VARCHAR(255) NULL");
        }

        // Dynamically alter customers table to make mobile column optional
        try {
            $pdo->exec("ALTER TABLE customers MODIFY COLUMN mobile VARCHAR(20) NULL DEFAULT ''");
        } catch (PDOException $e) {
            // Ignore if already optional or unsupported dialect
        }

        // Dynamically alter customers table to add referer_mobile if it doesn't exist
        try {
            $pdo->query("SELECT referer_mobile FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding referer_mobile column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN referer_mobile VARCHAR(20) NULL");
        }

        // Dynamically alter customers table to add nominee_id if it doesn't exist
        try {
            $pdo->query("SELECT nominee_id FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding nominee_id column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN nominee_id INT NULL");
            $pdo->exec("ALTER TABLE customers ADD FOREIGN KEY (nominee_id) REFERENCES customers(id) ON DELETE SET NULL");
        }

        // Dynamically alter customers table to add nominee_name if it doesn't exist
        try {
            $pdo->query("SELECT nominee_name FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding nominee_name column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN nominee_name VARCHAR(255) NULL");
        }

        // Dynamically alter customers table to add aadhaar_number if it doesn't exist
        try {
            $pdo->query("SELECT aadhaar_number FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding aadhaar_number column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN aadhaar_number VARCHAR(20) NULL");
        }

        // Dynamically alter loans table to add excess_balance if it doesn't exist
        try {
            $pdo->query("SELECT excess_balance FROM loans LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding excess_balance column to loans table...");
            $pdo->exec("ALTER TABLE loans ADD COLUMN excess_balance DECIMAL(15, 2) DEFAULT 0.00");
        }

        // Dynamically alter collections table to add amount_excess if it doesn't exist
        try {
            $pdo->query("SELECT amount_excess FROM collections LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding amount_excess column to collections table...");
            $pdo->exec("ALTER TABLE collections ADD COLUMN amount_excess DECIMAL(15, 2) DEFAULT 0.00");
        }

        // Dynamically alter collections table to add collection_group if it doesn't exist
        try {
            $pdo->query("SELECT collection_group FROM collections LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding collection_group column to collections table...");
            $pdo->exec("ALTER TABLE collections ADD COLUMN collection_group VARCHAR(50) NULL");
        }

        // Dynamically create loan_disbursements table if it doesn't exist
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

        // Dynamically alter loans table to add disbursement_status column if it doesn't exist
        try {
            $pdo->query("SELECT disbursement_status FROM loans LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding disbursement_status column to loans table...");
            $pdo->exec("ALTER TABLE loans ADD COLUMN disbursement_status VARCHAR(50) DEFAULT 'pending'");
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

        // Dynamically alter tables to add is_deleted if they don't exist
        $tablesToAlter = ['customers', 'loans', 'collections', 'emi_schedules'];
        foreach ($tablesToAlter as $table) {
            try {
                $pdo->query("SELECT is_deleted FROM {$table} LIMIT 1");
            } catch (PDOException $e) {
                logProgress("Adding is_deleted column to {$table} table...");
                $pdo->exec("ALTER TABLE {$table} ADD COLUMN is_deleted TINYINT(1) DEFAULT 0");
            }
        }

        // Seeding database
        logProgress("Seeding database...");

        // Seed Users
        $stmt = $pdo->query("SELECT COUNT(*) FROM users");
        $userCount = $stmt->fetchColumn();
        $adminUserId = null;
        $employeeUserId = null;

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

            $stmt = $pdo->prepare("INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)");
            
            $stmt->execute([$adminUser, $adminHash, $adminName, 'admin']);
            $adminUserId = $pdo->lastInsertId();

            $stmt->execute(["{$memberPrefix}1", $memberHash, "{$memberNamePrefix} 1", 'member']);
            $employeeUserId = $pdo->lastInsertId();

            // Seed more member accounts for dev only (member2 to member4)
            if ($isDevDb) {
                for ($i = 2; $i <= 4; $i++) {
                    $stmt->execute(["{$memberPrefix}{$i}", $memberHash, "{$memberNamePrefix} {$i}", 'member']);
                }
            }
            logProgress("Users created successfully.");
        } else {
            $isDevDb = (isset($_ENV['DB_NAME']) && strpos($_ENV['DB_NAME'], 'dev') !== false);
            $adminUser = $isDevDb ? 'admin' : 'gokulfin';
            $member1User = $isDevDb ? 'member1' : 'gokulmember1';

            $stmt = $pdo->prepare("SELECT id FROM users WHERE username = ?");
            $stmt->execute([$adminUser]);
            $adminUserId = $stmt->fetchColumn();
            $stmt->execute([$member1User]);
            $employeeUserId = $stmt->fetchColumn();
            
            if (!$adminUserId) {
                $adminUserId = $pdo->query("SELECT id FROM users LIMIT 1")->fetchColumn();
            }
            if (!$employeeUserId) {
                $employeeUserId = $pdo->query("SELECT id FROM users LIMIT 1")->fetchColumn();
            }
        }

        // Seed Loan Settings
        $stmt = $pdo->query("SELECT COUNT(*) FROM loan_settings");
        if ($stmt->fetchColumn() == 0) {
            logProgress("Creating default loan settings...");
            $stmt = $pdo->prepare("
                INSERT INTO loan_settings 
                (weekly_collection_day, monthly_collection_type, monthly_collection_day_week_number, monthly_collection_day_of_week, monthly_collection_date_number, updated_by) 
                VALUES (?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([1, 'day_of_week', 4, 1, 4, $adminUserId]);
            logProgress("Loan settings created successfully.");
        }

        // Verify and generate Performance Indexes
        logProgress("Verifying performance indexes...");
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

        // Perform Introducer to Nominee Migration
        try {
            $stmt = $pdo->query("SELECT id, customer_code, name, mobile, referer_name, referer_mobile, nominee_id 
                                 FROM customers 
                                 WHERE is_deleted = 0 AND (referer_name IS NOT NULL AND referer_name != '')");
            $customersWithReferer = $stmt->fetchAll(PDO::FETCH_ASSOC);

            if (count($customersWithReferer) > 0) {
                logProgress("Found " . count($customersWithReferer) . " customers with introducer info. Running migration...");
                
                $checkMobileStmt = $pdo->prepare("SELECT id FROM customers WHERE mobile = ? AND is_deleted = 0 LIMIT 1");
                $checkNameStmt = $pdo->prepare("SELECT id FROM customers WHERE name = ? AND is_deleted = 0 LIMIT 1");
                $lastCustStmt = $pdo->query("SELECT id FROM customers ORDER BY id DESC LIMIT 1");
                $insertCustStmt = $pdo->prepare("INSERT INTO customers (customer_code, name, mobile, address, check_numbers, customer_type, created_by) 
                                                  VALUES (?, ?, ?, ?, ?, ?, ?)");
                $updateCustStmt = $pdo->prepare("UPDATE customers SET nominee_id = ?, referer_name = NULL, referer_mobile = NULL WHERE id = ?");

                foreach ($customersWithReferer as $cust) {
                    $refName = trim($cust['referer_name'] ?? '');
                    $refMobile = trim($cust['referer_mobile'] ?? '');

                    if (empty($refName)) {
                        continue;
                    }

                    $nomineeId = null;

                    if (!empty($refMobile)) {
                        $checkMobileStmt->execute([$refMobile]);
                        $nomineeId = $checkMobileStmt->fetchColumn();
                    }

                    if (!$nomineeId) {
                        $checkNameStmt->execute([$refName]);
                        $nomineeId = $checkNameStmt->fetchColumn();
                    }

                    if (!$nomineeId) {
                        $lastCustStmt->execute();
                        $lastId = $lastCustStmt->fetchColumn();
                        $nextId = $lastId ? $lastId + 1 : 1;
                        $customer_code = "GFCUST" . str_pad($nextId, 4, "0", STR_PAD_LEFT);
                        $placeholderMobile = !empty($refMobile) ? $refMobile : "0000000000";

                        $insertCustStmt->execute([
                            $customer_code, 
                            $refName, 
                            $placeholderMobile, 
                            'Created automatically from Introducer details', 
                            null, 
                            'default', 
                            null
                        ]);
                        $nomineeId = $pdo->lastInsertId();
                    }

                    $updateCustStmt->execute([$nomineeId, $cust['id']]);
                }
                logProgress("Introducer to Nominee migration completed successfully!");
            }
        } catch (PDOException $migErr) {
            logProgress("Introducer migration failed: " . $migErr->getMessage());
        }

        logProgress("Database tables verified/created successfully.");
    } catch (Exception $e) {
        logProgress("Critical database initialization error: " . $e->getMessage());
    }
}

