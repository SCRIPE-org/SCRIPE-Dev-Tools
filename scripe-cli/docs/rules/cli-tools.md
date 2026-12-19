---
trigger: always_on
description: "Universal SCRIPE CLI reference covering all 202 executable leaf commands, safety tiers, and property DSL."
---

# SCRIPE CLI Reference & Toolchain Manual

> **MANDATORY POLICY: CLI-FIRST. ARCHITECTURE-ALWAYS. EVIDENCE-REQUIRED.**  
> If an operation can be performed by `scripe <cmd>`, agents **MUST** execute the command rather than writing boilerplate files or configs manually.  
> The CLI guarantees strict architectural compliance, namespace isolation, DI auto-wiring, and multi-DB schema safety.

---

## 1. Invocation & Global Options

Run from monorepo root:
```bash
scripe <command> [subcommand] [arguments] [options]
```
*(Fallback if binary is unlinked: `node SCRIPE-Dev-Tools/scripe-cli/dist/bin/scripe.js <command>`)*

### Global Flags (Supported Across Commands)
| Option | Description |
|---|---|
| `--dry-run` | Preview files created/modified without writing to disk |
| `--confirm`, `-y`, `--force` | Bypass interactive confirmation prompts for non-destructive operations. PROHIBITED for Tier 4 (DESTRUCTIVE) commands in automated agent runs without explicit developer authorization in the user prompt. |
| `--json` | Emit structured JSON output for machine parsing and CI |
| `--backend-only` | Restrict scaffolding or codegen to .NET backend |
| `--frontend-only` | Restrict scaffolding or codegen to Vite frontend |
| `-q, --quiet` | Suppress non-essential warnings, decorative banners, and scorecard summaries |
| `--verbose` | Enable verbose diagnostic logging and telemetry streams |

### Safety Classification Tiers
1. **`READ_ONLY`** (e.g. `list`, `info`, `doctor`, `db status`, `arch-check`, `test`, `audit`): Safe to run unconditionally.
2. **`GENERATIVE_MUTATING`** (e.g. `new-module`, `new-feature`, `evolve-entity`, `new-event`): Creates new code assets; automatically tracked by the Undo Journal.
3. **`OPERATIONAL_MUTATING`** (e.g. `build`, `dev`, `db update`, `db seed`, `crypto rotate`): Changes operational or runtime state.
4. **`DESTRUCTIVE`** (e.g. `db reset`, `remove-module`, `remove-feature`, `crypto revoke`, `db outbox purge`): **Requires explicit user authorization before execution.** Never run silently. Automated agents are strictly prohibited from passing `--confirm`, `-y`, or `--force` to bypass prompts on Tier 4 commands unless the user prompt explicitly authorizes the specific destructive operation.

---

## 2. Command Catalog by Domain (202 Commands)

### 2.1 Scaffolding & System Architecture (7 commands)
| Command | Syntax | Safety Tier | Description |
|---|---|---|---|
| `new-module` | `scripe new-module <Name> [--backend-only\|--frontend-only]` | GENERATIVE | Scaffold 3-project backend + frontend sub-module with DI auto-wiring |
| `new-feature` | `scripe new-feature <Mod> <Entity> -p "<props>" [--api\|--ui\|--state-machine]` | GENERATIVE | Generate end-to-end CRUD stack across backend and frontend |
| `evolve-entity` | `scripe evolve-entity <Mod> <Entity> -p "<newProps>" [--migrate]` | GENERATIVE | Safely append properties to entity, update EF configs, DTOs, and frontend |
| `remove-module` | `scripe remove-module <Mod> [--confirm\|--last]` | DESTRUCTIVE | Unwire and remove a module completely (**User authorization required**) |
| `remove-feature` | `scripe remove-feature <Mod> <Entity> [--confirm]` | DESTRUCTIVE | Remove entity, handlers, EF configs, and frontend sub-module components |
| `rebrand` | `scripe rebrand <NewPlatformName> [--confirm]` | OPERATIONAL | Safely rebrand platform naming across monorepo |
| `undo` | `scripe undo [--list\|--id <id>\|--dry-run\|--force]` | OPERATIONAL | Revert generator/scaffolding changes tracked in `.scripe/undo/<id>/manifest.json` |

