# GitHub Copilot Instructions — ChartroomERP

Follow all rules in [AGENTS.md](../AGENTS.md) and [docs/ADDING_MODULES.md](../docs/ADDING_MODULES.md).

## Key Reminders for Copilot Suggestions & Edits

- **Language & Stack**: Strict TypeScript (`ESM`), React 19 functional components + hooks, Tailwind CSS v4, Express 4, and PostgreSQL (`pg`).
- **Preserve Dual Storage Parity**: Whenever editing `src/server/store.ts`, implement every operation for **both** PostgreSQL (`if (this.pgPool)`) and the local embedded JSON store (`withLocalMutation` / `readLocalStore`).
- **Migrations**: Add new SQL schema changes only as new files under `db/migrations/` (e.g., `0003_*.sql`). Never modify already-committed migration files because `src/server/migrate.ts` validates SHA-256 checksums.
- **Types & API Client**: Define shared request/domain models in `src/shared/types.ts`, register routes in `server.ts` with `authenticateRequest` + `requireRoles([...])`, and expose typed client helpers in `src/lib/api.ts`.
- **Money & Math**: Store monetary values in integer cents (`*Cents` / `*_cents`, `BIGINT` in PostgreSQL). Put non-trivial calculations or parsers in `src/lib/` with `node:test` unit tests in `*.test.ts`.
- **Verification**: Ensure `npm run lint`, `npm test`, and `npm run build` pass after every change.
