-- ==============================================================================
-- ChartroomERP — PostgreSQL Schema Migration 0003
-- Multi-Account Reconciliation, Transfer Pairing & Advanced Categorization Rules
-- ==============================================================================

ALTER TABLE financial_accounts
  ADD COLUMN IF NOT EXISTS last4 TEXT NOT NULL DEFAULT '';

ALTER TABLE categorization_rules
  DROP CONSTRAINT IF EXISTS categorization_rules_vendor_pattern_key;

ALTER TABLE categorization_rules
  ADD COLUMN IF NOT EXISTS match_mode TEXT NOT NULL DEFAULT 'contains',
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES financial_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'any',
  ADD COLUMN IF NOT EXISTS min_amount_cents BIGINT,
  ADD COLUMN IF NOT EXISTS max_amount_cents BIGINT,
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 100;

ALTER TABLE bank_imports
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES financial_accounts(id) ON DELETE SET NULL;

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS transfer_pair_id UUID REFERENCES transactions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_import_id ON transactions(import_id);
CREATE INDEX IF NOT EXISTS idx_transactions_transfer_pair ON transactions(transfer_pair_id);
