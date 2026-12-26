-- Migration: 20261226_185500_add_chit_recycle_bin_columns.sql
-- Purpose: Add Recycle Bin archive & completion tracking columns on loans
--          so completed or admin-archived chits are preserved without losing
--          customer, installment, payment, or disbursement history.
-- Safe to run more than once (idempotent via INFORMATION_SCHEMA checks).

DROP PROCEDURE IF EXISTS add_loan_col_if_missing;

DELIMITER $$
CREATE PROCEDURE add_loan_col_if_missing(
    IN p_col VARCHAR(64),
    IN p_def VARCHAR(255)
)
BEGIN
    DECLARE col_count INT DEFAULT 0;
    SELECT COUNT(*) INTO col_count
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'loans'
      AND COLUMN_NAME = p_col;

    IF col_count = 0 THEN
        SET @ddl = CONCAT('ALTER TABLE loans ADD COLUMN ', p_col, ' ', p_def);
        PREPARE stmt FROM @ddl;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END$$
DELIMITER ;

CALL add_loan_col_if_missing('completed_at', 'DATETIME NULL AFTER status');
CALL add_loan_col_if_missing('is_recycled', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER is_deleted');
CALL add_loan_col_if_missing('recycled_at', 'DATETIME NULL AFTER is_recycled');
CALL add_loan_col_if_missing('recycled_by', 'INT NULL AFTER recycled_at');
CALL add_loan_col_if_missing('recycle_reason', 'VARCHAR(50) NULL AFTER recycled_by');
CALL add_loan_col_if_missing('original_status', 'VARCHAR(50) NULL AFTER recycle_reason');

DROP PROCEDURE IF EXISTS add_loan_col_if_missing;

-- Add index on (is_recycled, recycled_at) if missing
DROP PROCEDURE IF EXISTS add_loan_idx_if_missing;

DELIMITER $$
CREATE PROCEDURE add_loan_idx_if_missing(
    IN p_index VARCHAR(64),
    IN p_cols VARCHAR(255)
)
BEGIN
    DECLARE idx_count INT DEFAULT 0;
    SELECT COUNT(*) INTO idx_count
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'loans'
      AND INDEX_NAME = p_index;

    IF idx_count = 0 THEN
        SET @ddl = CONCAT('CREATE INDEX ', p_index, ' ON loans (', p_cols, ')');
        PREPARE stmt FROM @ddl;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END$$
DELIMITER ;

CALL add_loan_idx_if_missing('idx_loans_recycled', 'is_recycled, recycled_at');

DROP PROCEDURE IF EXISTS add_loan_idx_if_missing;