### 2.2 Code Generation & DDD Tactical Primitives (26 commands)
| Command | Syntax | Description |
|---|---|---|
| `new-event` | `scripe new-event <Mod> <Event> -p "<props>"` | Domain event + AstraFlow notification handler |
| `new-spec` | `scripe new-spec <Mod> <Entity> --filter "<fields>"` | Ardalis specification filter query |
| `new-validator` | `scripe new-validator <Mod> <Cmd> -p "<rules>"` | FluentValidation rules class with safe naming |
| `new-enum` | `scripe new-enum <Mod> <Name> "<Val1,Val2>"` | Domain enum with explicit integer indices |
| `new-dto` | `scripe new-dto <Mod> <Name> -p "<props>"` | Application request/response DTOs |
| `new-mapper` | `scripe new-mapper <Mod> <Entity> [--generated|--convention]` | AstraFlow compile-time mapper by default; opt into convention mapping when needed |
| `new-state-machine`| `scripe new-state-machine <Mod> <Entity> -p "<states>"` | Stateless workflow engine for lifecycle stages |
| `new-contract` | `scripe new-contract <Mod> <Interface>` | Inter-module synchronous contract interface |
| `new-job` | `scripe new-job <Mod> <Name> [--cron "<cron>"]` | `IAutoRegisteredJob` worker with DI auto-wiring |
| `new-controller` | `scripe new-controller <Mod> <Entity>` | ASP.NET Core API controller returning `Result<T>` |
| `new-cqrs` | `scripe new-cqrs <Mod> <Name> [--type cmd\|query]` | AstraFlow CQRS command/query + handler pair |
| `new-middleware` | `scripe new-middleware <Name> [--wire]` | ASP.NET Core request pipeline middleware |
| `new-hook` | `scripe new-hook <Mod> <useName>` | TanStack Query hook with React 19 safety |
| `new-component` | `scripe new-component <Mod> <Name> [--type view\|comp]` | UI component using `@core/ui/*` primitives |
| `new-page` | `scripe new-page <route> [--permission <perm>]` | Native TanStack file route with an optional permission gate |
| `new-zod-schema` / `new-zustand-store` | `scripe new-zod-schema <Mod> <Entity>` / `new-zustand-store <Mod> <Name>` | Frontend Zod v4 schema & Zustand v5 UI store |
| `new-e2e-spec` / `new-storybook` | `scripe new-e2e-spec <Mod> <Entity>` / `new-storybook <Mod> <Comp>` | Playwright E2E spec & CSF3 Storybook story |
| `new-bloc` / `new-screen` | `scripe new-bloc <Feat> [Bloc]` / `new-screen <Feat> [Screen]` | Flutter BLoC triad & screen (`SCRIPE-Coach-App`) |
| `sync-api` | `scripe sync-api <url> -m <Mod>` | Generate TypeScript client, Zod schemas, and types |
| `add-bg-service` | `scripe add-bg-service <Mod> <WorkerName>` | Register background worker in module host |
| `remove-bg-service`| `scripe remove-bg-service <Mod> <WorkerName>` | Remove background worker and unwire host |

