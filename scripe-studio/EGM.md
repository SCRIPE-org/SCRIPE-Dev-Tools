# SCRIPE Studio (`SCRIPE-Dev-Tools/scripe-studio`)

## System Overview
Visual developer dashboard and control plane for the SCRIPE platform (`v5.1.0`), split into two workspace packages consuming `@scripe/codegen` (`workspace:*`):
- **`engine` (`@scripe/studio-engine` v5.1.0):** Express `^5.1.0`, Socket.io `^4.8.4`, and `better-sqlite3 ^12.8.0` server on `127.0.0.1:4201`, organizing **182 REST endpoints** across **17 DI controllers** (`engine/src/controllers/*.controller.ts` + `container.ts`).
- **`ui` (`ui` v5.1.0):** Next.js `16.4.5` (App Router), React `19.3.1`, Tailwind CSS `^4.3.3`, TanStack Query v5, Zustand v5, `@xyflow/react`, and Mermaid UI on `127.0.0.1:4200`, exposing **22 `page.tsx` routes**, a **Command Palette** (`88` static items + dynamic workspace module entries), and modular domain clients (`ui/src/lib/engine/*.ts`).

## Subdirectories & System Boundaries

| Directory / File | Architectural Role & Contracts |
|---|---|
| `package.json`, `pnpm-workspace.yaml` | Root workspace orchestrating `@scripe/studio-engine`, `ui`, and `../scripe-codegen` (`prebuild` builds `@scripe/codegen` first). |
| `engine/src/server.ts`, `container.ts`, `security.ts` | Startup lifecycle, `.studio/token` generation, CORS allowlist, 200 req/min IP rate limiter, Bearer auth middleware (only `/api/health` is public), and Socket.io token handshake. |
| `engine/src/controllers/` | 17 `IController` implementations (`actions`, `astraflow`, `catalog`, `codegen`, `commands`, `config`, `database`, `diagnostics`, `docs`, `enterprise`, `environment`, `generators`, `health`, `locale`, `modules`, `packages`, `security`). |
| `engine/src/services/` | `cli-executor.ts`, `security-policy.service.ts`, `arch-auditor.ts` (delegates to `scripe arch-check --json`), `gen-preview.ts`, `database.ts`, `solution-scanner.ts`, `config-scanner.ts`. |
| `ui/src/app/api/token/` | Next.js server-side token relay with `request-guard.mjs` protecting filesystem `.studio/token` reads (same-origin/loopback enforced). |
| `ui/src/app/` | 22 App Router pages: `/`, `/modules`, `/modules/[name]`, `/explorer`, `/devserver`, `/generators`, `/terminal`, `/database`, `/catalog`, `/docker`, `/environment`, `/crypto`, `/packages`, `/astraflow`, `/quality`, `/architecture`, `/testing`, `/localization`, `/monitoring`, `/documentation`, `/themes`, `/settings`. |
| `ui/src/components/` | Visual Schema Designer (`RelationsCanvas/*`), `EntityBuilder`, `PropertyBuilder`, `LiveIdePreview`, `astraflow/*`, `command-palette.tsx`, `confirmation-dialog.tsx`. |
| `ui/src/lib/engine/` | 14 modular client files + `types.ts` re-exported through `ui/src/lib/engine-client.ts`. |

## Invariants
1. **Token-Gated Engine API & Socket.io:** Every `/api/*` endpoint except `GET /api/health` and every Socket.io connection MUST present the per-startup `.studio/token`. Engine binds to `127.0.0.1` by default.
2. **Command Whitelist & Argument Sanitization:** `SecurityPolicyService` only permits `scripe`, `dotnet`, `pnpm`, `npm`, `npx`, `node`, `docker`, and `git`; controllers MUST sanitize user arguments with `utils/sanitize.ts`.
3. **100% CLI Parity for Audits & Codegen:** Studio `arch-check` delegates to `scripe arch-check --json` (`arch-auditor.ts`), and visual schema/blueprint rendering uses `@scripe/codegen` (`workspace:*`).
4. **Loopback Token Relay Guard:** `ui/src/app/api/token/request-guard.mjs` rejects unauthorized cross-origin token requests.

## Side Effects
- Spawns CLI and build child processes via `cli-executor.ts` with `cwd: scripeRoot`.
- Writes `.studio/token`, `.studio/studio.db` (SQLite WAL), `.scripe/arch-history.json`, and workspace source edits triggered via codegen/catalog/module actions.

## Verification
- Build Studio (builds `@scripe/codegen`, `engine`, and `ui`): `pnpm --dir SCRIPE-Dev-Tools/scripe-studio build` (or `scripe studio build`)
- Run Studio tests (5 test files across engine + UI): `pnpm --dir SCRIPE-Dev-Tools/scripe-studio test`
- Typecheck engine + UI: `pnpm --dir SCRIPE-Dev-Tools/scripe-studio typecheck`
- Lint UI: `pnpm --filter ui lint` (from `SCRIPE-Dev-Tools/scripe-studio`)
