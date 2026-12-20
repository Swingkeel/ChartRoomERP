-- ==============================================================================
-- ChartroomERP — PostgreSQL Schema Migration 0004
-- Equity, Liability & Refund Transaction Types + 3-Tier Review Alert Metadata
-- Forward-only additive migration: preserves all existing data & constraints.
-- ==============================================================================

ALTER TABLE categorization_rules
  DROP CONSTRAINT IF EXISTS categorization_rules_tx_type_check;

ALTER TABLE categorization_rules
  ADD CONSTRAINT categorization_rules_tx_type_check
  CHECK (tx_type IN ('Income', 'Expense', 'Asset', 'Transfer', 'Equity', 'Liability', 'Refund'));

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_tx_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_tx_type_check
  CHECK (tx_type IN ('Income', 'Expense', 'Asset', 'Transfer', 'Equity', 'Liability', 'Refund'));

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS confidence_level TEXT NOT NULL DEFAULT 'high',
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'ok',
  ADD COLUMN IF NOT EXISTS confidence_reason TEXT NOT NULL DEFAULT '';

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_confidence_level_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_confidence_level_check
  CHECK (confidence_level IN ('high', 'medium', 'low'));

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_review_status_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_review_status_check
  CHECK (review_status IN ('verified', 'needs_review', 'ok'));

CREATE INDEX IF NOT EXISTS idx_transactions_review_status ON transactions(review_status);
