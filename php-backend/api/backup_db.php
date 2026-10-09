<?php
// Prevent execution from the web if it is running as a cron job, or secure it with a token!
require_once __DIR__ . '/config/db.php';

// Check if running from CLI or if a valid token is provided
$isCli = (php_sapi_name() === 'cli');
// Set BACKUP_TOKEN in .env to override the built-in token (recommended).
$secretToken = !empty($_ENV['BACKUP_TOKEN']) ? $_ENV['BACKUP_TOKEN'] : 'GokulamBackupSecretKey2026';

if (!$isCli && (!isset($_GET['token']) || !hash_equals($secretToken, (string)$_GET['token']))) {
    http_response_code(403);
    header('Content-Type: application/json');
    echo json_encode(["error" => "Unauthorized access."]);
    exit(1);
}

try {
    $pdo = getDbConnection();
    
    // Create backups directory if not exists
    $backupDir = __DIR__ . '/backups';
    if (!file_exists($backupDir)) {
        mkdir($backupDir, 0755, true);
        
        // Write .htaccess to protect backup folder from direct web access
        file_put_contents($backupDir . '/.htaccess', "Deny from all\n");
    }
    
    $tables = [];
    $result = $pdo->query("SHOW TABLES");
    while ($row = $result->fetch(PDO::FETCH_NUM)) {
        $tables[] = $row[0];
    }
    
    $sqlDump = "-- Gokulam Finance Database Backup\n";
    $sqlDump .= "-- Generated: " . date('Y-m-d H:i:s') . "\n\n";
    $sqlDump .= "SET FOREIGN_KEY_CHECKS=0;\n\n";
    
    foreach ($tables as $table) {
        // Get create table syntax
        $stmt = $pdo->query("SHOW CREATE TABLE `$table`");
        $row = $stmt->fetch();
        $sqlDump .= "\n\n" . $row['Create Table'] . ";\n\n";
        
        // Get rows
        $stmt = $pdo->query("SELECT * FROM `$table`");
        while ($data = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $keys = array_map(function($key) { return "`$key`"; }, array_keys($data));
            $values = array_map(function($val) use ($pdo) {
                if ($val === null) return 'NULL';
                return $pdo->quote($val);
            }, array_values($data));
            
            $sqlDump .= "INSERT INTO `$table` (" . implode(', ', $keys) . ") VALUES (" . implode(', ', $values) . ");\n";
        }
    }
    
    $sqlDump .= "\n\nSET FOREIGN_KEY_CHECKS=1;\n";
    
    // Save backup file
    $dateStr = date('Y-m-d_H-i-s');
    $fileName = "db_backup_{$dateStr}.sql";
    $filePath = $backupDir . '/' . $fileName;
    
    file_put_contents($filePath, $sqlDump);
    
    // Gzip the backup file if zlib extension is available
    if (extension_loaded('zlib')) {
        $gzFilePath = $filePath . '.gz';
        $fp = gzopen($gzFilePath, 'w9');
        gzwrite($fp, $sqlDump);
        gzclose($fp);
        
        // Remove raw .sql file, keep only compressed .gz file
        unlink($filePath);
        $fileName = $fileName . '.gz';
        $filePath = $gzFilePath;
    }
    
    // Delete backups older than 10 days
    $maxRetentionDays = 10;
    $files = glob($backupDir . '/db_backup_*');
    $now = time();
    foreach ($files as $file) {
        if (is_file($file)) {
            if ($now - filemtime($file) >= 60 * 60 * 24 * $maxRetentionDays) {
                unlink($file);
            }
        }
    }
    
    header('Content-Type: application/json');
    echo json_encode([
        "success" => true,
        "message" => "Database backup created successfully.",
        "file" => $fileName
    ]);
    
} catch (Exception $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        "success" => false,
        "error" => $e->getMessage()
    ]);
}
