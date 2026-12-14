# Changelog

All notable changes to **ChartroomERP** are documented in this file.

## [1.0.0] - 2026-12-14

### Added
- **Initial Open-Source Release (`ChartroomERP`)** under the MIT License.
- **First-Run Workspace Branding**: Customizable company name, business tagline, and optional raster logo upload (PNG/JPEG/WebP with magic-byte verification) during setup and editable anytime by admins in **System & Users**.
- **Version 1 Core Modules**: Executive Dashboard, Project Backbone, CRM & Customer 360, Engineering Document Control (revisions + SHA-256 storage), Bank Import Automation (CSV/XLSX + rule learning), Financials & Tax Readiness, and RBAC (`admin`, `engineer`, `finance`, `viewer`).
- **Self-Hosted Deployment Stack**: Docker Compose (`postgres`, `app`, optional `redis`, optional `nginx`), forward-only PostgreSQL migrations (`db/migrations/0001_initial_schema.sql`, `0002_workspace_settings.sql`), and backup/restore scripts (`scripts/backup.sh`, `scripts/restore.sh`).
- **Multi-AI & Contributor Docs**: `AGENTS.md`, `.github/copilot-instructions.md`, `CLAUDE.md`, `docs/ADDING_MODULES.md`, and GitHub Actions CI workflow.
