# ChartroomERP

**Self-hosted business operating system for engineering, manufacturing, and hardware teams.**

ChartroomERP replaces bloated legacy ERP suites with a fast, project-centered workspace that runs entirely on your own Linux server under Docker Compose and PostgreSQL—with zero cloud lock-in.

---

## Core Capabilities (Version 1)

- **Customizable Workspace Branding**: Set your company name, tagline, and PNG/JPEG/WebP logo during first-run setup or anytime in **System & Users**. Start with a blank workspace or optional sample engineering dataset.
- **Executive Dashboard**: 30-second health overview across revenue pipeline, open quotes, active projects, upcoming deadlines, cash position, and upcoming bills.
- **Project Backbone**: Projects connect customers, quotes, milestones, design reviews, risks, deliverables, engineering drawings, and expenses.
- **CRM & Customer 360**: Unified view of accounts, contacts, quotes, communication logs, projects, documents, and invoices.
- **Engineering Document Control**: CAD, drawings, PDFs, specifications, and test reports with revision increments (`A` -> `B` -> `C`), release workflows (`Draft` -> `In Review` -> `Released` -> `Obsolete`), and SHA-256 content-addressed file storage.
- **Bank Import & Multi-Account Reconciliation**: Upload CSV, Excel (`.xlsx`/`.xls`), or OFX/QFX statements per Checking, Savings, or Credit Card account, automatically invert positive-charge credit card exports, link cross-account payments as non-expense transfers, build multi-condition categorization rules, and flag corporate CPA tax deductions (Website & Cloud Hosting, Software & SaaS, R&D §41, Section 179 Equipment, 1099 Contractors, 50% Meals, Materials/COGS).
- **Financials & Tax Readiness**: Live P&L, Balance Sheet, Cash Flow / runway metrics, and CPA-ready tax deduction summaries.
- **Role-Based Access Control (RBAC)**: Supports `admin`, `engineer`, `finance`, and `viewer` roles with `scrypt` password hashing and HMAC-SHA256 Bearer sessions.

---

## Architecture & Data Separation

ChartroomERP separates three independent layers so software updates never overwrite business data:

| Layer | Container / Location | Purpose |
|---|---|---|
| **Application Code** | `chartroom-app` (Node.js 22 + Express + React) | Stateless REST API and SPA built from Git source |
| **Database** | `chartroom-postgres` (`chartroom_postgres_data` volume) | PostgreSQL 16 evolved via forward-only SQL migrations in `db/migrations/` |
| **Document Storage** | `chartroom_document_storage` volume (`/var/lib/chartroom/documents`) | SHA-256 deduplicated engineering files & workspace logos |

---

## 5-Minute Self-Hosted Quickstart (Docker + Private LAN / VPN)

1. Export this project from AI Studio to your business GitHub repository using the **GitHub export** button.
2. On your Docker-ready Linux server, clone the repository and run the guided installer:

```bash
sudo mkdir -p /opt/chartroom-erp && sudo chown "$USER":"$USER" /opt/chartroom-erp
git clone https://github.com/<your-org>/chartroom-erp.git /opt/chartroom-erp
cd /opt/chartroom-erp
chmod +x scripts/*.sh
./scripts/install.sh
```

`./scripts/install.sh` automatically verifies Docker, generates random `SESSION_SECRET` and `POSTGRES_PASSWORD` values in `.env` (`chmod 600`), configures your LAN or VPN `APP_URL`, starts PostgreSQL + ChartroomERP, and checks `/api/health`.

Open `http://<your-server-lan-or-vpn-ip>:3000` in your browser to configure your company branding and create the administrator account.

For firewall rules (LAN/VPN allowlists), optional Nginx/Redis profiles, and disaster recovery instructions, see [docs/UBUNTU_DEPLOYMENT.md](./docs/UBUNTU_DEPLOYMENT.md).

---

## Local Development (Without Docker)

When `POSTGRES_HOST` and `DATABASE_URL` are unset, ChartroomERP automatically runs against a local embedded JSON store (`./data/store.json`) and local document storage (`./data/documents`) for rapid development:

```bash
bun install --frozen-lockfile
npm run dev
```

Verify code health before committing:

```bash
npm run lint
npm test
npm run build
```

---

## Upgrades & Backups

Run one command to back up PostgreSQL and all persistent data volumes, pull latest commits from GitHub without overwriting local `.env` or data, and rebuild the stateless app container:

```bash
./scripts/upgrade.sh
```

New forward-only SQL files in `db/migrations/` are automatically checksum-verified and applied inside PostgreSQL transactions on startup.

---

## Contributing & Multi-AI Development

ChartroomERP includes structured instructions for human contributors and AI coding agents:

- [AGENTS.md](./AGENTS.md) — Universal architecture, invariants, and verification rules
- [.github/copilot-instructions.md](./.github/copilot-instructions.md) — GitHub Copilot guidance
- [CLAUDE.md](./CLAUDE.md) — Claude Code guidance
- [docs/ADDING_MODULES.md](./docs/ADDING_MODULES.md) — Step-by-step recipe for adding new ERP modules
- [CONTRIBUTING.md](./CONTRIBUTING.md) & [CHANGELOG.md](./CHANGELOG.md)

---

## License

MIT License — see [LICENSE](./LICENSE).
