# AGENTS.md — ChartroomERP Engineering & AI Contributor Guide

This file provides canonical instructions for AI coding agents (GitHub Copilot, Claude Code, Codex, Cursor, Jules, Gemini, etc.) and human contributors working in **ChartroomERP**.

---

## 1. Architecture Overview

ChartroomERP is a self-hosted, single-repository TypeScript application designed to run on Ubuntu Server via Docker Compose (`postgres` + `app`, optional `redis` + `nginx`), while also supporting an embedded local store for frictionless development without Docker.

- **Frontend**: React 19, Vite, Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`), `lucide-react` icons.
- **Backend**: Express 4 (`server.ts`) serving REST endpoints under `/api/v1/*`, `/api/health`, and either Vite middleware (dev) or `dist/` static assets (production).
- **Database & Storage Abstraction**: `src/server/store.ts` (`ChartroomStore`):
  - **PostgreSQL 16** (`pg` Pool) when `POSTGRES_HOST` or `DATABASE_URL` is configured.
  - **Local Embedded JSON Store** (`./data/store.json`) when neither is set.
  - **Separated Binary/Document Storage**: `DOCUMENT_STORAGE_PATH` (default `./data/documents`, Docker `/var/lib/chartroom/documents`) using SHA-256 content-addressed keys.
- **Pure Business Logic**: `src/lib/*.ts` with `node:test` suites (`src/lib/*.test.ts`).

---

## 2. Non-Negotiable Architectural Invariants

1. **Dual-Backend Parity (`pgPool` + `LocalStoreFile`)**:
   - Every query, mutation, and schema field added to `ChartroomStore` (`src/server/store.ts`) MUST be implemented in **both** the PostgreSQL (`if (this.pgPool)`) branch and the local embedded JSON (`withLocalMutation` / `readLocalStore`) branch.
   - `getWorkspaceSnapshot()` returns the complete typed state defined in `src/shared/types.ts`. Keep both backends strictly aligned with `WorkspaceSnapshot`.

2. **Forward-Only SQL Migrations (`db/migrations/`)**:
   - Migrations are checksum-verified at startup by `src/server/migrate.ts` (`schema_migrations` table).
   - **NEVER edit an existing `.sql` migration file** once created (`0001_initial_schema.sql`, `0002_workspace_settings.sql`, etc.). Always add a new sequentially numbered file (`0003_<feature>.sql`, etc.) using `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

3. **Zero Cloud Lock-In**:
   - Do NOT introduce managed cloud databases (Cloud SQL, Firebase, Supabase), external SaaS auth providers, or mandatory external APIs.
   - Optional AI/plugin integrations must remain decoupled and non-blocking for core ERP workflows.

4. **Projects Are the Backbone**:
   - Business entities (quotes, documents, bills, transactions, BOMs, purchase orders, work orders) should link back to `projects.id` and `companies.id` whenever applicable.

5. **Security & Auth Rules**:
   - All `/api/v1/*` routes (except `/api/v1/auth/status`, `/api/v1/auth/bootstrap`, `/api/v1/auth/login`, and `/api/v1/workspace/logo/:storageKey`) MUST use `authenticateRequest` and `requireRoles([...])`.
   - Session tokens are stored **only in React memory** (`src/lib/api.ts`) and sent via `Authorization: Bearer <token>`. Never store tokens in `localStorage` or `sessionStorage`.
   - Always use parameterized SQL (`$1`, `$2`, ...). Never interpolate user input into SQL strings.
   - All file storage reads/writes must enforce `path.basename` / `path.resolve` containment inside `documentDir`.
   - Workspace logos are strictly raster (`image/png`, `image/jpeg`, `image/webp`) with server-side magic-byte verification—never allow unsanitized `image/svg+xml` uploads.

6. **UI & Design Conventions**:
   - Use Tailwind CSS v4 utility classes directly; avoid separate per-component CSS files or inline style hacks.
   - Keep interfaces crisp, uncluttered, Notion/Linear-style—avoid legacy ERP clutter, nested card-in-card borders, or unrequested chatbots/telemetry panels.
   - Replace placeholder/roadmap views cleanly when promoting a Version 2 module (`FutureModuleView.tsx`) to live functionality; never leave dead buttons or unimplemented forms.

---

## 3. Repository Layout

```text
├── db/migrations/           # Forward-only PostgreSQL migrations (0001, 0002, ...)
├── docs/                    # Deployment & module extension guides
├── nginx/                   # Optional reverse proxy config
├── scripts/                 # Docker backup.sh and restore.sh scripts
├── server.ts                # Express API server + Vite/static serving
├── src/
│   ├── App.tsx              # App shell, navigation state, global search
│   ├── components/          # Modular React feature views & shared BrandMark/AuthGate
│   ├── lib/                 # API client + pure testable engines (*.ts & *.test.ts)
│   ├── server/              # auth.ts, migrate.ts, store.ts, seedData.ts
│   └── shared/types.ts      # Shared TypeScript interfaces for client & server
```

---

## 4. Verification Commands

Always run all three checks before concluding any task:

```bash
npm run lint   # TypeScript typecheck (tsc --noEmit)
npm test       # Unit tests (tsx --test src/lib/*.test.ts)
npm run build  # Vite client build + esbuild server bundle
```

For adding a brand-new module (e.g., Inventory, BOMs, Purchasing, Manufacturing), follow [docs/ADDING_MODULES.md](./docs/ADDING_MODULES.md).
