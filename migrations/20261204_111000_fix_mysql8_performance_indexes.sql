-- Migration: 20261204_111000_fix_mysql8_performance_indexes.sql
-- Purpose: Idempotently create all performance indexes in MySQL 8.0+ (and MariaDB)
--          since CREATE INDEX IF NOT EXISTS is not supported on MySQL 8.0.

DROP PROCEDURE IF EXISTS add_index_if_missing;

DELIMITER $$
CREATE PROCEDURE add_index_if_missing(
    IN p_table VARCHAR(64),
    IN p_index VARCHAR(64),
    IN p_cols  VARCHAR(255)
)
BEGIN
    DECLARE idx_count INT DEFAULT 0;
    SELECT COUNT(*) INTO idx_count
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = p_table
      AND INDEX_NAME = p_index;

    IF idx_count = 0 THEN
        SET @ddl = CONCAT('CREATE INDEX ', p_index, ' ON ', p_table, ' (', p_cols, ')');
        PREPARE stmt FROM @ddl;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END$$
DELIMITER ;

-- Customers indexes
CALL add_index_if_missing('customers', 'idx_cust_deleted', 'is_deleted');
CALL add_index_if_missing('customers', 'idx_cust_type', 'customer_type');
CALL add_index_if_missing('customers', 'idx_cust_name', 'name(100)');
CALL add_index_if_missing('customers', 'idx_cust_mobile', 'mobile');
CALL add_index_if_missing('customers', 'idx_cust_nominee_name', 'nominee_name(100)');

-- Loans indexes
CALL add_index_if_missing('loans', 'idx_loans_deleted', 'is_deleted');
CALL add_index_if_missing('loans', 'idx_loans_type', 'loan_type');
CALL add_index_if_missing('loans', 'idx_loans_status', 'status');
CALL add_index_if_missing('loans', 'idx_loans_cust_del', 'customer_id, is_deleted');
CALL add_index_if_missing('loans', 'idx_loans_del_status', 'is_deleted, status');

-- EMI schedules indexes
CALL add_index_if_missing('emi_schedules', 'idx_emi_deleted', 'is_deleted');
CALL add_index_if_missing('emi_schedules', 'idx_emi_status', 'status');
CALL add_index_if_missing('emi_schedules', 'idx_emi_due_date', 'due_date');
CALL add_index_if_missing('emi_schedules', 'idx_emi_loan_del', 'loan_id, is_deleted');
CALL add_index_if_missing('emi_schedules', 'idx_emi_del_status_due', 'is_deleted, status, due_date');

-- Collections indexes
CALL add_index_if_missing('collections', 'idx_coll_deleted', 'is_deleted');
CALL add_index_if_missing('collections', 'idx_coll_payment_date', 'payment_date');
CALL add_index_if_missing('collections', 'idx_coll_group', 'collection_group');
CALL add_index_if_missing('collections', 'idx_coll_loan_del', 'loan_id, is_deleted');
CALL add_index_if_missing('collections', 'idx_coll_cancelled', 'is_deleted, cancelled_at');
CALL add_index_if_missing('collections', 'idx_coll_del_date', 'is_deleted, payment_date');

-- Loan disbursements indexes
CALL add_index_if_missing('loan_disbursements', 'idx_disb_loan_del', 'loan_id, is_deleted');

DROP PROCEDURE IF EXISTS add_index_if_missing;
