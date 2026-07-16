<?php
function logActivity($pdo, $userId, $actionType, $description) {
    try {
        $stmt = $pdo->prepare("INSERT INTO audit_logs (user_id, action_type, details) VALUES (?, ?, ?)");
        $stmt->execute([$userId, $actionType, $description]);
    } catch (PDOException $e) {
        error_log("Audit log failed: " . $e->getMessage());
    }
}
