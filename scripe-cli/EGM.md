# SCRIPE CLI (`SCRIPE-Dev-Tools/scripe-cli`)

## System Overview
The sovereign developer toolchain and governance engine for the SCRIPE monorepo (`scripe-cli` v5.3.1, Node.js `>=20`, ESM TypeScript, Commander v13, Vitest v3, oxlint, `@scripe/codegen` v5.0.0). Exposes **202 commands** (tracked in `docs/scripe_cli_manifest.json`) across **11 domain registrars** covering module/feature scaffolding, DDD code generation, multi-DB migrations, Database RLS operations, cryptographic key lifecycle, Vite 8 build diagnostics & dev orchestration, architectural compliance gates (`arch-check`), PR verification, docs portal syncing, mobile (`SCRIPE-Coach-App`) tooling, and SCRIPE Studio.

SCRIPE operates under a **CLI-First, Architecture-Always** policy: whenever an operation is supported by `scripe <cmd>`, developers and agents use the CLI so namespace isolation, DI auto-wiring, multi-DB migration parity, Undo Journal tracking, and safety guardrails are guaranteed deterministically.

## Subdirectories & System Boundaries

| Directory / File | Architectural Role & Contracts |
|---|---|
| `package.json` | ESM package manifest (`scripe-cli` v5.3.1, `bin: ./dist/bin/scripe.js`), build (`tsc`), test (`vitest`), manifest export (`export:manifest`), and lint (`oxlint`) scripts; depends on `@scripe/codegen`, `@clack/prompts`, `commander`, `chalk`, `docx`, `handlebars`, `marked`, `md-to-pdf`, `pluralize`, `uuid`. |
| `bin/scripe.ts` | CLI entry point configuring global options (`--dry-run`, `--confirm`/`-y`/`--force`, `--json`, `--backend-only`, `--frontend-only`, `-q`/`--quiet`, `--verbose`), registering all 11 domain registrars + top-level diagnostics (`info`, `doctor`, `undo`, `list`, `skill`), and wiring the universal `preAction` Undo Journal hook. |
| `src/registrars/` | Domain command registrars (`index.ts` aggregates `scaffolding`, `database`, `catalog`, `codegen`, `build-dev`, `quality`, `infrastructure`, `pr`, `enterprise`, `crypto`, `mobile`, plus `docs-sync` and `studio`). |
| `src/commands/` | Command handlers including `db-rls.ts`, `arch-check*.ts` (`arch-check.ts`, `arch-check-scanner.ts`, `arch-check-security-rules.ts`), `check.ts`, `code-quality.ts`, `run-tests.ts`, `db*.ts`, `crypto*.ts`, `astraflow*.ts`, `docs-sync.ts`, `catalog.ts`, `blueprint-command.ts`, `pr.ts`, `mobile.ts`, `skill.ts`, `theme.ts`, `undo.ts`. |
| `src/generators/` | Deterministic code/file generators for Clean Architecture modules, CRUD features, entities, CQRS handlers, EF migrations, React MVVM slices and native TanStack file routes, Flutter BLoC/screens, and Docs Portal Markdown/PDF/DOCX/HTML exports. |
| `src/parsers/` | Property DSL (`-p "<Name>:<Type>:<modifiers>"`) and codebase/AST parsers for introspection and scaffolding. |
| `src/config/`, `src/prompts/`, `src/ui/`, `src/evals/` | CLI configuration resolution, interactive `@clack/prompts` flows, 20-theme terminal UI engine, and agent skill/eval harnesses. |
| `src/utils/` | Shared runtime utilities including `journal.ts` (Undo Journal engine), `git-changed-files.ts` (PR-diff path resolution), `resolve-environment.ts`, `runner.ts`, and monorepo root detection. |
| `templates/` | **111 Handlebars templates** (`backend/module`: 45, `backend/feature`: 29, `frontend/module`: 20, `frontend/feature`: 17). |
| `docs/` | Generated `scripe_cli_manifest.json` (202 commands), `arch-check-rules.md` (103 rules), `shared-foundations-generation.md`, `cli-tools.md`, and `rules/` (19 synced platform rules). |

## Key Governance & Operational Subsystems