### 2.3 Database Lifecycle & Multi-DB Management (21 commands)
| Command | Syntax | Safety Tier | Description |
|---|---|---|---|
| `db add-migration`| `scripe db add-migration <Name> -m <Mod> [-p Provider]` | GENERATIVE | Multi-DB EF migration (SQL Server, Oracle, PG) |
| `db update` | `scripe db update [-m <Mod> [--no-build] \| --all]` | OPERATIONAL | Apply pending EF migrations across schemas |
| `db remove-migration`| `scripe db remove-migration -m <Mod>` | OPERATIONAL | Roll back latest pending migration file |
| `db status` | `scripe db status [--all \| -m <Mod>]` | READ_ONLY | Show applied vs pending migrations per schema |
| `db diff` | `scripe db diff [-m <Mod>] [-p <Provider>] [--all-providers] [-e <env>] [--no-build]` | READ_ONLY | Pre-builds API host once (unless `--no-build`) and inspects EF Core model vs migration snapshot drift |
| `db seed` | `scripe db seed [--dev] [-m <Mod>]` | OPERATIONAL | Execute module seeders (`--dev` non-production only) |
| `db reseed` | `scripe db reseed -m <Mod> [--dev] --confirm` | DESTRUCTIVE | **Explicit auth required:** rollback, re-apply, re-seed (non-production only) |
| `db reset` | `scripe db reset -m <Mod> [--dev] --confirm` | DESTRUCTIVE | **Explicit auth required:** rollback, re-apply, re-seed |
| `db backup` | `scripe db backup [--all -e <env> \| -m <Mod>]` | OPERATIONAL | Create timestamped SQL/dump database backup |
| `db restore` | `scripe db restore <file> -e <env>` | OPERATIONAL | Restore database schema and data from backup |
| `db list-backups` | `scripe db list-backups` | READ_ONLY | List available backup snapshots |
| `db prune-backups`| `scripe db prune-backups [--keep <N>]` | DESTRUCTIVE | Prune old backup files |
| `db outbox status`| `scripe db outbox status [-m <Mod>]` | READ_ONLY | Inspect unprocessed Outbox/Inbox events |
| `db outbox replay`| `scripe db outbox replay [-m <Mod>]` | OPERATIONAL | Replay failed or poisoned outbox messages |
| `db outbox purge` | `scripe db outbox purge [-m <Mod>] --confirm` | DESTRUCTIVE | **Explicit auth required:** Purge processed outbox messages past retention |
| `db rls status` | `scripe db rls status [-m <Mod>\|--all] [-e <env>] [--json]` | READ_ONLY | Inspect Multi-DB RLS policy coverage and runtime role privilege posture |
| `db rls apply` | `scripe db rls apply [-m <Mod>\|--all] [-e <env>] [--mode off\|audit\|enforce] [--dry-run] [--confirm]` | OPERATIONAL | Idempotently apply provider RLS policies and `FORCE ROW LEVEL SECURITY` (`--confirm` required in Production) |
| `db rls verify` | `scripe db rls verify [-m <Mod>\|--all] [-e <env>] [--json]` | READ_ONLY | Verify runtime role (`rolsuper=false`, `rolbypassrls=false`), 100% policy coverage, and canary fail-closed isolation |
| `db rls setup-dev-role` | `scripe db rls setup-dev-role [-e <env>] [--dry-run]` | OPERATIONAL | Provision local dev `scripe_app` (`NOSUPERUSER NOBYPASSRLS`) and `scripe_migrator` roles (non-production only) |

### 2.4 Cryptographic Lifecycle & Key Management (6 commands)
| Command | Syntax | Safety Tier | Description |
|---|---|---|---|
| `crypto status` | `scripe crypto status` | READ_ONLY | Display current active key versions, algorithms, and validity |
| `crypto rotate` | `scripe crypto rotate [--key-type <type>]` | OPERATIONAL | Generate next-generation encryption keys |
| `crypto rewrap` | `scripe crypto rewrap -m <Mod> <Entity>` | OPERATIONAL | Re-encrypt existing database records under new key |
| `crypto verify` | `scripe crypto verify` | READ_ONLY | Test encryption/decryption roundtrip and HMAC integrity |
| `crypto revoke` | `scripe crypto revoke -t <Tenant> -v <Version>\|--key-version <Version> --confirm` | DESTRUCTIVE | **Explicit auth required:** Revoke compromised key |
| `crypto all` | `scripe crypto all` | OPERATIONAL | Run full cryptographic audit and validation |

### 2.5 Build, Dev & Run Execution (13 commands)
| Command | Syntax | Description |
|---|---|---|
| `build` | `scripe build <backend\|frontend\|docs\|mobile\|all>` | Compile targeted projects with 0 errors |
| `dev` | `scripe dev <backend\|frontend\|docs\|all> [--no-browser]` | Launch dev servers (Docs Portal runs on `:3002`) |
| `start` | `scripe start <backend\|frontend\|all> [--published]` | Launch production release builds |
| `install` | `scripe install` | Restore monorepo NuGet and pnpm dependencies |
| `restore` | `scripe restore [--frozen]` | Clean restore package locks |
| `clean` | `scripe clean [--deep] [--dry-run]` | Purge build artifacts (`bin`, `obj`, `.next`, `dist`) |

