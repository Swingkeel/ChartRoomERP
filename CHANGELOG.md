# Changelog

All notable changes to **ChartroomERP** are documented in this file.

## [1.1.0] - 2026-12-19

### Added
- **Multi-Account US Bank CSV, Excel & OFX/QFX Import**: Dedicated `Checking`, `Savings`, `Credit Card`, `Asset`, and `Liability` accounts with `last4` identifiers, US Bank `Transaction=DEBIT/CREDIT` parsing, OFX/QFX bank export support, and automatic positive-charge sign inversion detection for credit card statements.
- **Cross-Account Transfer Pairing**: Automatically links Checking-to-Credit-Card payments (`transfer_pair_id`, `tx_type: 'Transfer'`, `is_tax_deductible: false`) so both account balances update accurately without double-counting expenses in P&L.
- **Corporate CPA Tax Categories & Rule Builder**: Expanded tax classifications (Website & Cloud Hosting, Software & SaaS, R&D §41, Equipment / Section 179, 1099 Contractors, 50%-deductible Business Meals) and a multi-condition Categorization Rule Builder (`contains`/`startsWith`/`exact`/`regex`, account scope, direction, min/max amount, project allocation, priority, and retroactive ledger re-apply).
- **Granular Ledger Deletion Controls**: Delete single transactions, bulk-selected rows, entire import batches, or run a clean test-ledger reset with balance reversal.
- **Zero-Data-Loss Upgrade Hardening**: Forward-only migration `0003_bank_reconciliation.sql`, startup PostgreSQL connection retry resilience, migration reporting on `/api/health`, full-volume backups (`postgres`, `chartroom_document_storage`, `chartroom_app_data`) in `scripts/backup.sh`/`restore.sh`, and `core.fileMode=false`-safe Git pulls in `scripts/upgrade.sh`.

## [1.0.0] - 2026-12-14

### Added
- **Initial Open-Source Release (`ChartroomERP`)** under the MIT License.
- **First-Run Workspace Branding**: Customizable company name, business tagline, and optional raster logo upload (PNG/JPEG/WebP with magic-byte verification) during setup and editable anytime by admins in **System & Users**.
- **Version 1 Core Modules**: Executive Dashboard, Project Backbone, CRM & Customer 360, Engineering Document Control (revisions + SHA-256 storage), Bank Import Automation (CSV/XLSX + rule learning), Financials & Tax Readiness, and RBAC (`admin`, `engineer`, `finance`, `viewer`).
- **Self-Hosted Deployment Stack**: Docker Compose (`postgres`, `app`, optional `redis`, optional `nginx`), forward-only PostgreSQL migrations (`db/migrations/0001_initial_schema.sql`, `0002_workspace_settings.sql`), and backup/restore scripts (`scripts/backup.sh`, `scripts/restore.sh`).
- **Multi-AI & Contributor Docs**: `AGENTS.md`, `.github/copilot-instructions.md`, `CLAUDE.md`, `docs/ADDING_MODULES.md`, and GitHub Actions CI workflow.
