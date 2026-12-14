# Adding Modules to ChartroomERP

ChartroomERP is structured so any developer or AI assistant can promote a Version 2 roadmap module (`Products & BOMs`, `Inventory`, `Purchasing`, `Manufacturing`) or add an entirely new module without rewriting existing systems.

Follow these 7 steps in order:

## 1. Check / Add PostgreSQL Schema (`db/migrations/`)

- Check if foundation tables already exist in `db/migrations/0001_initial_schema.sql` (`products`, `inventory_items`, `purchase_orders`, `work_orders`).
- If you need new tables or columns, create a **new** forward-only migration file (e.g., `db/migrations/0003_inventory_ledger.sql`).
- Never modify existing `.sql` files—checksum mismatches block startup.

## 2. Extend Shared Types (`src/shared/types.ts`)

- Add your TypeScript interfaces (e.g., `InventoryItem`, `PurchaseOrder`) and add arrays/fields to `WorkspaceSnapshot`.
- If adding a new navigation item, add its ID to `ModuleId` (`src/shared/types.ts`) and register its title in `MODULE_TITLES` (`src/App.tsx`).

## 3. Extract Pure Business Logic (`src/lib/`)

- Place calculations, shortage rollups, BOM cost explosions, or parsers in a pure TypeScript module under `src/lib/` (zero DOM/Node FS dependencies).
- Add unit tests alongside it in `src/lib/<module>.test.ts` using `node:test` and `node:assert/strict`.

## 4. Implement Dual-Backend Persistence (`src/server/store.ts`)

- Update `LocalStoreFile`, `ensureLocalStoreInitialized()`, and `readLocalStore()`.
- Add initial sample items (optional) in `src/server/seedData.ts` and wire PostgreSQL seeding inside `seedPostgresIfEmpty()`.
- Update `getWorkspaceSnapshot()` in both `if (this.pgPool)` and local JSON branches.
- Implement every new mutation (`create*`, `update*`) in **both** PostgreSQL (with `audit_logs` entry) and `withLocalMutation`.

## 5. Expose Protected REST Endpoints (`server.ts`) & Client Methods (`src/lib/api.ts`)

- Add Express routes under `/api/v1/<module>/*`.
- Always attach `authenticateRequest` and `requireRoles([...])`.
- Validate request inputs cleanly and return explicit `400`/`404` JSON error messages.
- Add typed request wrappers in `src/lib/api.ts`.

## 6. Build the UI View (`src/components/`)

- Create `src/components/<Module>View.tsx` using Tailwind CSS v4 utilities and `lucide-react` icons.
- Follow existing conventions: integer cents formatted cleanly, `tabular-nums` for numbers, clear action buttons (`whitespace-nowrap shrink-0`), and cross-links to Projects / CRM / Documents.
- Wire the view into `src/App.tsx` and update `src/components/Sidebar.tsx` (promote out of `ROADMAP_NAV` into `CORE_NAV` when live).

## 7. Verify Everything

```bash
npm run lint
npm test
npm run build
```
