# SCRIPE CLI (`SCRIPE-Dev-Tools/scripe-cli`)

## System Overview
The sovereign developer toolchain and governance engine for the SCRIPE monorepo (`scripe-cli` v5.1.3, Node.js `>=20`, ESM TypeScript, Commander v13, Vitest v3, oxlint, `@scripe/codegen`). Exposes **202 commands** (tracked in `docs/scripe_cli_manifest.json`) across 11 domain registrars covering module/feature scaffolding, DDD code generation, multi-DB migrations, Database RLS operations, cryptographic key lifecycle, build/dev orchestration, architectural compliance gates (`arch-check`), PR verification, docs portal syncing, and SCRIPE Studio.

SCRIPE operates under a **CLI-First, Architecture-Always** policy: whenever an operation is supported by `scripe <cmd>`, developers and agents use the CLI so namespace isolation, DI auto-wiring, multi-DB migration parity, Undo Journal tracking, and safety guardrails are guaranteed deterministically.

## Subdirectories & System Boundaries

| Directory / File | Architectural Role & Contracts |
|---|---|
| `package.json` | ESM package manifest (`scripe-cli` v5.1.3, `bin: ./dist/bin/scripe.js`), build (`tsc`), test (`vitest`), and lint (`oxlint`) scripts; depends on `@scripe/codegen`, `commander`, `chalk`, `ora`, `inquirer`, `zod`. |
| `bin/scripe.ts` | CLI entry point configuring global options (`--dry-run`, `--confirm`/`-y`/`--force`, `--json`, `--backend-only`, `--frontend-only`, `-q`/`--quiet`, `--verbose`), registering all 11 domain registrars + top-level diagnostics (`info`, `doctor`, `undo`, `list`, `skill`, `find-skill`), and wiring the universal `preAction` Undo Journal hook. |
| `src/registrars/` | Domain command registrars (`index.ts` aggregates `scaffolding`, `database`, `catalog`, `codegen`, `build-dev`, `quality`, `infrastructure`, `pr`, `enterprise`, `crypto`, `mobile`, plus `docs-sync` and `studio`). |
| `src/commands/` | Command handlers including `db-rls.ts`, `arch-check*.ts` (`arch-check-scanner.ts`, `arch-check-security-rules.ts`), `check.ts`, `run-tests.ts`, `database*.ts`, `crypto.ts`, `build.ts`, `dev.ts`, `doctor.ts`, `undo.ts`. |
| `src/generators/` | Deterministic code/file generators for Clean Architecture modules, CRUD features, entities, CQRS handlers, EF migrations, and Next.js MVVM slices. |
| `src/parsers/` | Property DSL (`-p "<Name>:<Type>:<modifiers>"`) and codebase/AST parsers for introspection and scaffolding. |
| `src/config/`, `src/prompts/`, `src/ui/`, `src/evals/` | CLI configuration resolution, interactive prompts, terminal output/tables, and skill/eval harnesses. |
| `src/utils/` | Shared runtime utilities including `journal.ts` (Undo Journal engine), process execution helpers, path resolution, and monorepo root detection. |

## Key Governance & Operational Subsystems

