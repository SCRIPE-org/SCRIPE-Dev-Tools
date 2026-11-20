# 🛠️ SCRIPE Developer Tools

> **v3.5.0** — The complete developer toolchain for the SCRIPE modular monolith platform.

This directory contains two interconnected tools that power the entire SCRIPE development workflow — from scaffolding a new module, to running migrations across 3 database providers, to monitoring production health.

---

## Table of Contents

- [Overview](#overview)
- [How They Work Together](#how-they-work-together)
- [Quick Start](#quick-start)
- [CLI: Complete Command Reference](#cli-complete-command-reference)
  - [Module & Feature Lifecycle](#1-module--feature-lifecycle)
  - [Granular Code Generators](#2-granular-code-generators)
  - [Database Lifecycle](#3-database-lifecycle)
  - [Build & Dev Servers](#4-build--dev-servers)
  - [Production Servers](#5-production-servers)
  - [Code Quality & CI](#6-code-quality--ci)
  - [Architecture Intelligence](#7-architecture-intelligence)
  - [Enterprise & DevOps](#8-enterprise--devops)
  - [Security & Compliance](#9-security--compliance)
  - [Package Management](#10-package-management)
  - [Docker Management](#11-docker-management)
  - [Environment & Secrets](#12-environment--secrets)
  - [Diagnostics & Info](#13-diagnostics--info)
  - [Localization](#14-localization)
  - [Testing & E2E](#15-testing--e2e)
  - [Release & Rebranding](#16-release--rebranding)
- [Studio: Complete Feature Reference](#studio-complete-feature-reference)
  - [Pages & UI](#studio-pages--ui)
  - [Engine API Endpoints](#studio-engine-api-endpoints)
  - [Command Palette](#studio-command-palette)
  - [WebSocket Protocol](#studio-websocket-protocol)
- [Configuration System Deep Dive](#configuration-system-deep-dive)
  - [Backend Config Priority Chain](#backend-config-priority-chain)
  - [appsettings.json → .env Conversion](#appsettingsjson--env-conversion)
  - [Secret Detection (Auto-Masking)](#secret-detection-auto-masking)
- [Property Syntax DSL](#property-syntax-dsl)
- [Technology Stack](#technology-stack)
- [Build Verification](#build-verification)

---

## Overview

| Tool | Path | Description | Detailed Docs |
|---|---|---|---|
| **scripe-cli** | `tools/scripe-cli/` | Command-line interface with **110+ commands** across 14 categories for scaffolding, builds, migrations, architecture intelligence, enterprise ops, and security compliance | [scripe-cli/README.md](./scripe-cli/README.md) (2,132 lines) |
| **scripe-studio** | `tools/scripe-studio/` | Visual developer dashboard with **122 API endpoints**, real-time WebSocket command streaming, 19 route pages, and a premium Next.js 15 UI | [scripe-studio/README.md](./scripe-studio/README.md) (1,166 lines) |

---

## How They Work Together

```
┌─────────────────────────────────────────────────────────────────┐
│                    Developer Interaction                        │
│                                                                 │
│   Terminal (CLI)                  Browser (Studio UI)            │
│   ─────────────                  ──────────────────             │
│   $ scripe new-module Products   http://localhost:4200           │
│        │                              │                         │
│        ▼                              ▼                         │
│   scripe CLI binary              Studio Engine (Express)        │
│   (Commander.js)                 port 4201                      │
│        │                              │                         │
│        ▼                              ▼                         │
│   child_process.spawn ◄──────── executeCommand()                │
│        │                              │                         │
│        ▼                              ▼                         │
│   File system operations         Socket.io streaming            │
│   .NET / pnpm / docker          Real-time output → UI           │
│                                                                 │
│   Shared: scripe.config.json, appsettings.json, .env files     │
└─────────────────────────────────────────────────────────────────┘
```

### Architecture

- The **CLI** is the core engine — it performs all file operations, scaffolding, builds, migrations, and code generation directly.
- **Studio** wraps the CLI with a visual UI. Every button click in Studio translates to a CLI command execution via the Engine.
- The **Engine** (Express + Socket.io + SQLite) acts as a secure proxy: it validates session tokens, sanitizes inputs, and streams command output back to the UI in real-time.
- Both tools share the same `scripe.config.json` for project structure discovery.

### What You Can Do in Studio That You Can't in CLI

Studio adds these capabilities on top of the CLI:

| Feature | CLI | Studio |
|---|---|---|
| Execute any command | ✅ | ✅ (via Engine proxy) |
| Real-time streaming output | Terminal only | WebSocket to browser |
| Command history with search | `history` command | SQLite + searchable UI |
| Health score monitoring | — | Live 0-100 score with sparkline |
| Activity feed | — | Live-updating action stream |
| Confirmation dialogs | Terminal prompts | 3-tier visual system (Info/Warning/Critical) |
| Module dependency graph | Text output | Mermaid visualization |
| Command palette | — | Ctrl+K with 75 entries |

---

## Quick Start

### CLI Setup

```bash
cd tools/scripe-cli
npm install
npm run build
npm link          # Makes 'scripe' available globally
```

After linking, run `scripe --help` from anywhere inside the SCRIPE project.

> **Important:** Always run `scripe` commands from the **SCRIPE root directory** (where `scripe.config.json` lives).

### Studio Launch

```bash
# From the SCRIPE root directory:
scripe studio --dev          # Dev mode with hot-reload for both engine + UI
scripe studio                # Production mode (pre-built, faster startup)
scripe studio build          # Build engine (tsc) + UI (next build) without starting
scripe studio --no-browser   # Start without opening browser
scripe studio --port 4300    # Custom UI port (default: 4200)
scripe studio --engine-port 4301  # Custom engine port (default: 4201)
```

### First Launch Checklist

1. Run `scripe studio --dev` from the project root
2. Wait for both engine (`:4201`) and UI (`:4200`) to start
3. Browser opens automatically to `http://localhost:4200`
4. Dashboard loads with live health score and activity feed
5. Use `Ctrl+K` to open Command Palette for quick actions

---

## CLI: Complete Command Reference

### 1. Module & Feature Lifecycle

#### `scripe new-module <Name>`

Create a new full-stack module (backend 3-project structure + frontend module).

| Option | Description |
|---|---|
| *(none)* | Full-stack: backend + frontend |
| `--backend-only` | Generate only the backend module (Domain + Application + Infrastructure) |
| `--frontend-only` | Generate only the frontend module |
| `--entity <name>` | Custom name for the first entity (default: singularized module name) |
| `--with-no-entity` | Create bare skeleton without initial CRUD entity |
| `--no-cache` | Skip Redis cache integration on queries/commands |
| `--no-cleaner-bg-service` | Skip soft-delete cleanup background job generation |
| `--dry-run` | Preview all files that would be created without writing them |

**What gets auto-wired (backend):**

| File Modified | What's Added |
|---|---|
| `SCRIPE-Backend.slnx` | 3 project references with VS GUIDs |
| `API.csproj` | `<ProjectReference>` entries for Domain/Application/Infrastructure |
| `Program.cs` | `using` + conditional module registration block |
| `appsettings.json` | `Database.Modules.{Module}` connection string + `ServiceDiscovery.Services.{Module}` URL |
| `docker-compose.yml` | Module service block + gateway `ServiceDiscovery__Services__` env var |
| `BackgroundJobsConfiguration.cs` | DI registration + recurring job schedule |
| `PermissionSeeder.cs` | 4 CRUD permissions (`View`, `Create`, `Update`, `Delete`) with `RequiredModule = "{Module}"` |

**What gets auto-wired (frontend):**

| File Modified | What's Added |
|---|---|
| `src/app/(modules)/{kebab-name}/page.tsx` | Next.js route page (server component) |
| `.env` / `.env.example` | `NEXT_PUBLIC_{MODULE}_API_URL=` env var |
| `src/core/services/api-factory.ts` | `ENV_MAP` entry mapping module key to env var |
| `src/core/common/types/permissions.ts` | `SYSTEM_PERMISSIONS` constants + `PAGE_PERMISSIONS` route mapping |
| `src/core/locales/module-registry.ts` | Import + merge for module locale files |

**Examples:**

```bash
scripe new-module Products                    # Full stack (backend + frontend)
scripe new-module HR --backend-only           # Backend only
scripe new-module Dashboard --frontend-only   # Frontend only
scripe new-module Products --entity Item      # First entity named "Item" not "Product"
scripe new-module Reporting --with-no-entity  # Bare skeleton, add entities later
scripe new-module Products --dry-run          # Preview without creating files
```

---

#### `scripe new-feature <Module> <Entity> -p "<properties>"`

Generate full CRUD files for a new entity within an existing module.

| Option | Description |
|---|---|
| `-p, --properties <props>` | **(Required)** Property definitions string (see [Property Syntax DSL](#property-syntax-dsl)) |
| `--backend-only` | Generate only backend files |
| `--frontend-only` | Generate only frontend files |
| `--no-controller` | Skip REST controller generation |
| `--no-cache` | Skip cache integration |
| `--no-cleaner-bg-service` | Skip adding entity to soft-delete cleanup job |
| `--dry-run` | Preview files without creating them |

**Generated file count:**

| Stack | Files | Count |
|---|---|---|
| **Backend** | Entity, IRepository, SearchSpec, Commands (3), Queries (2), DTOs (4), Mapping, Repository, EF Config, Controller | 18 |
| **Frontend** | Entity, IRepository, IService, Model, Mapper, Repository, Service, ViewModel, ListView, Route page | 10 |

**Examples:**

```bash
# Full CRUD feature with typed properties
scripe new-feature Products Invoice \
  -p "Title:string:required:max(200),Amount:decimal:required:min(0),Status:enum(Draft|Sent|Paid):required"

# Backend only with foreign key
scripe new-feature Products LineItem \
  -p "InvoiceId:FK:Invoice:required,Description:string:required,Quantity:int:required:min(1)" \
  --backend-only

# Preview what will happen
scripe new-feature Products Invoice -p "Title:string:required" --dry-run
```

---

#### `scripe remove-module [Name]`

Remove a module and undo **all** auto-wiring — both backend and frontend. **Destructive.**

| Option | Description |
|---|---|
| `--last` | Auto-detect the most recently created module |
| `--backend-only` | Only remove backend module files and wiring |
| `--frontend-only` | Only remove frontend module files and wiring |
| `--dry-run` | Preview what will be removed without making changes |
| `--confirm` | Skip interactive confirmation prompt |

**Protected modules** (cannot be removed via `--last`): `Identity` (backend), `_template`, `auth`, `docs`, `home`, `profile`, `system` (frontend).

---

#### `scripe remove-feature <Module> [Entity]`

Remove a CRUD entity from an existing module. **Destructive.**

| Option | Description |
|---|---|
| `--last` | Auto-detect the most recently created entity |
| `--backend-only` | Only remove backend entity files |
| `--frontend-only` | Only remove frontend entity files |
| `--dry-run` | Preview what will be removed |
| `--confirm` | Skip confirmation prompt |

---

#### `scripe add-bg-service <Module>` / `scripe remove-bg-service <Module>`

Add or remove a soft-delete cleanup background service to/from a module.

| Option | Description |
|---|---|
| `--dry-run` | Preview files without creating them |
| `--confirm` | (remove only) Skip confirmation prompt |

---

### 2. Granular Code Generators

These commands generate individual code artifacts for fine-grained control. All support `--dry-run`.

| Command | Inputs | Output |
|---|---|---|
| `scripe new-event <Module> <Event> -p "<props>"` | Module, Event name, Properties | Domain event + notification handler |
| `scripe new-spec <Module> <Entity> --filter "search,status"` | Module, Entity, Filters | Ardalis Specification class |
| `scripe new-validator <Module> <Command> -p "<rules>"` | Module, Command, Validation rules | FluentValidation validator |
| `scripe new-enum <Module> <Name> "Val1,Val2,Val3"` | Module, Name, Values | C# enum file |
| `scripe new-middleware <Name> [--wire]` | Name, Wire toggle | ASP.NET middleware + optional DI wiring |
| `scripe new-hook <Module> <useName>` | Module, Hook name | React custom hook (TanStack Query) |
| `scripe new-component <Module> <Name> --type view` | Module, Name, Type | React component file |
| `scripe new-page <route> --permission "perm.view"` | Route path, Permission | Next.js route page |
| `scripe new-dto <Module> <Entity> [-p "<props>"]` | Module, Entity, Properties | 4 DTO files (Response, ListResponse, CreateRequest, UpdateRequest) |
| `scripe new-mapper <Module> <Entity>` | Module, Entity | AstraFlow Mapper Convention Profile |
| `scripe new-repository <Module> <Entity>` | Module, Entity | Interface (Domain) + Implementation (Infrastructure) |
| `scripe new-service <Module> <Name>` | Module, Service name | Application service class |
| `scripe new-seeder <Module> <Name>` | Module, Seeder name | Database seeder + auto-wiring |
| `scripe new-test <Module> <Entity> [-t unit\|integration]` | Module, Entity, Type | xUnit test class (AAA pattern) |
| `scripe new-controller <Module> <Entity>` | Module, Entity | REST API controller with security decorators |
| `scripe new-job <Module> <Name> [-s "0 3 * * *"]` | Module, Job name, Cron | Background job + BGJobsConfiguration registration |
| `scripe new-integration-test <Module>` | Module | Full integration test project (WebApplicationFactory + SQLite) |
| `scripe scaffold full <Module> <Entity> -p "<props>"` | Module, Entity, Props | **ALL of the above in one shot** |

---

### 3. Database Lifecycle

All database commands work identically in `Single` (shared database) and `Multi` (per-module database) modes.

#### Core Commands

| Command | Description |
|---|---|
| `scripe db add-migration <Name> -m <Module>` | Generate migration for all 3 providers (SqlServer, Oracle, PostgreSql) |
| `scripe db add-migration <Name> -m <Module> -p Oracle` | Generate for a specific provider only |
| `scripe db update -m <Module>` | Apply migrations (auto-detects provider from `appsettings.json`) |
| `scripe db update --all` | Update every module at once |
| `scripe db update --all -p SqlServer` | Force a specific provider |
| `scripe db update -m Products 20240101_Init` | Apply up to a specific migration |
| `scripe db remove-migration -m <Module>` | Remove last migration from all 3 providers |
| `scripe db remove-migration -m <Module> -p PostgreSql` | Remove from a specific provider only |
| `scripe db seed` | Run production seeders |
| `scripe db seed --dev -m Identity` | Run dev seeders for a specific module (non-production only) |
| `scripe db reseed -m <Module> --confirm` | **DESTRUCTIVE** — Roll back/reapply module migrations and reseed (non-production only) |
| `scripe db status --all` | Show pending vs applied migrations per module |
| `scripe db reset -m <Module> --confirm` | **DESTRUCTIVE** — Roll back/reapply module migrations, then reseed (non-production only) |
| `scripe db backup --all` | Backup all module databases |
| `scripe db backup -m <Module> -o ./backups` | Backup a specific module to a custom path |

#### Extended Commands (v3.5)

| Command | Description |
|---|---|
| `scripe db compare <source> <target> [-m <Module>]` | Compare two database schemas to detect drift |
| `scripe db snapshot [-m <Module>] [--output <dir>]` | Point-in-time backup (auto-triggered before `db reset`) |
| `scripe db history [-m <Module>]` | Timeline of all applied migrations with dates |
| `scripe db generate-seed <Module> <Entity>` | Scaffold a registered `IModuleDevDataSeeder` class template (no DB read) |
| `scripe db anonymize [-m <Module>] [--dry-run]` | Scramble PII columns (names, emails, phones) for GDPR-safe dev |
| `scripe db export [-m <Module>] [--format sql\|json] [--output dir]` | Export module data as SQL or JSON dump |
| `scripe db import <file> [-m <Module>]` | Import data from SQL/JSON file (auto-detects format) |

---

### 4. Build & Dev Servers

| Command | What it does |
|---|---|
| `scripe build backend` | `dotnet build` in backend root |
| `scripe build frontend` | `pnpm run build` in frontend root |
| `scripe build cli` | `npx tsc` in `tools/scripe-cli/` |
| `scripe build all` | All three sequentially |
| `scripe dev frontend` | Start Next.js dev server (`pnpm dev`) |
| `scripe dev backend` | Start .NET dev server (`dotnet run`) |
| `scripe dev all` | Start both concurrently with labeled output |
| `scripe dev frontend --no-browser` | Dev server without auto-opening browser |
| `scripe install` | Install all dependencies (CLI + frontend) |
| `scripe install cli` | Install CLI dependencies only |
| `scripe install frontend` | Install frontend dependencies only |
| `scripe restore` | `dotnet restore` + `pnpm install` + `dotnet tool restore` |
| `scripe restore --frozen` | Frozen lockfile mode (CI) |

---

### 5. Production Servers

| Command | What it does |
|---|---|
| `scripe start frontend` | `next start` + auto-open browser |
| `scripe start frontend -p 3001` | Custom frontend port |
| `scripe start backend` | `dotnet run --configuration Release` |
| `scripe start backend --published` | Start from pre-built DLL (faster startup, needs `scripe build` first) |
| `scripe start all` | Start both + auto-open browser |
| `scripe start all --published` | Both from pre-compiled builds |
| `scripe start all --no-browser` | Start without opening browser |

---

### 6. Code Quality & CI

| Command | What it does |
|---|---|
| `scripe lint` | ESLint + dotnet format (all) |
| `scripe lint frontend --fix` | Auto-fix frontend lint issues |
| `scripe format` | Prettier + dotnet format (all) |
| `scripe format --check` | Verify-only mode for CI |
| `scripe check` | Full quality gate: lint + format + build + test + locales |
| `scripe check --quick` | Skip tests |
| `scripe check --fix` | Auto-fix then verify |
| `scripe analyze frontend` | Bundle size analysis |
| `scripe validate-locales` | EN↔AR key parity check |
| `scripe validate-locales --docs` | Include 7-language docs locales |
| `scripe arch-check` | Architecture compliance audit (see below) |

#### `scripe arch-check` — Architecture Compliance Auditor

Scans the codebase against **30 rules** covering Clean Architecture, CQRS, and DDD patterns.

| Option | Default | Description |
|---|---|---|
| `--target <target>` | `all` | Scan target: `all`, `frontend`, `backend` |
| `--depth <depth>` | `deep` | `quick` (structure), `standard` (+imports), `deep` (full validation) |
| `-m, --module <modules...>` | all | Scan specific module(s) only |
| `--exclude <modules...>` | `_template` | Exclude module(s) from scan |
| `--rules <rules...>` | all rules | Run only specific rule IDs (e.g. `FE-001 BE-007`) |
| `--export <format>` | — | Export report as `docx`, `html`, or `json` |
| `-o, --output <path>` | `./reports` | Output directory for exported report |
| `--json` | — | Raw JSON to stdout (exits with code 1 if critical violations) |

**Frontend Rules (16):** FE-001 to FE-016 — entity existence, layer separation, DI registration, barrel exports, etc.

**Backend Rules (14):** BE-001 to BE-014 — 3-project layout, entity inheritance, CQRS patterns, handler returns, etc.

**Health Score:** `max(0, 100 - (critical × 10) - (warning × 3) - (info × 1))`

```bash
scripe arch-check                                    # Full deep scan
scripe arch-check --target frontend --depth quick    # Quick frontend check
scripe arch-check --export docx -o ./reports/        # Generate DOCX report
scripe arch-check --json                             # CI mode (exit 1 if critical)
```

---

### 7. Architecture Intelligence

| Command | Description |
|---|---|
| `scripe graph [--format mermaid\|text\|json]` | Module dependency visualization |
| `scripe stats [--json]` | Codebase metrics (LOC, files, modules, entities, endpoints) |
| `scripe diff <Module> [--since <ref>]` | Git changes in module since tag/commit (default: HEAD~10) |
| `scripe inspect <Module>` | Deep module analysis (entities, enums, events, commands, queries, migrations, layer sizes) |
| `scripe unused [-t permissions\|endpoints\|imports\|css] [-m <Module>]` | Dead code / orphan permission detection |
| `scripe complexity [-m <Module>]` | Cyclomatic complexity report (top 20 files) |
| `scripe coverage merge [--output <dir>]` | Merge .NET + Jest coverage into unified HTML report |
| `scripe config show [--resolved] [--json]` | Display resolved CLI configuration with all defaults |
| `scripe search <query> [--scope backend\|frontend] [--max-results 25]` | Full-text codebase search (excludes node_modules, bin, obj) |
| `scripe open <target>` | Quick-open: `studio`, `swagger`, `frontend`, `dashboard`, or any module name |

---

### 8. Enterprise & DevOps

| Command | Description |
|---|---|
| `scripe cache flush [--all] [--tenant <id>] [--prefix <key>]` | Flush Redis cache (all, by tenant, or by prefix) |
| `scripe cache stats` | Redis memory usage, key count, hit rate, eviction policy |
| `scripe tenant list [--json]` | List all tenants with subscription status |
| `scripe tenant clone <id> [--target <name>]` | Deep clone tenant data for local debugging |
| `scripe tenant export <id> [--format json\|sql]` | GDPR data export for a specific tenant |
| `scripe webhook test <eventType> [--url <target>]` | Dispatch test webhook payload |
| `scripe feature toggle <name> [--enable] [--disable] [--tenant <id>]` | Enable/disable feature flags |
| `scripe feature list [--tenant <id>] [--json]` | List all feature flags with resolution chain |
| `scripe benchmark <url> [--rps 50] [--duration 10s]` | HTTP load testing with P50/P95/P99 latency |
| `scripe changelog [--since <ref>] [--output <file>]` | Auto-generate CHANGELOG from conventional commits |
| `scripe publish [-t docker\|zip\|azure]` | Build & package for deployment |
| `scripe init-contributor` | One-command setup for new developers |
| `scripe report [--format text\|json\|html]` | Full platform health report |
| `scripe ci-pipeline [-p github\|gitlab\|azure]` | Scaffold CI/CD pipeline config |
| `scripe upgrade` | Self-upgrade CLI from source (rebuild + re-link) |
| `scripe trace [--port <port>]` | Terminal-based OpenTelemetry trace viewer |

---

### 9. Security & Compliance

| Command | Description |
|---|---|
| `scripe audit` | Vulnerability scan: `pnpm audit` + `dotnet list --vulnerable` |
| `scripe audit frontend --fix` | Auto-fix frontend vulnerabilities |
| `scripe audit --json` | JSON output for CI |
| `scripe license check` | Scan all deps for approved licenses (MIT, Apache, BSD, ISC). Flags GPL/unknown. |
| `scripe secret-scan` | Detect leaked JWT secrets, API keys, connection strings, private keys in source |
| `scripe cors check [--url <url>]` | Validate CORS config against running backend (preflight + policy check) |
| `scripe permissions audit [-m <Module>]` | Cross-reference seeded vs used permissions in controllers |

---

### 10. Package Management

| Command | Description |
|---|---|
| `scripe add frontend <packages...>` | `pnpm add` |
| `scripe add frontend <packages...> -D` | `pnpm add --save-dev` |
| `scripe add backend <packages...> -m <Module>` | `dotnet add package` to module |
| `scripe add backend <packages...> -m <Module> -l Domain` | Target specific layer (Domain/Application/Infrastructure) |
| `scripe remove-pkg frontend <packages...>` | `pnpm remove` |
| `scripe remove-pkg backend <packages...> -m <Module>` | `dotnet remove package` |
| `scripe outdated` | Check outdated packages (all targets) |
| `scripe outdated frontend` | Frontend only |
| `scripe deps frontend` | Show dependency list |
| `scripe deps backend -m <Module> --tree` | Show dependency tree for module |

---

### 11. Docker Management

| Command | Description |
|---|---|
| `scripe docker up` | Start default compose services (detached) |
| `scripe docker up redis rabbitmq` | Start specific services |
| `scripe docker up --monolith` | Use `docker-compose.monolith.yml` |
| `scripe docker up --all` | Merge all compose files |
| `scripe docker down` | Stop all containers |
| `scripe docker down -v` | Stop + remove volumes (**data loss**) |
| `scripe docker build` | Build all images |
| `scripe docker build --no-cache` | Force rebuild without cache |
| `scripe docker logs` | Tail all container logs |
| `scripe docker logs -f gateway` | Follow specific service |
| `scripe docker status` | Health table with container status |

---

### 12. Environment & Secrets

| Command | Description |
|---|---|
| `scripe env init` | Copy `.env.example` → `.env` |
| `scripe env init --force` | Overwrite existing `.env` |
| `scripe env validate` | Check `.env` + `appsettings.json` completeness |
| `scripe env validate --json` | JSON output for CI |
| `scripe secrets generate` | Generate JWT secret + AES key + Refresh token secret |
| `scripe secrets generate --apply` | Write generated secrets directly to `appsettings.json` |
| `scripe secrets generate --env` | Write generated secrets to `.env` |

---

### 13. Diagnostics & Info

| Command | Description |
|---|---|
| `scripe info` | Platform dashboard (versions, paths, modules, config) |
| `scripe info --json` | JSON output for CI |
| `scripe doctor` | Check prerequisites (node, dotnet, pnpm, docker, redis) |
| `scripe doctor --full` | Include connectivity + build checks |
| `scripe list modules` | Discover all modules |
| `scripe list features <Module>` | List features/entities in a module |
| `scripe list routes` | All Next.js routes |
| `scripe list permissions` | All seeded permission constants |
| `scripe list endpoints` | All API endpoints |
| `scripe list events` | All domain events |
| `scripe list middleware` | ASP.NET middleware chain |
| `scripe list seeders` | Database seeder inventory |
| `scripe list bg-jobs` | Background job listing |
| `scripe clean` | Remove `bin/`, `obj/`, `.next/`, `.cache/` |
| `scripe clean --deep` | Also remove `node_modules` |
| `scripe clean --dry-run` | Preview with sizes |

---

### 14. Localization

| Command | Description |
|---|---|
| `scripe validate-locales` | Check EN↔AR key parity |
| `scripe validate-locales --fix` | Add `[MISSING]` placeholders for missing keys |
| `scripe validate-locales --docs` | Include 7-language docs locales |
| `scripe locale add <lang>` | Scaffold new language files (e.g. `fr`, `de`) |
| `scripe locale add <lang> --docs` | Including docs pages |
| `scripe locale sync` | Sync missing keys across all languages |
| `scripe locale sync -m <Module>` | Sync specific module |

---

### 15. Testing & E2E

| Command | Description |
|---|---|
| `scripe test` | Run all tests (backend + frontend) |
| `scripe test backend` | .NET tests only |
| `scripe test frontend` | Frontend tests only |
| `scripe test frontend --coverage` | Frontend with coverage report |
| `scripe test frontend --watch` | Watch mode |
| `scripe e2e` | Playwright E2E tests |
| `scripe e2e --headed` | Visible browser mode |
| `scripe e2e --ui` | Playwright UI mode |
| `scripe e2e auth.spec.ts` | Run specific test suite |
| `scripe storybook` | Start Storybook component explorer |
| `scripe storybook --build` | Build static Storybook output |

---

### 16. Release & Rebranding

| Command | Description |
|---|---|
| `scripe release patch` | Bump patch version + update changelog |
| `scripe release minor --tag` | Bump minor + git tag + push |
| `scripe release major --dry-run` | Preview version bump |
| `scripe release patch --changelog-only` | Update CHANGELOG.md only |
| `scripe rebrand --name "ACME" --dry-run` | Preview full platform rebrand |
| `scripe rebrand --name "ACME" --confirm` | Execute rebrand (30+ replacement patterns, file/dir renaming) |
| `scripe rebrand --name "ACME" --prefix "acme" --domain "acme.io"` | Full rebrand with custom prefix and domain |
| `scripe rebrand --name "ACME" --skip-rename --confirm` | Content only (keep old file names) |

---

## Studio: Complete Feature Reference

### Studio Pages & UI

| # | Page | Route | Description |
|---|---|---|---|
| 1 | **Dashboard** | `/` | Health score (0-100) with sparkline, activity feed, module overview, 8 quick action buttons |
| 2 | **Modules** | `/modules` | Create/delete modules, add/remove features, add/remove background services, view frontend mapping |
| 3 | **Generators** | `/generators` | Visual forms for all 18 code generators with `--dry-run` preview |
| 4 | **Servers** | `/devserver` | Start/stop dev and production servers, status indicators (🟢/🔴/🟡), port checks |
| 5 | **Database** | `/database` | Migrations, seeds, backups, resets, schema compare, snapshots, history, export/import |
| 6 | **Docker** | `/docker` | Compose up/down/build/logs/status with multi-select service checkboxes |
| 7 | **Environment** | `/environment` | Tabbed env file viewer with table layout, inline editing, secret masking, .env generation |
| 8 | **Packages** | `/packages` | Frontend (pnpm) and backend (NuGet) package management with outdated dashboard |
| 9 | **Quality** | `/quality` | Build, lint, format, check, arch-check with compliance scores and violation tables |
| 10 | **Testing** | `/testing` | Test runner with coverage toggle, watch mode, E2E (headed/UI), Storybook |
| 11 | **Localization** | `/localization` | Validate, fix, add language, sync keys across modules |
| 12 | **Monitoring** | `/monitoring` | Health check endpoints, log viewer with level filtering |
| 13 | **Security** | `/security` | Secret generation, vulnerability audit, license check, secret scan, CORS check, permissions audit |
| 14 | **Architecture** | `/architecture` | Dependency graph, codebase stats, module inspector, complexity report, dead code scan, coverage merge |
| 15 | **Enterprise** | `/enterprise` | Tenant management, cache management, feature flags, DevOps (changelog, CI, report) |
| 16 | **Explorer** | `/explorer` | Browse modules, permissions, endpoints, routes, events, middleware, seeders, background jobs |
| 17 | **Terminal** | `/terminal` | Embedded terminal with ANSI color rendering, command history, kill button, copy output |
| 18 | **Settings** | `/settings` | Platform info, doctor, diagnostics lists, clean project, preferences, config viewer |

### Studio Engine API Endpoints

The Studio Engine exposes **122 RESTful API endpoints** across 14 categories. All endpoints except `/api/health` require `Authorization: Bearer <token>`.

Full endpoint reference is in [scripe-studio/README.md](./scripe-studio/README.md#engine-api-reference).

### Studio Command Palette

Press **`Ctrl+K`** to access **75 commands** organized by category:

| Category | Count | Examples |
|---|---|---|
| Navigation | 15 | Go to Dashboard, Modules, Generators, Database, etc. |
| Build | 4 | Build All, Build Backend, Build Frontend, Build CLI |
| Dev/Prod Servers | 7 | Dev All, Start All (Prod), Start Backend (Published) |
| Quality & Lint | 15 | Lint, Format, Check, Complexity, Dead Code, Secret Scan, etc. |
| Database | 6 | Seed, Update, Snapshot, History, Export, Anonymize |
| Enterprise | 3 | Flush Cache, Cache Stats, List Features |
| DevOps | 5 | Changelog, CI Pipeline, Report, Upgrade, Init Contributor |
| Docker/Infra | 4 | Docker Up, Down, Status, Generate Secrets |
| General | 16 | Install, Restore, Clean, Test, Storybook, Health, etc. |

### Studio WebSocket Protocol

The engine uses **Socket.io** for real-time command output streaming:

**Server → Client Events:**

| Event | Payload | Description |
|---|---|---|
| `command:output` | `{ id, line }` | New output line from running command |
| `command:complete` | `{ id, exitCode }` | Command finished |
| `command:error` | `{ id, error }` | Command failed |
| `health:update` | `{ score, details }` | Health score changed |

**Client → Server Events:**

| Event | Payload | Description |
|---|---|---|
| `subscribe` | `{ commandId }` | Subscribe to command output |
| `unsubscribe` | `{ commandId }` | Stop receiving output |

---

## Configuration System Deep Dive

### Backend Config Priority Chain

The backend reads configuration from multiple sources with a **well-defined priority order** (higher wins):

```
Priority (highest wins):
  1. Environment Variables       (SCRIPE_Database__Provider=Oracle)
  2. User Secrets                (dev only, via dotnet user-secrets)
  3. appsettings.Secrets.json    (ignored by git, deployed separately)
  4. appsettings.{Env}.json      (appsettings.Development.json)
  5. appsettings.json            (base defaults, committed to git)
```

From `Program.cs` lines 30-38:
```csharp
// S0.8: Secrets provider chain — override priority: UserSecrets > EnvVars > Secrets.json > appsettings.json
var brandingEnvPrefix = builder.Configuration["Branding:EnvironmentPrefix"] ?? "SCRIPE_";
builder
    .Configuration.AddJsonFile("appsettings.Secrets.json", optional: true, reloadOnChange: true)
    .AddEnvironmentVariables(brandingEnvPrefix);
if (builder.Environment.IsDevelopment())
{
    builder.Configuration.AddUserSecrets<Program>(optional: true);
}
```

> **Key insight:** Environment variables **OVERRIDE** `appsettings.json` — they are NOT a fallback. If you set `SCRIPE_Database__Provider=Oracle` as an env var, it wins over whatever is in `appsettings.json`.

### appsettings.json → .env Conversion

The Studio's "Generate .env from appsettings" feature converts `appsettings.json` into an `.env` file using ASP.NET Core's environment variable naming convention:

#### Conversion Rules

| JSON | .env |
|---|---|
| `{ "Database": { "Provider": "Oracle" } }` | `SCRIPE_Database__Provider=Oracle` |
| Nested dots → double underscores | `__` separator |
| Arrays → indexed keys | `Key__0`, `Key__1`, `Key__2` |
| Array of objects → recursive flatten | `Key__0__SubKey=value` |
| Prefix from `Branding.EnvironmentPrefix` | Default: `SCRIPE_` |

#### Array Handling Examples

```json
// appsettings.json
{
  "Cors": {
    "AllowedOrigins": [
      "https://admin.scripe.org",
      "https://api.scripe.org"
    ]
  },
  "Serilog": {
    "WriteTo": [
      { "Name": "Console" },
      { "Name": "File", "Args": { "path": "Logs/log-.txt" } }
    ]
  }
}
```

```env
# Generated .env
SCRIPE_Cors__AllowedOrigins__0=https://admin.scripe.org
SCRIPE_Cors__AllowedOrigins__1=https://api.scripe.org
SCRIPE_Serilog__WriteTo__0__Name=Console
SCRIPE_Serilog__WriteTo__1__Name=File
SCRIPE_Serilog__WriteTo__1__Args__path=Logs/log-.txt
```

#### JSON Comment Safety

The conversion safely handles `//` comments in `appsettings.json` without corrupting URLs. The regex `("(?:[^"\\]|\\.)*")|\/\/.*$` preserves quoted strings (including URLs like `https://...`) while stripping comments.

---

### Secret Detection (Auto-Masking)

The Studio environment page automatically masks sensitive values. This uses a **pattern-based regex** — NOT per-key hardcoding. If you name your keys correctly, they are auto-masked with zero code changes.

#### The Regex

```typescript
// engine/src/routes/index.ts
const SENSITIVE_KEYS = /(secret|password|passwd|pwd|pass\b|connectionstring|apikey|accesskey|secretkey|token|credential|certificate|encryption|signing|authtoken|webhooksecret|sid\b)/i;
```

The regex tests against the **full key path** (e.g., `Jwt.Secret`, `Database.ConnectionString`). If any pattern matches as a substring, the value is flagged as `masked: true`.

> **Why substring matching?** Because `appsettings.json` keys use PascalCase (e.g., `SecretKey`, `ClientSecret`, `AwsAccessKey`). Word-boundary `\b` matching fails on camelCase — `\bsecret\b` does NOT match `ClientSecret`. Substring matching catches all forms.

---

#### Secret Key Naming Convention

When adding new configuration keys that contain sensitive values, **name them using one of the patterns below** to ensure they are automatically masked in the Studio UI:

| Pattern | When to Use | Examples |
|---|---|---|
| `Secret` | JWT secrets, API secrets, webhook secrets | `Jwt.Secret`, `Stripe.WebhookSecret` |
| `Password` | Database passwords, SMTP passwords | `EventBus.RabbitMqPassword` |
| `Pass` | Short form for password | `Email.Pass` |
| `ConnectionString` | Any database/cache connection string | `Database.ConnectionString`, `Cache.RedisConnectionString` |
| `ApiKey` | Third-party API keys | `SendGrid.ApiKey`, `Twilio.ApiKey` |
| `AccessKey` | Cloud provider access keys | `BlobStorage.AwsAccessKey`, `BlobStorage.MinIOAccessKey` |
| `SecretKey` | Cloud provider secret keys, signing keys | `Stripe.SecretKey`, `BlobStorage.AwsSecretKey` |
| `Token` | Auth tokens, refresh tokens | `Sms.AuthToken`, `Tenancy.TokenPrefix` |
| `Credential` | OAuth credentials | `OAuth.ClientCredential` |
| `Certificate` | TLS/SSL certificates | `Ssl.CertificatePath` |
| `Encryption` | Encryption keys | `IdEncryption.Key` |
| `Signing` | JWT signing keys | `Jwt.SigningKey` |
| `Sid` | Twilio-style account SIDs | `Sms.AccountSid` |

---

#### Complete Real Secret Key Inventory

These are **all secret keys** currently in `appsettings.json`, grouped by category:

##### 🔐 Core Authentication & Encryption

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `Jwt.Secret` | JWT signing secret (min 32 chars) | `secret` | ✅ **YES** |
| `IdEncryption.Key` | AES key for encrypting entity IDs in API transit | `encryption` | ✅ **YES** |

##### 🗄️ Database Connection Strings

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `Database.ConnectionString` | Shared database connection | `connectionstring` | ✅ **YES** |
| `Database.Modules.Identity.ConnectionString` | Identity module database | `connectionstring` | ✅ **YES** |
| `Database.Modules.Entitlements.ConnectionString` | Entitlements module database | `connectionstring` | ✅ **YES** |
| `Cache.RedisConnectionString` | Redis cache connection | `connectionstring` | ✅ **YES** (if Redis enabled) |
| `BlobStorage.ConnectionString` | Azure/S3 blob storage connection | `connectionstring` | ✅ **YES** (if cloud storage) |

##### 📧 Email & SMS

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `Email.Pass` | SMTP password (e.g. Gmail App Password) | `pass` | ✅ **YES** |
| `Sms.AccountSid` | Twilio Account SID | `sid` | ✅ **YES** (if SMS enabled) |
| `Sms.AuthToken` | Twilio Auth Token | `token` | ✅ **YES** (if SMS enabled) |

##### 🔑 External Auth Providers (OAuth)

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `ExternalAuth.Google.ClientSecret` | Google OAuth client secret | `secret` | ✅ **YES** (if Google auth enabled) |
| `ExternalAuth.Facebook.AppSecret` | Facebook OAuth app secret | `secret` | ✅ **YES** (if Facebook auth enabled) |
| `ExternalAuth.Microsoft.ClientSecret` | Microsoft OAuth client secret | `secret` | ✅ **YES** (if Microsoft auth enabled) |

> **Note:** `ClientId`, `AppId`, `TeamId` are **NOT secrets** — they are public identifiers and correctly left unmasked.

##### 💳 Stripe Billing

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `Stripe.SecretKey` | Stripe API secret key (`sk_test_...` / `sk_live_...`) | `secretkey` | ✅ **YES** |
| `Stripe.WebhookSecret` | Stripe webhook endpoint secret (`whsec_...`) | `webhooksecret` | ✅ **YES** |

> **Note:** `Stripe.PublishableKey` (`pk_test_...`) is intentionally **NOT masked** — it is designed by Stripe to be public and embedded in frontend code.

##### ☁️ Cloud Storage (S3/MinIO/Azure)

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `BlobStorage.AwsAccessKey` | AWS IAM access key | `accesskey` | ✅ **YES** (if AWS) |
| `BlobStorage.AwsSecretKey` | AWS IAM secret key | `secretkey` | ✅ **YES** (if AWS) |
| `BlobStorage.MinIOAccessKey` | MinIO access key | `accesskey` | ✅ **YES** (if MinIO) |
| `BlobStorage.MinIOSecretKey` | MinIO secret key | `secretkey` | ✅ **YES** (if MinIO) |

##### 🐇 Event Bus (RabbitMQ)

| Key Path | Description | Matched Pattern | Required to Change Per Deploy |
|---|---|---|---|
| `EventBus.RabbitMqPassword` | RabbitMQ password | `password` | ✅ **YES** (if RabbitMQ) |

---

#### How to Add New Secret Keys

**Option 1: Use a recognized naming pattern (recommended, ZERO code changes)**

```json
// ✅ Auto-masked — contains "Secret"
"Twilio": { "AuthSecret": "my-twilio-secret" }

// ✅ Auto-masked — contains "ApiKey"
"SendGrid": { "ApiKey": "SG.xxxxx" }

// ✅ Auto-masked — contains "ConnectionString"
"MongoDb": { "ConnectionString": "mongodb://..." }

// ✅ Auto-masked — contains "Password"
"LDAP": { "BindPassword": "admin123" }
```

**Option 2: Extend the regex (if your key uses a novel naming convention)**

```typescript
// engine/src/routes/index.ts — add your pattern to the regex:
const SENSITIVE_KEYS = /(secret|password|...|YOUR_NEW_PATTERN)/i;
```

Then rebuild: `scripe studio build`

---

#### Show/Hide Toggle

The UI sends `showSecrets` as client-side state. The engine always sends the **real value** — masking is purely visual in the browser.

---

## Property Syntax DSL

The `--properties` flag uses a compact DSL for defining entity properties:

```
Name:Type[:modifier1][:modifier2]...
```

Multiple properties are comma-separated.

### Types

| Type | C# | TypeScript | Zod | Form Input |
|---|---|---|---|---|
| `string` | `string` | `string` | `z.string()` | `text` |
| `int` | `int` | `number` | `z.number().int()` | `number` |
| `long` | `long` | `number` | `z.number().int()` | `number` |
| `decimal` | `decimal` | `number` | `z.number()` | `number` |
| `double` | `double` | `number` | `z.number()` | `number` |
| `float` | `float` | `number` | `z.number()` | `number` |
| `bool` | `bool` | `boolean` | `z.boolean()` | `switch` |
| `datetime` | `DateTime` | `Date` | `z.coerce.date()` | `date` |
| `guid` | `Guid` | `string` | `z.string().uuid()` | `text` |
| `FK:Entity` | `Guid` + FK | `string` | `z.string()` | `select` |
| `enum(A\|B\|C)` | C# enum | union type | `z.enum()` | `select` |

### Modifiers

| Modifier | Effect | Example |
|---|---|---|
| `required` | Non-optional | `Title:string:required` |
| `max(N)` | Maximum value/length | `Title:string:max(200)` |
| `min(N)` | Minimum value/length | `Amount:decimal:min(0)` |
| `maxLength(N)` | Max string length | `Code:string:maxLength(10)` |
| `minLength(N)` | Min string length | `Password:string:minLength(8)` |
| `email` | Email validation | `Email:string:required:email` |
| `url` | URL validation | `Website:string:url` |
| `default(V)` | Default value | `Status:enum(...):default(Draft)` |

### Nullable & Array

| Syntax | Effect |
|---|---|
| `Type?` | Nullable (`string?` → `string?` in C#, `.optional().nullable()` in Zod) |
| `Type[]` | Array (`string[]` → `List<string>` in C#, `z.array(z.string())` in Zod) |

### Full Examples

```bash
# E-commerce Invoice
-p "Title:string:required:max(200),Amount:decimal:required:min(0),DueDate:datetime:required,Status:enum(Draft|Sent|Paid|Overdue):required:default(Draft),ClientId:FK:Client:required,Notes:string?:max(1000)"

# User Profile
-p "FirstName:string:required:max(100),LastName:string:required:max(100),Email:string:required:email,Bio:string?:max(500),IsActive:bool:required,BirthDate:datetime?"

# Product with Tags
-p "Name:string:required:max(200),Price:decimal:required:min(0),SKU:string:required:maxLength(20),Tags:string[]?,CategoryId:FK:Category:required"
```

---

## Technology Stack

### CLI (`tools/scripe-cli/`)

| Component | Technology | Version |
|---|---|---|
| Runtime | Node.js | ≥ 20.0.0 |
| Language | TypeScript | 5.x |
| CLI Framework | Commander.js | 13.x |
| Template Engine | Handlebars | 4.x (66 templates) |
| Console Output | chalk | 5.x |
| Naming | pluralize | 8.x |
| GUID Generation | uuid | 11.x |

### Studio Engine (`tools/scripe-studio/engine/`)

| Component | Technology | Version |
|---|---|---|
| HTTP API | Express | 4.x (122 endpoints) |
| WebSocket | Socket.io | 4.x |
| Database | better-sqlite3 | 11.x |
| Security | Session token + 7 sanitization functions + command whitelist |
| Rate Limiting | 200 req/min sliding window |

### Studio UI (`tools/scripe-studio/ui/`)

| Component | Technology | Version |
|---|---|---|
| Framework | Next.js | 15.x (App Router) |
| Styling | Tailwind CSS | 4.x |
| Animations | Framer Motion | latest |
| Icons | Lucide React | 100+ SVGs |
| Charts | Recharts | 2.x |
| Notifications | Sonner | latest |
| Dialogs | Custom 3-tier | Info/Warning/Critical |

---

## Build Verification

After making changes to any tool, verify the build:

```bash
scripe build cli          # Rebuild CLI (TypeScript → JavaScript)
scripe studio build       # Rebuild Studio (engine tsc + UI next build)
```

Or use the full quality gate:

```bash
scripe check              # lint + format + build + test + locales
```

**Mandatory workflow after ANY code changes:**

1. Make changes (code edits)
2. `scripe build backend` → MUST be 0 errors
3. `scripe build frontend` → MUST compile
4. Run migrations if DB changes: `scripe db add-migration <Name> -m <Module>` then `scripe db update -m <Module>`
5. `scripe studio build` → MUST build (if Studio was changed)
