-- Migration: 20261204_151500_add_idempotency_keys.sql
-- Purpose: Add idempotency_keys table to prevent duplicate financial mutations
--          on network retries or offline sync replay.
-- Safe to run more than once (IF NOT EXISTS). Does not alter or delete any existing data.

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    idempotency_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    method VARCHAR(10) NOT NULL,
    endpoint VARCHAR(120) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    status ENUM('processing', 'completed') NOT NULL DEFAULT 'processing',
    response_code INT NULL,
    response_body MEDIUMTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_idempotency (user_id, idempotency_key),
    INDEX idx_idem_created (created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ensure case-sensitive collation even if the table was created before this update
ALTER TABLE idempotency_keys
    MODIFY COLUMN idempotency_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;
