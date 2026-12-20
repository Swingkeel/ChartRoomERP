# Contributing to ChartroomERP

Thank you for contributing to ChartroomERP! Please read [AGENTS.md](./AGENTS.md) and [docs/ADDING_MODULES.md](./docs/ADDING_MODULES.md) before making changes so every module stays consistent, secure, and upgrade-safe.

## Core Principles

1. **Zero Cloud Lock-In**: Never introduce managed cloud database SDKs, proprietary telemetry, or mandatory external SaaS dependencies.
2. **Dual-Backend Parity**: Every feature persisted in `src/server/store.ts` must work identically on both **PostgreSQL** (`pgPool`) and the **local embedded JSON store** (`LocalStoreFile`) used during local dev/preview.
3. **Forward-Only Migrations**: Never edit an existing SQL file in `db/migrations/` once merged—applied checksums are enforced on startup. Always add a new numbered migration (`0003_*.sql`, etc.).
4. **Projects Are the Backbone**: New operational modules (Inventory, Purchasing, BOMs, Manufacturing) should link cleanly to `projects` and `companies`.
5. **Security & Privacy**:
   - Use parameterized SQL queries (`$1`, `$2`, ...).
   - Protect `/api/v1/*` routes with `authenticateRequest` and `requireRoles([...])`.
   - Keep session tokens in memory (`Authorization: Bearer ...`), never `localStorage`.
   - Enforce strict MIME/magic-byte checks and `path.resolve` containment on file uploads/downloads.

## Development Workflow

```bash
bun install --frozen-lockfile
npm run lint
npm test
npm run build
```

All pull requests are automatically checked by `.github/workflows/ci.yml`.