### 1. Database RLS CLI (`src/commands/db-rls.ts`, `src/registrars/database.ts`)
Exposes `scripe db rls <subcommand>` delegating runtime inspection/provisioning to the Host API (`dotnet run --no-launch-profile --project SCRIPE-Backend/src/Host/API -- <args>` executed with `cwd: config.paths.backend.hostDir` so `appsettings*.json` resolve cleanly from any working directory):
- **`scripe db rls status`** (`READ_ONLY`): Runs `--rls-status` (`-m <Mod>|--all`, `-e <env>`, `--json`) to inspect active database role privileges (`rolsuper`, `rolbypassrls`), enforcement mode, and per-table policy coverage across all 22 EF Core DbContext schemas.
- **`scripe db rls apply`** (`OPERATIONAL_MUTATING`): Runs `--rls-apply` (`--mode off|audit|enforce`, `-m <Mod>|--all`, `--dry-run`, `--confirm`, `--json`) to idempotently apply multi-DB RLS policies and `FORCE ROW LEVEL SECURITY`. Guarded by `evaluateRlsSafetyGuard` (checking both CLI `--env` and host `ASPNETCORE_ENVIRONMENT`/`DOTNET_ENVIRONMENT`/`ENVIRONMENT`) — requires explicit `--confirm` in Production.
- **`scripe db rls verify`** (`READ_ONLY`): Runs `--rls-verify` (`-m <Mod>|--all`, `-e <env>`, `--json`) to assert least-privilege runtime role compliance, 100% tenant entity policy coverage, and fail-closed canary cross-tenant isolation probes.
- **`scripe db rls setup-dev-role`** (`OPERATIONAL_MUTATING`): Runs `--rls-setup-dev-role` (`--app-role`, `--migrator-role`, `--app-password`, `--migrator-password`, `--dry-run`) to emit/apply idempotent Supabase/managed-PG-safe PostgreSQL, SQL Server, and Oracle DDL creating `scripe_app` (`rolsuper = false`, `rolbypassrls = false`) and `scripe_migrator` across all 22 EF Core module schemas + `hangfire` (without granting `public` schema usage to `scripe_app`). **Permanently blocked in Production** by `evaluateRlsSafetyGuard`.

### 2. Architecture & Security Compliance Gates (`src/commands/arch-check-scanner.ts`, `arch-check-security-rules.ts`)
`scripe arch-check [--target frontend|backend] [--json]` enforces static architectural and security invariants across the monorepo (must exit with `0` critical/error findings; `BE-036,BE-043,BE-044,BE-045` are also wired into `scripe check`):
- **`BE-043: Multi-DB Migration & Config Parity`**: Validates every backend module's `{Module}.Infrastructure` migrations — `.Designer.cs` `[DbContext(typeof(<Provider><Module>DbContext))]` attribute targeting, non-empty `BuildTargetModel`, equal migration counts across `SqlServer`/`PostgreSql`/`Oracle`, and forbids unguarded `HasColumnType("jsonb")` or hardcoded `.ToTable(..., "schema")` in shared EF entity configurations.
- **`BE-044: Tenant Entity RLS Classification & Policy Coverage` (Critical)**:
  - Prohibits `AddDbContextPool` and `AddPooledDbContextFactory` anywhere under `SCRIPE-Backend/src/` (prevents pooled session/RLS state bleed).
  - Verifies every `DbSet<T>` entity declaring a tenant column (`TenantId`, `ScopedTenantId`, `MemberTenantId`) is explicitly classified in `RlsPolicyRegistry.cs` (zero unclassified tenant tables across all 377 entities).
- **`BE-045: RLS Bypass & Raw SQL Safety Guard` (Critical)**:
  - Blocks `MigrationConnectionString`, `Username=postgres|scripe_migrator|supabase_admin`, `User Id=sa`, `postgresql://postgres:`, and RLS-disablement flags (`Enabled: false`, `EnforcementMode: Off|Audit`, `VerifyRuntimeRoleOnStartup: false`, `AllowUnrestrictedRuntimeRoleInDevelopment: true`) in production/staging configuration files.
  - Restricts raw SQL / direct connection primitives (`FromSql*`, `SqlQuery*`, `ExecuteSql*`, `GetDbConnection()`, `CreateCommand()`, `new NpgsqlConnection|SqlConnection|OracleConnection`) inside `SCRIPE-Backend/src/` strictly to repo-relative allowlisted infrastructure paths.
  - Prohibits `RlsElevationReason.TestFixture` anywhere in `SCRIPE-Backend/src/`.
- **Companion Permanent Rules**: `BE-036` / `FE-034` (Domain-First Naming), `BE-040` (`[AuditRedacted]` sensitive properties), `FE-035` / `FE-036` (frontend secret/HTML/postMessage guards), `FE-037` (Tailwind 3.4.17 & contrast compliance).

