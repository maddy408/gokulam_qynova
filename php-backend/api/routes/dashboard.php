<?php
require_once __DIR__ . '/../config/db.php';

function handleGetDashboardStats() {
    getAuthPayload();
    $pdo = getDbConnection();
    try {
        // 1. Query collections sum (count actual external money received only once; exclude internal Excess Balance applications)
        $stmt = $pdo->query("
            SELECT l.loan_type, SUM(GREATEST(c.amount_received - IFNULL(c.amount_excess, 0), 0)) as collected 
            FROM collections c 
            JOIN loans l ON c.loan_id = l.id 
            WHERE c.is_deleted = 0 AND l.is_deleted = 0
            GROUP BY l.loan_type
        ");
        $collectionsRows = $stmt->fetchAll();

        // 2. Query pending sum
        $stmt = $pdo->query("
            SELECT l.loan_type, SUM(es.amount_due - es.amount_paid) as pending 
            FROM emi_schedules es 
            JOIN loans l ON es.loan_id = l.id 
            WHERE es.is_deleted = 0 AND l.is_deleted = 0 AND es.status != 'paid' 
            GROUP BY l.loan_type
        ");
        $pendingRows = $stmt->fetchAll();

        // 3. Query disbursed sum
        $stmt = $pdo->query("
            SELECT loan_type, SUM(disbursed_amount) as disbursed 
            FROM loans 
            WHERE is_deleted = 0 AND disbursed_amount IS NOT NULL AND disbursed_amount > 0 
            GROUP BY loan_type
        ");
        $disbursedRows = $stmt->fetchAll();

        // 4. Construct stats structure
        $stats = [
            "weekly" => ["collected" => 0.0, "pending" => 0.0, "disbursed" => 0.0],
            "monthly" => ["collected" => 0.0, "pending" => 0.0, "disbursed" => 0.0],
            "total" => ["collected" => 0.0, "pending" => 0.0, "disbursed" => 0.0]
        ];

        foreach ($collectionsRows as $row) {
            $type = $row['loan_type'];
            if (isset($stats[$type])) {
                $stats[$type]['collected'] = (float)$row['collected'];
            }
        }

        foreach ($pendingRows as $row) {
            $type = $row['loan_type'];
            if (isset($stats[$type])) {
                $stats[$type]['pending'] = (float)$row['pending'];
            }
        }

        foreach ($disbursedRows as $row) {
            $type = $row['loan_type'];
            if (isset($stats[$type])) {
                $stats[$type]['disbursed'] = (float)$row['disbursed'];
            }
        }

        // Calculate totals
        $stats['total']['collected'] = $stats['weekly']['collected'] + $stats['monthly']['collected'];
        $stats['total']['pending'] = $stats['weekly']['pending'] + $stats['monthly']['pending'];
        $stats['total']['disbursed'] = $stats['weekly']['disbursed'] + $stats['monthly']['disbursed'];

        echo json_encode($stats);
    } catch (PDOException $e) {
        sendDbError($e);
    }
}
