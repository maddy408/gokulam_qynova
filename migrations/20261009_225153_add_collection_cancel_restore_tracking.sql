-- Migration: 20261009_225153_add_collection_cancel_restore_tracking.sql
-- Purpose: Record who cancelled / restored a collection, when, and why.
--          Needed for: Cancelled Entries page, restore, cancel reason, cancelled-receipt marking.
-- Safe to run more than once (IF NOT EXISTS). No existing data is changed or deleted.
-- Run AFTER 20261009_221000_add_audit_logs_and_performance_indexes.sql

ALTER TABLE collections ADD COLUMN IF NOT EXISTS cancelled_at DATETIME NULL AFTER is_deleted;
ALTER TABLE collections ADD COLUMN IF NOT EXISTS cancelled_by INT NULL AFTER cancelled_at;
ALTER TABLE collections ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL AFTER cancelled_by;
ALTER TABLE collections ADD COLUMN IF NOT EXISTS restored_at DATETIME NULL AFTER cancel_reason;
ALTER TABLE collections ADD COLUMN IF NOT EXISTS restored_by INT NULL AFTER restored_at;

CREATE INDEX IF NOT EXISTS idx_coll_cancelled ON collections (is_deleted, cancelled_at);

-- Note: payments cancelled BEFORE this migration have no cancel date/reason recorded, so they do
-- not appear on the "Cancelled Entries" page. They cannot be told apart reliably from payments
-- removed while editing a bulk entry, so they are intentionally not back-filled.
