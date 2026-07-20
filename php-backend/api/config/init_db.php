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

        // Dynamically alter customers table to add customer_type if it doesn't exist
        try {
            $pdo->query("SELECT customer_type FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding customer_type column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN customer_type ENUM('default', 'special') DEFAULT 'default'");
        }

        // Dynamically alter customers table to add referer_name if it doesn't exist
        try {
            $pdo->query("SELECT referer_name FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding referer_name column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN referer_name VARCHAR(255) NULL");
        }

        // Dynamically alter customers table to add referer_mobile if it doesn't exist
        try {
            $pdo->query("SELECT referer_mobile FROM customers LIMIT 1");
        } catch (PDOException $e) {
            logProgress("Adding referer_mobile column to customers table...");
            $pdo->exec("ALTER TABLE customers ADD COLUMN referer_mobile VARCHAR(20) NULL");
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
            $adminHash = password_hash('admin123', PASSWORD_BCRYPT);
            $empHash = password_hash('employee123', PASSWORD_BCRYPT);

            $stmt = $pdo->prepare("INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)");
            
            $stmt->execute(['admin', $adminHash, 'Gokul Admin', 'admin']);
            $adminUserId = $pdo->lastInsertId();

            $stmt->execute(['employee', $empHash, 'Gokul Staff', 'employee']);
            $employeeUserId = $pdo->lastInsertId();

            // Seed 5 employee testing accounts (employee1 to employee5)
            for ($i = 1; $i <= 5; $i++) {
                $stmt->execute(["employee{$i}", $empHash, "Gokul Staff {$i}", 'employee']);
            }
            logProgress("Users created successfully.");
        } else {
            $stmt = $pdo->prepare("SELECT id FROM users WHERE username = ?");
            $stmt->execute(['admin']);
            $adminUserId = $stmt->fetchColumn();
            $stmt->execute(['employee']);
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

        // Seed Customers (10 entries)
        $stmt = $pdo->query("SELECT COUNT(*) FROM customers");
        if ($stmt->fetchColumn() == 0) {
            logProgress("Creating 10 sample customers...");
            $customersData = [
                ['GFCUST0001', 'Ramesh Kumar', '9876543210', '12, Anna Nagar, Chennai', 'CHQ10023, CHQ10024'],
                ['GFCUST0002', 'Suresh Babu', '9876543211', '45, Gandhipuram, Coimbatore', 'CHQ20091'],
                ['GFCUST0003', 'Meena Kumari', '9876543212', '9, KK Nagar, Madurai', ''],
                ['GFCUST0004', 'Vijay Anand', '9876543213', '78, Fort Road, Trichy', 'CHQ30045, CHQ30046, CHQ30047'],
                ['GFCUST0005', 'Anitha Raj', '9876543214', '32, VOC Street, Salem', 'CHQ40012'],
                ['GFCUST0006', 'Prakash Raj', '9876543215', '14, Netaji Road, Erode', ''],
                ['GFCUST0007', 'Divya Dharshini', '9876543216', '5, Raja Street, Tiruppur', 'CHQ50089'],
                ['GFCUST0008', 'Karthik Raja', '9876543217', '11, Big Bazar, Vellore', 'CHQ60034'],
                ['GFCUST0009', 'Saranya Devi', '9876543218', '22, Pillaiyar Kovil St, Nellai', ''],
                ['GFCUST0010', 'Manikandan S', '9876543219', '18, Railway Station Rd, Tanjore', 'CHQ70051']
            ];

            $stmt = $pdo->prepare("INSERT INTO customers (customer_code, name, mobile, address, check_numbers, created_by) VALUES (?, ?, ?, ?, ?, ?)");
            foreach ($customersData as $cust) {
                $stmt->execute([$cust[0], $cust[1], $cust[2], $cust[3], $cust[4], $adminUserId]);
            }
            logProgress("Customers created successfully.");

            // Seed active loans and EMI schedules
            logProgress("Creating sample loans and schedules...");
            $custIds = $pdo->query("SELECT id FROM customers ORDER BY id LIMIT 4")->fetchAll(PDO::FETCH_COLUMN);
            $startDates = ['2026-06-01', '2026-06-15', '2026-05-01', '2026-05-15'];

            $loansData = [
                ['customer_id' => $custIds[0], 'code' => 'W0001', 'amount' => 50000.00, 'emi' => 5000.00, 'type' => 'weekly', 'count' => 10, 'start' => $startDates[0]],
                ['customer_id' => $custIds[1], 'code' => 'W0002', 'amount' => 10000.00, 'emi' => 1000.00, 'type' => 'weekly', 'count' => 10, 'start' => $startDates[1]],
                ['customer_id' => $custIds[2], 'code' => 'M0001', 'amount' => 100000.00, 'emi' => 20000.00, 'type' => 'monthly', 'count' => 5, 'start' => $startDates[2]],
                ['customer_id' => $custIds[3], 'code' => 'M0002', 'amount' => 30000.00, 'emi' => 6000.00, 'type' => 'monthly', 'count' => 5, 'start' => $startDates[3]]
            ];

            $loanStmt = $pdo->prepare("
                INSERT INTO loans (customer_id, loan_code, loan_amount, emi_amount, loan_type, no_of_count, start_date, created_by) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $scheduleStmt = $pdo->prepare("
                INSERT INTO emi_schedules (loan_id, installment_number, due_date, amount_due, created_by) 
                VALUES (?, ?, ?, ?, ?)
            ");

            foreach ($loansData as $loan) {
                $loanStmt->execute([
                    $loan['customer_id'], $loan['code'], $loan['amount'], $loan['emi'], 
                    $loan['type'], $loan['count'], $loan['start'], $adminUserId
                ]);
                $loanId = $pdo->lastInsertId();

                // Generate schedule helper logic
                $schedules = generateScheduleForSeeding($loan['type'], $loan['start'], $loan['count'], $loan['emi']);
                foreach ($schedules as $s) {
                    $scheduleStmt->execute([
                        $loanId, $s['installment_number'], $s['due_date'], $s['amount_due'], $adminUserId
                    ]);
                }
            }
            logProgress("Loans and schedules seeded.");

            // Seed collections
            logProgress("Seeding collection transactions...");
            $schedules = $pdo->query("
                SELECT es.id, es.loan_id, es.amount_due, l.loan_type 
                FROM emi_schedules es 
                JOIN loans l ON es.loan_id = l.id 
                ORDER BY es.id
            ")->fetchAll();

            if (count($schedules) > 0) {
                $collStmt = $pdo->prepare("
                    INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $updScheduleStmt = $pdo->prepare("
                    UPDATE emi_schedules SET amount_paid = ?, status = ?, paid_date = ? WHERE id = ?
                ");

                // Ramesh Loan 1 Inst 1 - Cash
                $collStmt->execute([$schedules[0]['loan_id'], $schedules[0]['id'], 5000.00, 5000.00, 0.00, 'Cash', '2026-06-05', 'Collected full emi', $employeeUserId]);
                $updScheduleStmt->execute([5000.00, 'paid', '2026-06-05', $schedules[0]['id']]);

                // Ramesh Loan 1 Inst 2 - Split
                $collStmt->execute([$schedules[1]['loan_id'], $schedules[1]['id'], 5000.00, 2000.00, 3000.00, 'Split', '2026-06-12', 'Split collection cash+upi', $employeeUserId]);
                $updScheduleStmt->execute([5000.00, 'paid', '2026-06-12', $schedules[1]['id']]);

                // Ramesh Loan 1 Inst 3 - Partially Paid
                $collStmt->execute([$schedules[2]['loan_id'], $schedules[2]['id'], 3000.00, 0.00, 3000.00, 'UPI', '2026-06-19', 'Partial collection online', $employeeUserId]);
                $updScheduleStmt->execute([3000.00, 'partially_paid', '2026-06-19', $schedules[2]['id']]);

                // Meena Monthly Inst 1
                $monthlyIndex = -1;
                foreach ($schedules as $idx => $s) {
                    if ($s['loan_type'] === 'monthly') {
                        $monthlyIndex = $idx;
                        break;
                    }
                }
                if ($monthlyIndex !== -1) {
                    $row = $schedules[$monthlyIndex];
                    $collStmt->execute([$row['loan_id'], $row['id'], 20000.00, 0.00, 20000.00, 'UPI', '2026-05-25', 'Monthly collection through gpay', $employeeUserId]);
                    $updScheduleStmt->execute([20000.00, 'paid', '2026-05-25', $row['id']]);
                }
            }
            logProgress("Collection transactions seeded.");
        } else {
            logProgress("Customers already exist. Skipping seed data.");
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

        logProgress("Database tables verified/created successfully.");
    } catch (Exception $e) {
        logProgress("Critical database initialization error: " . $e->getMessage());
    }
}

function generateScheduleForSeeding($type, $startDateStr, $count, $emi) {
    $schedule = [];
    $current = new DateTime($startDateStr);
    
    if ($type === 'weekly') {
        // next Monday
        while ($current->format('N') != 1) {
            $current->modify('+1 day');
        }
        for ($i = 1; $i <= $count; $i++) {
            $schedule[] = [
                'installment_number' => $i,
                'due_date' => $current->format('Y-m-d'),
                'amount_due' => $emi
            ];
            $current->modify('+7 days');
        }
    } else {
        $year = (int)$current->format('Y');
        $month = (int)$current->format('n');
        
        if ((int)$current->format('j') > 25) {
            $month++;
        }
        
        for ($i = 1; $i <= $count; $i++) {
            $effectiveMonth = $month;
            $effectiveYear = $year + (int)(($effectiveMonth - 1) / 12);
            $effectiveMonth = (($effectiveMonth - 1) % 12) + 1;

            // Find 4th Monday of this month
            $countMondays = 0;
            $date = new DateTime("$effectiveYear-$effectiveMonth-01");
            $dueDate = null;
            
            while ((int)$date->format('n') === $effectiveMonth) {
                if ($date->format('N') == 1) {
                    $countMondays++;
                    if ($countMondays === 4) {
                        $dueDate = clone $date;
                        break;
                    }
                }
                $date->modify('+1 day');
            }
            if (!$dueDate) {
                $dueDate = new DateTime("$effectiveYear-$effectiveMonth-25");
            }
            $schedule[] = [
                'installment_number' => $i,
                'due_date' => $dueDate->format('Y-m-d'),
                'amount_due' => $emi
            ];
            $month++;
        }
    }
    return $schedule;
}
