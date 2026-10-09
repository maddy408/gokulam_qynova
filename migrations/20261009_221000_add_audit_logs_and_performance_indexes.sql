-- Migration: 20261009_221000_add_audit_logs_and_performance_indexes.sql
-- Purpose: Add audit_logs table, soft delete column to loan_disbursements, and performance indexes

-- 1. Create audit_logs table if not exists
CREATE TABLE IF NOT EXISTS audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    action_type VARCHAR(100) NOT NULL,
    action_date TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    user_id INT NULL,
    details TEXT DEFAULT NULL,
    INDEX idx_audit_user (user_id),
    INDEX idx_audit_action_type (action_type),
    INDEX idx_audit_date (action_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Add is_deleted column to loan_disbursements if not exists (soft delete)
ALTER TABLE loan_disbursements ADD COLUMN IF NOT EXISTS is_deleted TINYINT(1) DEFAULT 0;

-- 3. Add performance indexes to collections
CREATE INDEX IF NOT EXISTS idx_coll_payment_date ON collections (payment_date);
CREATE INDEX IF NOT EXISTS idx_coll_group ON collections (collection_group);
CREATE INDEX IF NOT EXISTS idx_coll_loan_del ON collections (loan_id, is_deleted);

-- 4. Add performance indexes to emi_schedules
CREATE INDEX IF NOT EXISTS idx_emi_due_date ON emi_schedules (due_date);
CREATE INDEX IF NOT EXISTS idx_emi_loan_del ON emi_schedules (loan_id, is_deleted);

-- 5. Add performance index to loans
CREATE INDEX IF NOT EXISTS idx_loans_cust_del ON loans (customer_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_disb_loan_del ON loan_disbursements (loan_id, is_deleted);