### 1. Database RLS CLI (`src/commands/db-rls.ts`, `src/registrars/database.ts`)
Exposes `scripe db rls <subcommand>` delegating runtime inspection/provisioning to the Host API (`dotnet run --no-launch-profile --project SCRIPE-Backend/src/Host/API -- <args>` executed with `cwd: config.paths.backend.hostDir` so `appsettings*.json` resolve cleanly from any working directory):
- **`scripe db rls status`** (`READ_ONLY`): Runs `--rls-status` (`-m <Mod>|--all`, `-e <env>`, `--json`) to inspect active database role privileges (`rolsuper`, `rolbypassrls`), enforcement mode, and per-table policy coverage across all EF Core DbContext schemas.
- **`scripe db rls apply`** (`OPERATIONAL_MUTATING`): Runs `--rls-apply` (`--mode off|audit|enforce`, `-m <Mod>|--all`, `--dry-run`, `--confirm`, `--json`) to idempotently apply multi-DB RLS policies and `FORCE ROW LEVEL SECURITY`. Guarded by `evaluateRlsSafetyGuard` (checking both CLI `--env` and host `ASPNETCORE_ENVIRONMENT`/`DOTNET_ENVIRONMENT`/`ENVIRONMENT`) — requires explicit `--confirm` in Production.
- **`scripe db rls verify`** (`READ_ONLY`): Runs `--rls-verify` (`-m <Mod>|--all`, `-e <env>`, `--json`) to assert least-privilege runtime role compliance, 100% tenant entity policy coverage, and fail-closed canary cross-tenant isolation probes.
- **`scripe db rls setup-dev-role`** (`OPERATIONAL_MUTATING`): Runs `--rls-setup-dev-role` (`--app-role`, `--migrator-role`, `--app-password`, `--migrator-password`, `--dry-run`) to emit/apply idempotent Supabase/managed-PG-safe PostgreSQL, SQL Server, and Oracle DDL creating `scripe_app` (`rolsuper = false`, `rolbypassrls = false`) and `scripe_migrator` across all EF Core module schemas + `hangfire` (without granting `public` schema usage to `scripe_app`). **Permanently blocked in Production** by `evaluateRlsSafetyGuard`.