### 3. Undo Journal Engine (`bin/scripe.ts`, `src/utils/journal.ts`)
- The universal `preAction` hook in `bin/scripe.ts` automatically invokes `startJournal` for generative/mutating command prefixes (`new-`, `remove-`, `evolve-`, `add-bg-service`, `sync-api`, `rebrand`, `scaffold`), skipping automatically on `--dry-run`, `--check`, `--list`, `gen-preview`, or `undo`.
- Intercepts synchronous Node.js `fs` mutators (`writeFileSync`, `appendFileSync`, `copyFileSync`, `renameSync`, `unlinkSync`, `rmSync`, `mkdirSync`) via `module.syncBuiltinESMExports()`.
- Persists operation metadata, pre-mutation SHA-256 digests, and backup blobs under `.scripe/undo/<id>/manifest.json` and `.scripe/undo/<id>/blobs/`.
- `planUndo` and `applyUndo` (exposed via `scripe undo [--list|--id <id>|--dry-run|--force]`) enforce strict path containment within `rootDir` (rejecting path traversal) and skip files modified after the journaled command unless `--force` is supplied.
- **Boundary**: Child-process writes (`dotnet`, `pnpm`, `git`) run outside the Node.js `fs` hook and are not journaled.

### 4. Command Safety Classification Tiers
Every command belongs to one of 4 enforced safety tiers:
1. **`READ_ONLY`** (`list`, `info`, `doctor`, `db status`, `db rls status`, `db rls verify`, `arch-check`, `test`, `audit`): Non-mutating; safe to execute unconditionally.
2. **`GENERATIVE_MUTATING`** (`new-module`, `new-feature`, `evolve-entity`, `new-event`, `db add-migration`): Creates/updates source artifacts; automatically tracked by the Undo Journal.
3. **`OPERATIONAL_MUTATING`** (`build`, `dev`, `db update`, `db seed`, `db rls apply`, `db rls setup-dev-role`, `crypto rotate`, `format`): Mutates runtime, build, or database state; Production operations require explicit `--confirm` (or are hard-blocked like `setup-dev-role`).
4. **`DESTRUCTIVE`** (`db reset`, `db reseed`, `remove-module`, `remove-feature`, `crypto revoke`, `db outbox purge`, `db prune-backups`): Requires explicit developer authorization; automated agents are strictly prohibited from passing `--confirm`, `-y`, or `--force` without explicit authorization in the prompt.

## Invariants
1. **Fail-Closed Production Guards**: `evaluateRlsSafetyGuard` blocks `setup-dev-role` unconditionally in Production and requires `--confirm` for `db rls apply` in Production.
2. **Deterministic Architecture Enforcement**: `BE-043`, `BE-044`, and `BE-045` run as hard zero-tolerance checks inside `scripe arch-check` and `scripe check`.
3. **Path-Contained Journal Rollbacks**: `applyUndo` MUST never write or delete outside the monorepo `rootDir`, and MUST preserve subsequent developer edits unless `--force` is explicitly provided.
4. **Docker-Free Loopback Integration Support**: `src/commands/run-tests.ts` and `src/commands/check.ts` enable live `Category=RlsVerification` tests when BOTH `SCRIPE_RLS_APP_POSTGRESQL_TEST` and `SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST` are configured (and `API.IntegrationTests` when `SCRIPE_API_TEST_POSTGRESQL` is configured).

## Side Effects
- Creates and updates source files across `SCRIPE-Backend`, `SCRIPE-Frontend`, `SCRIPE-Docs-Portal`, and `SCRIPE-Coach-App` during scaffolding/codegen.
- Writes rollback manifests and blob backups under `.scripe/undo/<id>/`.
- Spawns child tool processes (`dotnet`, `pnpm`, `oxlint`, `vitest`, `playwright`, `docker`) for builds, migrations, RLS commands, and verification gates.

## Verification
- Build CLI TypeScript bundle: `pnpm --dir SCRIPE-Dev-Tools/scripe-cli build`
- Run CLI unit & rule test suite (Vitest): `pnpm --dir SCRIPE-Dev-Tools/scripe-cli test`
- Lint CLI codebase: `pnpm --dir SCRIPE-Dev-Tools/scripe-cli lint`
- Run monorepo architecture & security gates: `scripe arch-check` and `scripe check --quick`
