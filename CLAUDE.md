# CLAUDE.md — Claude Code Workspace Instructions

Read [AGENTS.md](./AGENTS.md) and [docs/ADDING_MODULES.md](./docs/ADDING_MODULES.md) before modifying code.

## Working Rules in ChartroomERP

1. **Dual-Backend Parity**: Every domain entity and mutation in `src/server/store.ts` must work identically on PostgreSQL (`this.pgPool`) and local embedded storage (`./data/store.json`). Update both paths together.
2. **Forward-Only Migrations**: Never edit existing files in `db/migrations/`; create a new sequentially numbered `.sql` file instead.
3. **Security First**:
   - Protect `/api/v1/*` endpoints with `authenticateRequest` and `requireRoles`.
   - Use parameterized SQL (`$1`, `$2`, ...).
   - Keep Bearer tokens in React memory only (`src/lib/api.ts`).
   - Enforce path containment (`path.resolve`) and strict raster MIME + magic-byte checks for uploaded images/logos.
4. **Testing & Checks**: Put pure business logic in `src/lib/` with `node:test` coverage (`*.test.ts`). Before completing work, run:
   - `npm run lint`
   - `npm test`
   - `npm run build`
5. **No Cloud Lock-In**: Keep everything 100% self-hostable via Docker Compose and Ubuntu Server.