### 2.6 Quality, Testing & Architectural Gates (8 commands)
| Command | Syntax | Safety Tier | Description |
|---|---|---|---|
| `test` | `scripe test [backend\|frontend\|--all] [--watch]` | READ_ONLY | Run unit and integration test suites |
| `check` | `scripe check [--quick\|--fix] [--changed] [--base <ref>]` | READ_ONLY | **Universal Gate:** oxlint/Roslynator + CSharpier + build + test + locales + EF diff (`--changed` scopes to PR/branch diff) |
| `lint` | `scripe lint [frontend\|backend\|docs] [--fix] [--dry-run]` | READ_ONLY | Static code analysis (`oxlint` for TS, `Roslynator` for C#) |
| `format` | `scripe format [frontend\|backend\|docs] [--check] [--dry-run] [--changed] [--base <ref>]` | OPERATIONAL | Deterministic formatting via `CSharpier` (C#) and `oxlint --fix` (TS); use `--changed` for PR-scoped runs |
| `arch-check` | `scripe arch-check [--target all\|frontend\|backend\|mobile] [--changed --base <ref>] [--json]` | READ_ONLY | Validate 99 Clean Architecture, security & naming rules |
| `e2e` | `scripe e2e [--headed\|--ui\|--project <browser>] [suite]` | READ_ONLY | Run Playwright end-to-end browser tests |
| `analyze` | `scripe analyze frontend` | READ_ONLY | Vite bundle size report |
| `storybook` | `scripe storybook [--build]` | READ_ONLY | Launch or compile Storybook component catalog |

### 2.7 Enterprise, Environment & Package Management (15 commands)
| Command | Syntax | Description |
|---|---|---|
| `locale add` | `scripe locale add <lang> [-m <Mod>]` | Scaffold new translation dictionary |
| `locale sync` | `scripe locale sync [-m <Mod>]` | Sync missing keys between EN and AR |
| `validate-locales`| `scripe validate-locales [--docs] [--fix]` | Verify EN/AR key parity across modules and docs |
| `env init` | `scripe env init` | Initialize `.env` and `appsettings.json` from templates |
| `env validate` | `scripe env validate` | Verify required environment variables and secrets |
| `secrets generate`| `scripe secrets generate [--relay\|--certs\|--dotenv\|--apply\|--env]` | Generate all 1st-party cryptographic keys, HMAC secrets, and X.509 PFX certificates |
| `tenants list` | `scripe tenants list` | List provisioned database tenants |
| `cache stats` | `scripe cache stats` | Inspect Redis cache metrics and hit rates |
| `cache clear` | `scripe cache clear` | Flush cache partitions |
| `audit` | `scripe audit [frontend] [--fix] [--json]` | Dependency vulnerability scan |
| `outdated` | `scripe outdated [frontend\|backend]` | Check for outdated NuGet or npm packages |
| `deps` | `scripe deps [frontend\|backend]` | Display dependency dependency trees |
| `add-pkg` | `scripe add-pkg <frontend\|backend> <pkg>` | Add vetted package dependency |
| `remove-pkg` | `scripe remove-pkg <frontend\|backend> <pkg>` | Remove package dependency safely |

### 2.8 Infrastructure, Docker & Observability (12 commands)
| Command | Syntax | Description |
|---|---|---|
| `docker up` | `scripe docker up [-d] [--service <svc>]` | Start Docker Compose service stack |
| `docker down` | `scripe docker down [--volumes]` | Stop Docker Compose services |
| `docker build` | `scripe docker build` | Build container images |
| `docker logs` | `scripe docker logs <service>` | Stream container logs |
| `docker status` | `scripe docker status` | Check container health and runtime status |
| `release` | `scripe release <patch\|minor\|major>` | Monorepo version bump and changelog generation |
| `health` | `scripe health [url] [--ready\|--watch\|--json]` | Probe `/health` (liveness) or `/health/ready` (readiness) (default: `http://localhost:5035`) |
| `logs` | `scripe logs <backend\|frontend>` | Stream unified application logs |
| `config` | `scripe config [get\|set\|list\|reset]` | Manage CLI settings and diagnostic flags |
| `astraflow` | `scripe astraflow <install\|update\|status\|versions\|doctor\|inspect\|validate\|report\|diff\|graph\|scan\|baseline\|baselines\|compare\|export\|run>` | Manage AstraFlow.Cli, graphs, and baselines (17 cmds) |

### 2.9 Documentation Portal (`SCRIPE-Docs-Portal`) (13 commands)
| Command | Syntax | Description |
|---|---|---|
| `docs sync` | `scripe docs sync [--category <c>] [--lang <code\|all>]` | Sync Docs Portal TypeScript into Markdown & READMEs |
| `docs validate` / `coverage` / `health` | `scripe docs <validate\|coverage\|health\|stats\|list\|search\|diff\|open\|new\|export\|clean\|ci>` | Docs audit, search, PDF/DOCX/HTML export, and CI checks |

### 2.10 Diagnostics & Introspection (45 commands / discovery types)
| Command | Syntax | Description |
|---|---|---|
| `info` | `scripe info [--json]` | Platform information dashboard |
| `doctor` | `scripe doctor [--full] [--fix]` | Diagnostics and toolchain prerequisite check |
| `list modules` | `scripe list modules` | List registered backend and frontend modules |
| `list features`| `scripe list features <Mod>` | List features and entities inside a module |
| `list routes` | `scripe list routes` | List registered public TanStack paths |
| `list permissions`| `scripe list permissions`| List all PBAC permission constants |
| `list endpoints`| `scripe list endpoints` | List all registered REST API endpoints |
| `list events` | `scripe list events` | List domain events and AstraFlow handlers |
| `list seeders` | `scripe list seeders` | List database seeders |
| `list middleware`| `scripe list middleware` | List ASP.NET Core pipeline middleware |
| `list bg-jobs` | `scripe list bg-jobs` | List registered background workers |
| `blueprint` / `catalog` | `scripe blueprint <init\|validate>` / `scripe catalog <discover\|diff\|sync>` | Reverse-engineer blueprints & reconcile essential DB catalogs |
| `pr` / `theme` / `skill` / `mobile` | `scripe pr <create\|status>` / `theme <list\|current\|preview\|set>` / `skill <list\|find>` / `mobile check` | PR automation, 20 themes, skill search, Flutter checks |
| `eval-agent` / `verify-codegen` | `scripe eval-agent [--suite <s>]` / `scripe verify-codegen [--quick]` | Agent eval benchmark & 3-layer codegen verification |

### 2.11 Studio Visual UI (1 command)
| Command | Syntax | Description |
|---|---|---|
| `studio` | `scripe studio [build] [--dev] [--port 4200]` | Launch SCRIPE Studio visual development UI |

---

## 3. Property DSL Syntax (`-p` / `--properties`)

The `-p` flag accepts a space-separated or comma-separated list of field definitions:
```
Syntax: <Name>:<Type>[:<modifier1>[:<modifier2>...]]
```

### Supported Types
- `string`, `int`, `decimal`, `bool`, `datetime`, `guid`, `enum(Val1,Val2,Val3)`
- Arrays: `<Type>[]` (e.g. `string[]`)
- Nullable: `<Type>?` (e.g. `decimal?`, `datetime?`)

### Supported Modifiers
- `required` / `optional`
- `max(N)` / `min(N)` (e.g. `max(100)`)
- `email`, `phone`, `url`
- `default(V)` (e.g. `default(true)`, `default(0)`)
- `searchable` (generates Ardalis query predicate)
- `index` / `unique` (generates EF database index)

### Example Invocation
```bash
scripe new-feature Venue Court -p "Name:string:required:max(100):searchable SurfaceType:enum(Hard,Clay,Grass):required HourlyRate:decimal:required IsIndoor:bool:default(false) Capacity:int?"
```

---

## 4. Universal Verification Protocol

After ANY code changes, agents MUST execute this verification sequence:
```bash
# 1. Verification of backend compilation
scripe build backend

# 2. Verification of frontend compilation
scripe build frontend

# 3. Architectural Boundary Gate (must report 0 errors)
scripe arch-check

# 4. Universal Integrity Check (full repo, or PR-scoped with --changed [--base <ref>])
scripe check --quick
# PR branch with untouched upstream baseline drift:
# scripe check --quick --changed --base origin/development
```
