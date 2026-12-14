-- ==============================================================================
-- ChartroomERP — Workspace Branding & Setup Settings (Migration 0002)
-- Forward-only migration: never modifies applied migration 0001.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS workspace_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  company_name TEXT NOT NULL DEFAULT 'ChartroomERP',
  company_tagline TEXT NOT NULL DEFAULT 'Self-Hosted Business Operating System',
  logo_storage_key TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO workspace_settings (id, company_name, company_tagline)
VALUES (TRUE, 'ChartroomERP', 'Self-Hosted Business Operating System')
ON CONFLICT (id) DO NOTHING;
