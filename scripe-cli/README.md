# 🚀 SCRIPE CLI (`scripe-cli`)

> **v5.3.1** — Sovereign code generation, architecture intelligence, multi-DB & RLS lifecycle management, cryptographic key management, documentation engine, mobile tooling, and quality gates for the SCRIPE modular monolith platform.

**202 leaf commands** across **11 domain categories** (`docs/scripe_cli_manifest.json`), powered by **`@scripe/codegen` v5.0.0** and **111 Handlebars templates**. Scaffolds Clean Architecture `.NET 10` backend modules, `Vite + TanStack Router` / `React 19` MVVM frontend sub-modules, and Flutter BLoC slices with deterministic DI wiring, Undo Journal tracking, and multi-DB safety guardrails.

---

## Table of Contents

- [Installation & Setup](#installation--setup)
- [Configuration (`scripe.config.json`)](#configuration-scripeconfigjson)
- [Global Options & Safety Classification Tiers](#global-options--safety-classification-tiers)
- [Shared Foundations & Undo Journal](#shared-foundations--undo-journal)
- [Complete Command Reference (11 Categories / 202 Commands)](#complete-command-reference-11-categories--202-commands)
  - [1. Scaffolding (7)](#1-scaffolding-7)
  - [2. Code Generation (29)](#2-code-generation-29)
  - [3. Database & RLS (25)](#3-database--rls-25)
  - [4. Build & Dev (14)](#4-build--dev-14)
  - [5. Quality & Verification (8)](#5-quality--verification-8)
  - [6. Infrastructure & Operations (29)](#6-infrastructure--operations-29)
  - [7. Enterprise & Environment (16)](#7-enterprise--environment-16)
  - [8. Cryptographic Lifecycle (6)](#8-cryptographic-lifecycle-6)
  - [9. Documentation Engine (13)](#9-documentation-engine-13)
  - [10. Diagnostics & Introspection (54)](#10-diagnostics--introspection-54)
  - [11. Studio Visual UI (1)](#11-studio-visual-ui-1)
- [Architecture Compliance (`scripe arch-check` — 99 Rules)](#architecture-compliance-scripe-arch-check--99-rules)
- [Property Syntax DSL (`-p`)](#property-syntax-dsl--p)
- [Templates (111 Handlebars Files)](#templates-111-handlebars-files)
- [Architecture & Testing](#architecture--testing)

---

### Frontend build diagnostics

Run `scripe build frontend` to see Vite phases, errors, warning groups and recommended actions. Add `--verbose` for all affected paths. The build keeps its original failure code. Warnings alone allow success by default. Add `--strict` to return 2 on a successful build with warnings.

```powershell
scripe build frontend --strict
scripe build frontend --json
# From SCRIPE-Frontend, save both output streams for later inspection.
pnpm build *> build.log
scripe build frontend --from-log build.log
scripe build frontend --from-log build.log --json --strict
```

Saved logs are read locally without running commands. UTF-8 and Windows PowerShell UTF-16LE logs with a byte-order mark are supported. An unreadable log, missing completion or recognized build error returns 1. A log can omit output and cannot prove the original exit code. Use the live command for CI. JSON includes `source`, `exitCode`, `builds`, `errors` and `warnings`. Review file paths and compiler messages before sharing reports.

| Finding | First action |
| --- | --- |
| NATIVE_CONFIG | Follow the exact config import locations and verify the native loader. |
| LARGE_CHUNKS | Inspect the largest bundled JS files above the reported limit. Check route transfer size and request count. |
| INEFFECTIVE_DYNAMIC_IMPORT | Trace both static and dynamic importers, including barrel exports. |
| MODULE_LEVEL_DIRECTIVE | Verify the package entry and runtime compatibility. |
| PLUGIN_TIMINGS | Profile the highest-cost hook on a repeat build. Machine load affects timings. |

`scripe build all` and `scripe analyze frontend` share the build reporter. `scripe check --json` includes frontend build findings under `frontendBuild`. A passing gate with Vite warnings identifies those warnings separately. The parser recognizes common Vite output and uses the gzip column to distinguish standard JS chunks from URL assets. Nonstandard reporters may omit those details.

## Installation & Setup

The 5.3.1 CLI targets the Vite client and Node session host. Rebuild codegen first, then the CLI. Verify the linked binary with `scripe --version`. Use `scripe dev frontend`, `scripe build frontend` and `scripe new-page 'invoices/$id' --dry-run` from the workspace. Single quotes preserve the parameter name in PowerShell and Bash. After creating a route, run `pnpm typecheck` in SCRIPE-Frontend. Commit the source route. The generated tree is ignored.

**Prerequisites:** Node.js `>= 20.0.0`, `pnpm`

```bash
# From the SCRIPE monorepo root:
cd SCRIPE-Dev-Tools/scripe-codegen && pnpm install && pnpm run build
cd ../scripe-cli && pnpm install && pnpm run build
pnpm link --global          # Exposes `scripe` globally
```

Fallback without global link (from monorepo root):
```bash
node SCRIPE-Dev-Tools/scripe-cli/dist/bin/scripe.js --help
```

Rebuilding after CLI or template edits:
```bash
scripe build cli            # Rebuilds scripe-cli
pnpm --dir SCRIPE-Dev-Tools/scripe-codegen build   # Required if templates/*.hbs changed
```

---

## Configuration (`scripe.config.json`)

The CLI discovers `scripe.config.json` by walking up from `cwd` and resolves all paths relative to the monorepo root:

```jsonc
{
  "branding": { "name": "SCRIPE", "prefix": "scr", "domain": "scripe.org", "cliCommand": "scripe" },
  "backend": {
    "root": "./SCRIPE-Backend",
    "solutionFile": "SCRIPE-Backend.slnx",
    "modulesDir": "src/Modules",
    "hostDir": "src/Host/API",
    "coreDir": "src/Core"
  },
  "frontend": {
    "root": "./SCRIPE-Frontend",
    "modulesDir": "src/modules",
    "appDir": "src/routes",
    "coreDir": "src/core",
    "localesDir": "src/core/locales"
  },
  "docs": {
    "root": "./SCRIPE-Docs-Portal",
    "contentDir": "src/data/content",
    "localesDir": "src/locales"
  },
  "defaults": { "targetFramework": "net10.0", "languages": ["en", "ar"] }
}
```

---

## Global Options & Safety Classification Tiers

### Global Flags
| Option | Description |
|---|---|
| `--dry-run` | Preview files and mutations without writing to disk |
| `--confirm`, `-y`, `--force` | Bypass prompts for non-destructive ops (**prohibited** for Tier 4 commands in automated runs without explicit user authorization) |
| `--json` | Structured JSON output for CI and tooling |
| `--backend-only` / `--frontend-only` | Restrict scaffolding/codegen to one stack |
| `-q, --quiet` / `--verbose` | Quiet mode vs. verbose diagnostics |

### Safety Tiers
1. **`READ_ONLY`**: `list`, `info`, `doctor`, `db status`, `db diff`, `db rls status`, `db rls verify`, `arch-check`, `test`, `audit`, `catalog discover/diff`, `docs validate/coverage/health/search`. Safe unconditionally.
2. **`GENERATIVE_MUTATING`**: `new-module`, `new-feature`, `evolve-entity`, `new-*`, `db add-migration`, `locale add`. Scaffolding/codegen prefix commands (`new-*`, `remove-*`, `evolve-*`, `add-bg-service`, `sync-api`, `rebrand`, `scaffold` when invoked directly) are tracked by the Undo Journal (`locale add`, `scaffold full`, and `db add-migration` are not journaled).
3. **`OPERATIONAL_MUTATING`**: `build`, `dev`, `start`, `db update`, `db seed`, `db rls apply`, `db rls setup-dev-role`, `crypto rotate/rewrap`, `astraflow install/update/baseline`, `studio build`. Commands with production confirmation guards (such as `db rls apply --env Production`) require explicit `--confirm`, and `db rls setup-dev-role` is permanently blocked in Production; note that `crypto rotate` writes directly unless `--dry-run` is passed.
4. **`DESTRUCTIVE`**: `remove-module`, `remove-feature`, `remove-bg-service`, `remove-pkg`, `db reset`, `db reseed`, `db outbox purge`, `db prune-backups`, `crypto revoke`. Requires explicit user authorization.

---

## Shared Foundations & Undo Journal

- **Shared Foundations Guide:** Read [docs/shared-foundations-generation.md](docs/shared-foundations-generation.md) before enabling opt-in or fail-closed capabilities (`--lookup-provider`, `--lookup-display-field`, `--lookup-search-fields`, `--idempotent`, `--from-blueprint`).
- **Undo Journal (`src/utils/journal.ts`):** Supported scaffolding/mutating commands (`new-*`, `remove-*`, `evolve-*`, `add-bg-service`, `sync-api`, `rebrand`, and direct `scaffold`, excluding `locale add`, `scaffold full`, `db add-migration`, `gen-preview`, `undo`, and `--dry-run`) back up original pre-mutation files into `.scripe/undo/<id>/blobs/` and compute post-mutation SHA-256 digests of the final file content into `.scripe/undo/<id>/manifest.json`.
  - `scripe undo --list` — Inspect journaled runs
  - `scripe undo --dry-run` — Preview rollback
  - `scripe undo [--id <id>] [--force]` — Restore previous file state (child-process writes from `dotnet`/`pnpm`/`git` are not journaled)

---

## Complete Command Reference (11 Categories / 202 Commands)

> Categories and counts match `docs/scripe_cli_manifest.json` (`totalLeafCommands: 202`).

### 1. Scaffolding (7)

| Command | Tier | Description & Key Options |
|---|---|---|
| `scripe new-module <name>` | `GENERATIVE` | Full-stack 3-project backend + React MVVM module. Supports `--from-blueprint <file>`, `--backend-only`, `--frontend-only`, `--entity <name>`, `--with-no-entity`, `--no-cache`, `--no-cleaner-bg-service`, `--no-custom-fields`, `--with-webhooks`, `--idempotent`, `--lookup-provider`, `--import-export`, `--workspace-type`, `--context-scope`, `--feature-flag`, `--home-route`, `--platform-home-route`, `--required-permission`, `--color-hue`, `--workspace`, `--dry-run`. |
| `scripe new-feature [module] [entity]` | `GENERATIVE` | Full CRUD slice (18 backend + 10 frontend files). Supports `-p <props>`, `--from-blueprint <file>`, `--backend-only`, `--frontend-only`, `--no-controller`, `--no-cache`, `--no-cleaner-bg-service`, `--no-custom-fields`, `--with-webhooks`, `--idempotent`, `--lookup-provider`, `--lookup-display-field`, `--lookup-search-fields`, `--import-export`, `--requires-tenant-context`, `--requires-platform-context`, `--feature-flag`, `--paradigm`, `--state-machine`, `--with-mobile`, `--permission-preset`, `--no-tests`, `--dry-run`. |
| `scripe remove-module [name]` | `DESTRUCTIVE` | Unwire and delete module (`--last`, `--backend-only`, `--frontend-only`, `--dry-run`, `--confirm`). Protected: `Identity`, `_template`, `auth`, `docs`, `home`, `profile`, `system`. |
| `scripe remove-feature <module> <entity>` | `DESTRUCTIVE` | Remove CRUD entity across backend & frontend (`--backend-only`, `--frontend-only`, `--dry-run`, `--confirm`). |
| `scripe remove-bg-service <module>` | `DESTRUCTIVE` | Remove soft-delete cleanup background job (`--confirm`, `--dry-run`). |
| `scripe remove-pkg <target> <packages...>` | `DESTRUCTIVE` | Remove frontend (`pnpm`) or backend (`-m <Mod> -l <Layer>`) packages. |
| `scripe rebrand` | `OPERATIONAL` | Platform-wide rebrand (`-n <name>`, `--prefix`, `--domain`, `--skip-rename`, `--dry-run`, `--confirm`). |

### 2. Code Generation (29)

| Command | Description & Key Options |
|---|---|
| `scripe evolve-entity <mod> <entity>` | Append properties (`-p`) to existing entity & EF config (`--migrate`, `--dry-run`) |
| `scripe new-cqrs <mod> <name>` | AstraFlow command/query + handler returning `Result<T>` (`-t`, `-p`, `-r`, `-f`, `--row-version`, `--cache-invalidate`, `--idempotent`, `--naturally-idempotent`, `--exempt`, `--feature-flag`, `--no-feature-gate`) |
| `scripe new-event <mod> <event>` | Domain event (`INotification`) + logging handler (`-p`) |
| `scripe new-spec <mod> <entity>` | Ardalis Specification (`--filter`) |
| `scripe new-validator <mod> <cmd>` | FluentValidation validator (`-p`) |
| `scripe new-enum <mod> <name> <vals>` | Domain enum with explicit integer values |
| `scripe new-dto <mod> <entity>` | Response, ListResponse, CreateRequest, UpdateRequest DTOs (`-p`) |
| `scripe new-mapper <mod> <entity>` | AstraFlow mapping (`--generated` default or `--convention`) |
| `scripe new-repository <mod> <entity>` | Repository interface + EF Core implementation |
| `scripe new-service <mod> <name>` | Application service class |
| `scripe new-controller <mod> <entity>` | PBAC-secured REST controller returning `Result<T>` |
| `scripe new-middleware <name>` | ASP.NET Core middleware (`--wire`, `--stage`) |
| `scripe new-job <mod> <name>` | `IAutoRegisteredJob` background worker (`-s/--schedule`, `--cron`) |
| `scripe add-bg-service <mod>` | Add soft-delete cleanup background job to module |
| `scripe new-seeder <mod> <name>` | Idempotent database seeder + auto-wiring |
| `scripe new-contract <mod> <name>` | Cross-module read contract interface + summary record (`-p`) |
| `scripe new-state-machine <mod> <entity>` | Declarative state machine + xUnit tests (`--spec`, `-p`) |
| `scripe new-test <mod> <entity>` | xUnit + Moq/NSubstitute unit/integration test (`-t unit\|integration`) |
| `scripe new-integration-test <mod>` | `WebApplicationFactory` integration test project |
| `scripe new-hook <mod> <name>` | TanStack Query hook |
| `scripe new-component <mod> <name>` | `@core/ui/*` React component (`-t ui\|view\|form\|card\|list\|dialog`) |
| `scripe new-page <route>` | Native TanStack route with optional gate and manual permission registration (`--permission`) |
| `scripe new-zod-schema <mod> <entity>` | Create/update Zod schemas from Property DSL (`-p`) |
| `scripe new-zustand-store <mod> <name>` | Zustand v5 UI store (selection, search, filters) |
| `scripe new-storybook <mod> <component>` | Storybook CSF3 stories (including RTL Arabic) |
| `scripe new-e2e-spec <mod> <entity>` | Playwright CRUD + RTL + axe-core E2E spec (`--route`) |
| `scripe new-bloc <feature> [blocName]` | Flutter BLoC triad in `SCRIPE-Coach-App` |
| `scripe new-screen <feature> [screen]` | Flutter screen + widget (`--with-bloc`, `--with-repository`) |
| `scripe sync-api <url>` | OpenAPI/Swagger → TS types, Zod schemas, typed clients (`-m`, `--check`, `--tag`, `--prune`, `--json`) |

### 3. Database & RLS (25)

| Command | Tier | Description |
|---|---|---|
| `scripe db add-migration <name> -m <mod>` | `GENERATIVE` | Multi-DB migration across SqlServer, Oracle, PostgreSql (`-p`, `-e`, `--no-build`) |
| `scripe db update [migration]` | `OPERATIONAL` | Apply migrations (`-m <mod> \| --all`, `-p`, `-e`, `--confirm`, `--no-build`, `--show-errors`) |
| `scripe db remove-migration -m <mod>` | `OPERATIONAL` | Remove latest migration (`-p <provider>` or `--force` for all providers, `-e`, `--no-build`) |
| `scripe db diff` | `READ_ONLY` | Pre-build API host & check EF model vs migration snapshot drift (`-m`, `-p`, `--all-providers`, `-e`, `--no-build`) |
| `scripe db status` | `READ_ONLY` | Applied vs pending migrations (`-m`, `--all`, `-e`, `--json`) |
| `scripe db history` | `READ_ONLY` | Migration history timeline (`-m`) |
| `scripe db seed` | `OPERATIONAL` | Run seeders (`-m`, `--dev`, `--verify-idempotent`, `--dry-run`, `-e`) |
| `scripe db reseed` | `DESTRUCTIVE` | Roll back, reapply, and reseed (`-m \| --all`, `--dev`, `--confirm`, `-e`) |
| `scripe db reset` | `DESTRUCTIVE` | Reset module migrations and reseed (`-m \| --all`, `--confirm`, `-e`) |
| `scripe db backup` / `restore <file>` | `OPERATIONAL` | Physical `pg_dump`/`sqlcmd` backup & restore (`-m`, `--all`, `-o`, `--format`, `--tables`, `-e`, `--confirm`) |
| `scripe db list-backups` / `prune-backups` | `READ_ONLY`/`DESTRUCTIVE` | List backups or prune retention (`-o`, `--older-than`, `--keep`, `--confirm`) |
| `scripe db snapshot` / `export` / `generate-seed` | `READ_ONLY` | Schema snapshot, SQL DDL export (`dotnet ef dbcontext script`), or `IModuleDevDataSeeder` scaffold |
| `scripe db anonymize` / `db import <file>` | `READ_ONLY` | Strategy preview / file existence validation stubs (not yet full DB rewrite) |
| `scripe db outbox status\|replay\|purge` | `READ_ONLY`/`OP`/`DESTRUCTIVE` | Inspect, replay dead-letter, or purge processed Outbox/Inbox records (`-m`, `--all`, `--older-than`, `--confirm`) |
| `scripe db rls status` | `READ_ONLY` | Inspect active DB role privileges (`rolsuper`, `rolbypassrls`), mode, and table coverage (`-m \| --all`, `-e`, `--json`) |
| `scripe db rls apply` | `OPERATIONAL` | Idempotently apply provider RLS policies & `FORCE ROW LEVEL SECURITY` (`--mode off\|audit\|enforce`, `-m \| --all`, `--confirm`) |
| `scripe db rls verify` | `READ_ONLY` | Assert least-privilege role, 100% policy coverage, and fail-closed canary isolation (`-m \| --all`, `-e`, `--json`) |
| `scripe db rls setup-dev-role` | `OPERATIONAL` | Provision local `scripe_app` (`NOBYPASSRLS`) and `scripe_migrator` roles (blocked in Production) |

### 4. Build & Dev (14)

- `scripe build <backend|frontend|docs|mobile|cli|all>` (`--release`, `--no-restore`, `--apk`, `--ios`; `build cli` supports `--update`, `--clean`, `--pull`, `--studio`)
- `scripe dev <backend|frontend|docs|all>` (`--no-browser`, `-p`, `--backend-port`, `--docs-port`, `-e`)
- `scripe start <target>` (`--no-browser`, `--published`, `-p`, `--backend-port`, `--docs-port`, `-e`)
- `scripe install [target]` (`--frozen`), `scripe restore [target]` (`--frozen`), `scripe clean [target]` (`--deep`, `--dry-run`)

### 5. Quality & Verification (8)

| Command | Description & Key Options |
|---|---|
| `scripe check` | Universal gate: `oxlint`/`Roslynator` + `CSharpier` + build + test + locales + EF diff (`--quick`, `--fix`, `--changed`, `--base <ref>`, `--verify-seed`, `--skip-db-diff`, `-e`, `--json`) |
| `scripe lint [target]` | Lint TS (`oxlint`), C# (`Roslynator`), or mobile (`dart analyze`) (`--fix`, `--changed`, `--base <ref>`, `--oxc`, `--roslynator`, `--dry-run`) |
| `scripe format [target]` | Format TS (`oxfmt`/`oxlint`), C# (`CSharpier`), or mobile (`dart format`) (`--check`, `--changed`, `--base <ref>`, `--csharpier`, `--dry-run`) |
| `scripe arch-check` | Architecture & security compliance auditor — **99 rules** (`--target`, `--depth`, `-m`, `--exclude`, `--rules`, `--changed`, `--base <ref>`, `--export`, `-o`, `--fix`, `--json`) |
| `scripe test [target]` | Run backend (.NET), frontend (Vitest), or all suites (`-a/--all`, `--coverage`, `--watch`, `--verbose`) |
| `scripe e2e [suite]` | Run Playwright E2E (`--headed`, `--ui`, `--debug`, `--update-snapshots`, `--project <browser>`) |
| `scripe analyze [target]` | Bundle/dependency size analysis (`--size`, `--deps`) |
| `scripe storybook` | Launch or build Storybook (`--build`, `--port`) |

### 6. Infrastructure & Operations (29)

- **AstraFlow version** — Use the `AstraFlow.Cli` pin in `SCRIPE-Backend/Directory.Packages.props` for .NET 10 and match the root `.config/dotnet-tools.json` manifest. Check with `scripe astraflow versions` before running `scripe astraflow update --dry-run`. Generated projects inherit central versions.
  - In a SCRIPE checkout, `install` and `update` restore all tools in the reviewed root manifest. The CLI and report workflows run `dotnet tool run astraflow` from that root. A missing or conflicting pin blocks dispatch. Change both manifests through review before upgrading or removing the local tool.
  - Outside a managed checkout, standalone global installs and updates require an explicit stable `--tool-version X.Y.Z` and refuse downgrades. Only a standalone global tool supports `uninstall`.
- **AstraFlow CLI Suite (17 commands):** `scripe astraflow <install|update|uninstall|status|versions|doctor|inspect|validate|report|diff|graph|scan|baseline|baselines|compare|export|run>` — manages pinned `AstraFlow.Cli`, generates handler/mapping reports & Mermaid/DOT graphs, detects MediatR/AutoMapper leftovers, and compares JSON baselines (`--fail-on-change`).
- **Docker Compose (5 commands):** `scripe docker <up|down|build|logs|status>` (`--monolith`, `--observability`, `--monitoring`, `--all`, `-d`, `-f`, `-v`, `--no-cache`, `--follow`, `--tail`, `--json`).
- **Config & Runtime (7 commands):** `scripe config <show|get|set|reset>`, `scripe health [url]` (`--ready`, `--watch`, `--json`), `scripe logs <source> [service]` (`--level`, `--since`, `--json`), `scripe release <type>` (`--tag`, `--changelog-only`, `--dry-run`).

### 7. Enterprise & Environment (16)

- **Environment & Secrets (4):** `scripe env init` (`--force`), `scripe env validate` (`--backend`, `--json`), `scripe env generate` (`-s`, `-o`, `--essential`, `--all`, `--production`, `--development`, `--example`, `--local`, `-f`, `-b`, `--fullstack`), `scripe secrets generate` (`--jwt`, `--aes`, `--csrf`, `--relay`, `--certs`, `-k`, `--all`, `-t`, `--apply`, `--env`, `--dotenv`, `--audit`, `--force`, `--json`).
- **Localization (6):** `scripe validate-locales` (`--docs`, `-m`, `--fix`, `--deep`, `--missing`, `--unused`, `--report`), `scripe locale add <lang>` (`--docs`), `scripe locale sync` (`--docs`, `-m`), `scripe locale stats`, `scripe locale fix-undefined`, `scripe locale export`.
- **Cache & Packages (6):** `scripe cache <flush|clear|stats>`, `scripe audit [target]` (`--fix`, `--json`), `scripe outdated [target]`, `scripe deps [target]` (`-m`, `--tree`, `--json`).

### 8. Cryptographic Lifecycle (6)

- `scripe crypto status` (`-e`, `-t <tenantCode>`, `--json`) — Inspect platform keyring & tenant encryption status
- `scripe crypto verify` (`-e`, `-t`, `-s <count>`) — Verify binary Magic Frame v2 payload & auth tag integrity
- `scripe crypto rotate` (`-e`, `-t`, `-p/--platform`, `-r <reason>`, `--rewrap`, `--dry-run`) — Rotate tenant or platform key
- `scripe crypto rewrap` (`-e`, `-t`, `-b <batch>`, `--cancel`, `--dry-run`) — Zero-downtime DB rewrap migration
- `scripe crypto all` (`-e`, `-t`) — Run full crypto verification & health pipeline
- `scripe crypto revoke` (**DESTRUCTIVE**, `-t`, `-v/-k <version>`, `-e`, `--confirm`) — Emergency revocation of compromised key

### 9. Documentation Engine (13)

- `scripe docs sync` (`--clean`, `--dry-run`, `--watch`, `--category`, `--scope`, `--lang <code|all>`, `--parallel`, `--no-readme`, `--force`, `--no-health`, `--json`)
- `scripe docs validate` (`--strict`, `--fix`, `--category`, `--scope`, `--lang`, `--json`)
- `scripe docs coverage`, `scripe docs health`, `scripe docs stats`, `scripe docs list`, `scripe docs search <query>`, `scripe docs diff`, `scripe docs open <slug>`
- `scripe docs new <category> <slug>`, `scripe docs export` (`--format md|html|pdf|docx`, `--book`, `--toc`, `--cover`, `--theme`), `scripe docs clean`, `scripe docs ci` (`--fail-on-drift`, `--fail-on-orphans`, `--fail-on-coverage`, `--fail-on-health`)

### 10. Diagnostics & Introspection (54)

Includes `info`, `doctor`, `list <type>`, `graph`, `stats`, `diff`, `inspect`, `unused`, `complexity`, `coverage merge`, `search`, `open`, `benchmark`, `changelog`, `ci-pipeline`, `publish`, `init-contributor`, `report`, `trace`, `add` (`add-pkg`), `undo`, `verify-codegen`, `gen-preview`, `eval-agent`, `mobile check`, `skill list`, `skill find`, `pr create`, `pr status`, `blueprint init`, `blueprint validate`, `catalog discover`, `catalog diff`, `catalog sync`, `tenant list/clone/export/verify`, `feature list/toggle`, `theme list/current/preview/set`, `webhook test`, `license check`, `secret-scan`, `cors check`, `permissions audit`, `outbox status/replay/purge`, `scaffold full`.

### 11. Studio Visual UI (1)

- `scripe studio [build]` (`--dev`, `--no-browser`, `--port`, `--engine-port`) — Launch or build SCRIPE Studio (`:4200` UI / `:4201` Engine).

---

## Architecture Compliance (`scripe arch-check` — 99 Rules)

Enforces **50 Backend rules (`BE-000`–`BE-051`)**, **44 Frontend rules (`FE-001`–`FE-047`)**, and **5 Mobile rules (`MO-001`–`MO-005`)** across Clean Architecture, Modular Monolith boundaries, Security, Multi-DB parity, Tailwind CSS 4.3.5 contrast, RTL layout, and React 19 / TanStack Query v5 safety.

Use `scripe arch-check --target frontend --rules FE-020 --changed --base origin/development` to review files touched on your branch, including shared UI and module files outside feature src directories. Omit the change filters to see the full inventory. The warning flags files over 300 lines, including previously oversized files touched by a change. Inspect mixed responsibilities before splitting a file. Keep the shared API stable, test both language directions and compare actual runtime behavior before claiming a performance improvement.

See the complete rule reference in **[docs/arch-check-rules.md](docs/arch-check-rules.md)**.

---

## Property Syntax DSL (`-p`)

```text
Name:Type[:modifier1][:modifier2]...
```

- **Types:** `string`, `int`, `long`, `decimal`, `double`, `float`, `bool`/`boolean`, `datetime`, `guid`, `FK:TargetEntity`, `enum(Val1|Val2|Val3)`
- **Nullable / Array:** `Type?`, `Type[]`
- **Modifiers:** `required`, `max(N)`, `min(N)`, `maxLength(N)`, `minLength(N)`, `email`, `url`, `default(V)`, `unique`, `index`, `searchable`, `filterable`, `sortable`, `pii`

---

## Templates (111 Handlebars Files)

Bundled at build time by `@scripe/codegen` (`scripts/bundle-templates.mjs`):
- `templates/backend/module/` (**45 files**)
- `templates/backend/feature/` (**29 files**)
- `templates/frontend/module/` (**20 files**)
- `templates/frontend/feature/` (**17 files**)

---

## Architecture & Testing

```text
scripe-cli/
├── bin/scripe.ts                 # Entry point + global options + Undo Journal hook
├── docs/                         # scripe_cli_manifest.json, arch-check-rules.md, shared-foundations-generation.md, rules/
├── scripts/export-manifest.ts    # Regenerates manifest JSON in docs/ and .agents/skills/
├── src/
│   ├── registrars/               # 11 domain registrars + index.ts
│   ├── commands/                 # Command handlers & 99-rule arch-check engine
│   ├── generators/               # Code & docs generators
│   ├── parsers/                  # Property DSL & solution parsers
│   ├── ui/                       # 20-theme terminal UI engine
│   ├── evals/                    # Agent capability benchmark suite (`eval-agent`)
│   └── utils/                    # journal.ts, git-changed-files.ts, runner.ts, resolve-environment.ts
├── templates/                    # 111 Handlebars templates
└── tests/                        # 76 Vitest suites
```

```bash
pnpm --dir SCRIPE-Dev-Tools/scripe-cli build          # Compile TypeScript
pnpm --dir SCRIPE-Dev-Tools/scripe-cli test           # Run 76 Vitest test suites
pnpm --dir SCRIPE-Dev-Tools/scripe-cli lint           # Run oxlint
pnpm --dir SCRIPE-Dev-Tools/scripe-cli export:manifest # Sync scripe_cli_manifest.json
```

## Operations frontend

Run `scripe dev frontend` for Vite on port 3000. Use `--port 3001` for an alternate port and configure backend CORS accordingly. The docs portal on 3002 and Studio retain their own Next.js tooling.

Run scaffold commands from the SCRIPE workspace root. Keep views in the feature sub-module. New pages are native `createFileRoute` entries under `src/routes/_modules`, alongside existing leaf and index routes. For example, `scripe new-page "billing/invoices/[id]" --permission Billing.View` creates `src/routes/_modules/billing/invoices/$id/index.tsx`. The shared pathless layout is excluded from the public URL and permission keys. Wire the localized view, destination manifest, backend menu and PAGE_PERMISSIONS. The optional permission gate does not grant access. Use `src/shell` for shared layouts and loading boundaries. Vite generates the ignored `src/routeTree.gen.ts` on dev and build. From SCRIPE-Frontend, `pnpm routes:generate` runs TanStack generation alone. Both `pnpm typecheck` and `pnpm test` regenerate automatically. The CLI delegates frontend tests to that package script. On older frontend checkouts run `pnpm build` before type checking. Never hand-edit or stage generated output.

Use `VITE_` for public browser settings. Rename old public keys in local and CI profiles, preserving the suffix and its case. Keep relay secrets and internal URLs server-side. Run `scripe build frontend` and deploy `dist/` together with `build-server/host.mjs`. Run `scripe start frontend` with runtime configuration and a trusted proxy only when the proxy boundary has been verified.