### 2. Architecture, Security & Quality Gates (`src/commands/arch-check*.ts`, `check.ts`, `code-quality.ts`)
- **103 Active Static Rules** documented in [`docs/arch-check-rules.md`](docs/arch-check-rules.md): **50 Backend (`BE-000`–`BE-051`)**, **48 Frontend (`FE-001`–`FE-051`)**, and **5 Mobile (`MO-001`–`MO-005`)**.
- **PR-Scoped Execution (`--changed` / `--base <ref>`)**: Supported across `scripe arch-check`, `scripe check`, `scripe format`, and `scripe lint` via `src/utils/git-changed-files.ts` using strict ref resolution (no silent `HEAD` fallback when a base ref is requested) and NUL-delimited `--no-renames` path parsing.
- **Core Quality Toolchain**: `oxlint` (TypeScript/JavaScript lint), `Roslynator` (C# static analysis), `CSharpier` (deterministic C# formatting), `oxfmt` (Docs Portal formatting), `dart analyze` / `dart format` (Flutter mobile).
- **Highlighted Permanent Security & Modernization Gates**:
  - **`BE-043`**: Multi-DB migration & config parity (`SqlServer`/`PostgreSql`/`Oracle`, `.Designer.cs` `[DbContext]` + `BuildTargetModel`, `*ModelSnapshot.cs` `[DbContext]` + `BuildModel`, multiline `.ToTable(..., schema:)`, brace-depth/method-aware provider guards, and expanded provider-specific column types).
  - **`BE-044` & `BE-045`**: Tenant entity RLS classification in `RlsPolicyRegistry.cs`, `AddDbContextPool` ban, raw SQL path allowlist, and prod/staging RLS-disablement ban.
  - **`BE-046`–`BE-049` & `FE-038`**: DataExchange & reporting provider layering, rendering library isolation, binary cache exclusion, CSV formula neutralization, and safe download hygiene.
  - **`BE-050` & `BE-051`**: Bans handler service locators (`IServiceProvider`) and EF Core leakage into `{Module}.Application`.
  - **`FE-035`–`FE-037`**: Client secret/HTML/iframe-sandbox guards, `postMessage` origin checks, Tailwind CSS 4.3.5 + light-mode contrast compliance.
  - **`FE-039`–`FE-051`**: `Core`→`Module` runtime isolation, `@core/ui` direct-API ban, `FE-041` security-scope `queryKey` isolation (ES6 shorthand & scope-token aware), `FE-042` mount-time write & opacity-0 stagger guards, `FE-043` Arabic RTL logical CSS & shortcut guards, `FE-044` TanStack Query v5 `isLoading` trap, `FE-045`/`FE-046` accessible loading regions, `FE-047` eager locale registry & `tsconfig` containment, `FE-048` Tailwind v4 source scope guard across all `src/**/*.css`, `FE-049` zero full-page spinner regression guard (`UX-DEC-01`, incl. `src/routes/**`, PascalCase `Layout.tsx`/`Loading.tsx`/`*Page.tsx`/`*Pending.tsx`, and guards), `FE-050` record/row action menu presentation-mode prohibition (`V07.1 S05 Amendment A`, expanded Arabic verbs), and `FE-051` route lifecycle contract guard (`SCRIPE-832`: `app-route-manifest.ts` + `src/proxy.ts`).
  - **Read-Only Docs Validation (`docs-sync.ts`)**: `scripe docs validate` and `scripe docs ci` (including `--json`) are strictly read-only by default (`0` writes to `docs/en/` or Studio ingest); other subcommands such as `scripe docs stats` are outside this guarantee. Disk writes occur only on explicit `docs sync` or `docs validate --sync`, and Studio ingest is skipped whenever `--out` overrides the canonical docs directory.
  - **Vite 8 & TanStack Router Alignment (`GH-75`)**: `FE-022` respects per-route `codeSplitGroupings` overrides when `@tanstack/router-plugin/vite` `autoCodeSplitting` is enabled; `run-tests.ts` delegates frontend tests via `pnpm run test` so the ignored route tree regenerates cleanly; `FE-035` validates `vite.config.*` source maps and string/array `envPrefix`.

### 3. Undo Journal Engine (`bin/scripe.ts`, `src/utils/journal.ts`)
- The universal `preAction` hook in `bin/scripe.ts` automatically invokes `startJournal` for generative/mutating command prefixes (`new-`, `remove-`, `evolve-`, `add-bg-service`, `sync-api`, `rebrand`, `scaffold`), skipping automatically on `--dry-run`, `--check`, `--list`, `gen-preview`, or `undo`.
- Intercepts synchronous Node.js `fs` mutators (`writeFileSync`, `appendFileSync`, `copyFileSync`, `renameSync`, `unlinkSync`, `rmSync`, `mkdirSync`) via `module.syncBuiltinESMExports()`.
- Persists operation metadata, pre-mutation SHA-256 digests, and backup blobs under `.scripe/undo/<id>/manifest.json` and `.scripe/undo/<id>/blobs/`.
- `planUndo` and `applyUndo` (exposed via `scripe undo [--list|--id <id>|--dry-run|--force]`) enforce strict path containment within `rootDir` (rejecting path traversal) and skip files modified after the journaled command unless `--force` is supplied.
- **Boundary**: Child-process writes (`dotnet`, `pnpm`, `git`) run outside the Node.js `fs` hook and are not journaled.

### 4. Command Safety Classification Tiers
Every command belongs to one of 4 enforced safety tiers:
1. **`READ_ONLY`** (`list`, `info`, `doctor`, `db status`, `db diff`, `db rls status`, `db rls verify`, `arch-check`, `test`, `audit`): Non-mutating; safe to execute unconditionally.
2. **`GENERATIVE_MUTATING`** (`new-module`, `new-feature`, `evolve-entity`, `new-event`, `db add-migration`): Creates/updates source artifacts; automatically tracked by the Undo Journal.
3. **`OPERATIONAL_MUTATING`** (`build`, `dev`, `db update`, `db seed`, `db rls apply`, `db rls setup-dev-role`, `crypto rotate`, `format`): Mutates runtime, build, or database state; Production operations require explicit `--confirm` (or are hard-blocked like `setup-dev-role`).
4. **`DESTRUCTIVE`** (`db reset`, `db reseed`, `remove-module`, `remove-feature`, `crypto revoke`, `db outbox purge`, `db prune-backups`): Requires explicit developer authorization; automated agents are strictly prohibited from passing `--confirm`, `-y`, or `--force` without explicit authorization in the prompt.

## Invariants
1. **Fail-Closed Production Guards**: `evaluateRlsSafetyGuard` blocks `setup-dev-role` unconditionally in Production and requires `--confirm` for `db rls apply` in Production.
2. **Deterministic Architecture Enforcement**: `BE-036`, `BE-043`, `BE-044`, `BE-045` (and `CHECK_FRONTEND_ARCH_RULES` when enabled) run as hard zero-tolerance checks inside `scripe arch-check` and `scripe check`.
3. **Path-Contained Journal Rollbacks**: `applyUndo` MUST never write or delete outside the monorepo `rootDir`, and MUST preserve subsequent developer edits unless `--force` is explicitly provided.
4. **Docker-Free Loopback Integration Support**: `src/commands/run-tests.ts` and `src/commands/check.ts` enable live `Category=RlsVerification` tests when BOTH `SCRIPE_RLS_APP_POSTGRESQL_TEST` and `SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST` are configured (and `API.IntegrationTests` when `SCRIPE_API_TEST_POSTGRESQL` is configured).

## Side Effects
- Creates and updates source files across `SCRIPE-Backend`, `SCRIPE-Frontend`, `SCRIPE-Docs-Portal`, and `SCRIPE-Coach-App` during scaffolding/codegen.
- Writes rollback manifests and blob backups under `.scripe/undo/<id>/`.
- Spawns child tool processes (`dotnet`, `pnpm`, `oxlint`, `oxfmt`, `vitest`, `playwright`, `docker`, `flutter`) for builds, migrations, RLS commands, and verification gates.

## Verification
- Build CLI TypeScript bundle: `pnpm --dir SCRIPE-Dev-Tools/scripe-cli build`
- Run CLI unit & rule test suite (Vitest, 81 files): `pnpm --dir SCRIPE-Dev-Tools/scripe-cli test`
- Lint CLI codebase: `pnpm --dir SCRIPE-Dev-Tools/scripe-cli lint`
- Run monorepo architecture & security gates: `scripe arch-check` and `scripe check --quick`
