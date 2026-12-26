-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'employee',
    last_token VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP
);

-- 2. Loan Settings Table
CREATE TABLE IF NOT EXISTS loan_settings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    weekly_collection_day INT DEFAULT 1, -- 0 = Sunday, 1 = Monday, etc.
    monthly_collection_type ENUM('day_of_week', 'date_of_month') DEFAULT 'day_of_week',
    monthly_collection_day_week_number INT DEFAULT 4, -- 4 = 4th Monday
    monthly_collection_day_of_week INT DEFAULT 1,
    monthly_collection_date_number INT DEFAULT 4,
    updated_by INT NULL,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- 3. Customers Table
CREATE TABLE IF NOT EXISTS customers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    mobile VARCHAR(20) NULL DEFAULT '',
    address TEXT,
    check_numbers TEXT,
    customer_type ENUM('normal', 'special', 'default') DEFAULT 'normal',
    referer_name VARCHAR(255) NULL,
    referer_mobile VARCHAR(20) NULL,
    nominee_id INT NULL,
    nominee_name VARCHAR(255) NULL,
    aadhaar_number VARCHAR(20) NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    created_by INT NULL,
    updated_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (updated_by) REFERENCES users(id),
    FOREIGN KEY (nominee_id) REFERENCES customers(id) ON DELETE SET NULL
);

-- 4. Loans Table
CREATE TABLE IF NOT EXISTS loans (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    loan_code VARCHAR(50) UNIQUE NOT NULL,
    loan_amount DECIMAL(15, 2) NOT NULL,
    emi_amount DECIMAL(15, 2) NOT NULL,
    agreement_emi DECIMAL(15, 2) DEFAULT NULL,
    loan_type ENUM('weekly', 'monthly') NOT NULL,
    no_of_count INT NOT NULL,
    start_date DATE NOT NULL,
    status ENUM('active', 'completed', 'foreclosed') DEFAULT 'active',
    completed_at DATETIME NULL,
    disbursed_amount DECIMAL(15, 2) DEFAULT NULL,
    disbursed_date DATE DEFAULT NULL,
    document_charges DECIMAL(15, 2) DEFAULT 0.00,
    excess_balance DECIMAL(15, 2) DEFAULT 0.00,
    disbursement_status VARCHAR(50) DEFAULT 'pending',
    chit_card_brought TINYINT(1) DEFAULT 0,
    chit_card_brought_at DATETIME NULL,
    chit_card_brought_by INT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    is_recycled TINYINT(1) NOT NULL DEFAULT 0,
    recycled_at DATETIME NULL,
    recycled_by INT NULL,
    recycle_reason VARCHAR(50) NULL,
    original_status VARCHAR(50) NULL,
    created_by INT NULL,
    updated_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- 5. Loan EMI Schedule (Installments) Table
CREATE TABLE IF NOT EXISTS emi_schedules (
    id INT AUTO_INCREMENT PRIMARY KEY,
    loan_id INT NOT NULL,
    installment_number INT NOT NULL,
    due_date DATE NOT NULL,
    amount_due DECIMAL(15, 2) NOT NULL,
    amount_paid DECIMAL(15, 2) DEFAULT 0.00,
    status ENUM('pending', 'paid', 'partially_paid') DEFAULT 'pending',
    paid_date DATE NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    created_by INT NULL,
    updated_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- 6. Collections Table
CREATE TABLE IF NOT EXISTS collections (
    id INT AUTO_INCREMENT PRIMARY KEY,
    loan_id INT NOT NULL,
    emi_schedule_id INT NOT NULL,
    amount_received DECIMAL(15, 2) NOT NULL,
    amount_cash DECIMAL(15, 2) DEFAULT 0.00,
    amount_upi DECIMAL(15, 2) DEFAULT 0.00,
    amount_excess DECIMAL(15, 2) DEFAULT 0.00,
    document_charges DECIMAL(15, 2) DEFAULT 0.00,
    payment_mode VARCHAR(50) NOT NULL DEFAULT 'Cash',
    payment_date DATE NOT NULL,
    remarks TEXT,
    collection_group VARCHAR(50) NULL,
    paid_by_nominee_id INT NULL,
    paid_by_nominee_name VARCHAR(255) NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    cancelled_at DATETIME NULL,
    cancelled_by INT NULL,
    cancel_reason VARCHAR(500) NULL,
    restored_at DATETIME NULL,
    restored_by INT NULL,
    created_by INT NULL,
    updated_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (loan_id) REFERENCES loans(id),
    FOREIGN KEY (emi_schedule_id) REFERENCES emi_schedules(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- 7. Disbursement Settings Table
CREATE TABLE IF NOT EXISTS disbursement_settings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    loan_type ENUM('weekly', 'monthly') NOT NULL,
    min_count INT NOT NULL,
    disburse_amount DECIMAL(15, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_type_count (loan_type, min_count)
);

-- 8. Loan Disbursements Table (Multiple / Partial Disbursement Log)
CREATE TABLE IF NOT EXISTS loan_disbursements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    loan_id INT NOT NULL,
    disbursed_date DATE NOT NULL,
    disbursed_amount DECIMAL(15, 2) NOT NULL,
    document_charges DECIMAL(15, 2) DEFAULT 0.00,
    new_emi_amount DECIMAL(15, 2) NULL,
    remaining_balance DECIMAL(15, 2) DEFAULT 0.00,
    remarks TEXT NULL,
    is_deleted TINYINT(1) DEFAULT 0,
    created_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id)
);

-- 9. Audit Logs Table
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

-- 10. Idempotency Keys Table (Offline Sync & Retry Safety)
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

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_cust_deleted ON customers (is_deleted);
CREATE INDEX IF NOT EXISTS idx_cust_type ON customers (customer_type);
CREATE INDEX IF NOT EXISTS idx_cust_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_cust_mobile ON customers (mobile);
CREATE INDEX IF NOT EXISTS idx_cust_nominee_name ON customers (nominee_name(100));

CREATE INDEX IF NOT EXISTS idx_loans_deleted ON loans (is_deleted);
CREATE INDEX IF NOT EXISTS idx_loans_type ON loans (loan_type);
CREATE INDEX IF NOT EXISTS idx_loans_status ON loans (status);
CREATE INDEX IF NOT EXISTS idx_loans_cust_del ON loans (customer_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_loans_del_status ON loans (is_deleted, status);

CREATE INDEX IF NOT EXISTS idx_emi_deleted ON emi_schedules (is_deleted);
CREATE INDEX IF NOT EXISTS idx_emi_status ON emi_schedules (status);
CREATE INDEX IF NOT EXISTS idx_emi_due_date ON emi_schedules (due_date);
CREATE INDEX IF NOT EXISTS idx_emi_loan_del ON emi_schedules (loan_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_emi_del_status_due ON emi_schedules (is_deleted, status, due_date);

CREATE INDEX IF NOT EXISTS idx_coll_deleted ON collections (is_deleted);
CREATE INDEX IF NOT EXISTS idx_coll_payment_date ON collections (payment_date);
CREATE INDEX IF NOT EXISTS idx_coll_group ON collections (collection_group);
CREATE INDEX IF NOT EXISTS idx_coll_loan_del ON collections (loan_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_coll_cancelled ON collections (is_deleted, cancelled_at);
CREATE INDEX IF NOT EXISTS idx_coll_del_date ON collections (is_deleted, payment_date);
CREATE INDEX IF NOT EXISTS idx_disb_loan_del ON loan_disbursements (loan_id, is_deleted);
