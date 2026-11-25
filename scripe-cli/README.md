# 🚀 SCRIPE CLI

> **v3.5.0** — Production-grade code generation, architecture intelligence, database lifecycle management, enterprise tooling, and security compliance for the SCRIPE modular monolith platform.

**110+ commands** across 14 categories. Scaffolds full-stack modules and CRUD features across a **.NET backend** and **Next.js frontend**, with automatic wiring into solutions, configs, docker-compose, permissions, DI containers, and environment files.

---

## Table of Contents

- [Installation](#installation)
- [Configuration](#configuration)
- [Shared Foundations generation](docs/shared-foundations-generation.md)
- [Commands](#commands)
  - [Module & Feature Lifecycle](#module--feature-lifecycle)
  - [Granular Code Generators](#granular-code-generators)
  - [Database Lifecycle](#database-lifecycle)
  - [Build & Dev](#build--dev)
  - [Production Servers](#production-servers)
  - [Code Quality & CI](#code-quality--ci)
  - [Architecture Intelligence](#architecture-intelligence)
  - [Enterprise & DevOps](#enterprise--devops)
  - [Security & Compliance](#security--compliance)
  - [Package Management](#package-management)
  - [Docker Management](#docker-management)
  - [Environment & Secrets](#environment--secrets)
  - [Diagnostics & Info](#diagnostics--info)
  - [Localization](#localization)
  - [Testing & E2E](#testing--e2e)
  - [Release & Rebranding](#release--rebranding)
- [Property Syntax](#property-syntax)
- [Templates](#templates)
- [Security Defaults](#security-defaults)
- [Architecture](#architecture)
- [Quick Reference](#quick-reference)

---

## Installation

**Prerequisites:** Node.js ≥ 20.0.0

```bash
cd tools/scripe-cli
npm install
npm run build
npm link          # Makes 'scripe' available globally
```

After linking, run `scripe --help` from anywhere inside the SCRIPE project.

> **Important:** Always run `scripe` commands from the **SCRIPE root directory** so the CLI can find `scripe.config.json`.

### Rebuilding after changes

If you modify any CLI source files, rebuild before using:

```bash
scripe build cli       # or: cd tools/scripe-cli && npm run build
```

---

## Configuration

Capability selection, fail-closed lookup scaffolding, current runtime limits and migration guidance are documented in [Shared Foundations generation](docs/shared-foundations-generation.md).

The CLI discovers `scripe.config.json` by walking up from `cwd`. All paths are resolved relative to this file.

```jsonc
// scripe.config.json
{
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
    "appDir": "src/app",
    "coreDir": "src/core",
    "localesDir": "src/core/locales"
  },
  "defaults": {
    "targetFramework": "net10.0",
    "languages": ["en", "ar"]
  }
}
```

| Key | Purpose |
|---|---|
| `backend.solutionFile` | `.slnx` file to wire new projects into |
| `backend.hostDir` | API host directory (`Program.cs`, `API.csproj`, `appsettings.json`) |
| `frontend.appDir` | Next.js `src/app` for route page generation |
| `frontend.localesDir` | Locale directory (currently unused, reserved for future i18n wiring) |
| `defaults.targetFramework` | Target framework for generated `.csproj` files |
| `defaults.languages` | Languages for localization file generation (backend `en.json`/`ar.json`) |

---

## Commands

### `new-module`

Create a new full-stack module (backend 3-project structure + frontend module).

```bash
scripe new-module <name> [options]
```

| Argument | Description |
|---|---|
| `<name>` | Module name in PascalCase (e.g., `Products`, `Inventory`) |

| Option | Description |
|---|---|
| `--backend-only` | Generate only the backend module |
| `--frontend-only` | Generate only the frontend module |
| `--entity <name>` | Custom name for the first entity (default: singularized module name) |
| `--with-no-entity` | Create bare skeleton without initial CRUD entity |
| `--no-cache` | Skip Redis cache integration on queries/commands |
| `--no-cleaner-bg-service` | Skip soft-delete cleanup background job generation |
| `--dry-run` | Preview files without creating them |

**Examples:**

```bash
scripe new-module Products                    # Full stack: backend + frontend
scripe new-module HR --backend-only           # Backend only
scripe new-module Dashboard --frontend-only   # Frontend only
scripe new-module Products --entity Item      # First entity named "Item" not "Product"
scripe new-module Reporting --with-no-entity  # Bare skeleton, add entities later
scripe new-module Products --dry-run          # Preview without creating files
```

#### What gets generated

**Backend (3-project structure):**

| Project | Contents |
|---|---|
| `{Module}.Domain` | Entity, Repository interface, Specification, `.csproj` |
| `{Module}.Application` | Commands, Queries, DTOs, Mapping profile, DI, `.csproj` |
| `{Module}.Infrastructure` | Repository impl, DbContext, EF Configuration, DI, Background job, `.csproj` |

**Backend auto-wiring:**

| File Modified | What's Added |
|---|---|
| `SCRIPE-Backend.slnx` | 3 project references with GUIDs |
| `API.csproj` | `<ProjectReference>` entries |
| `Program.cs` | `using` + conditional module registration block |
| `appsettings.json` | `Database.Modules.{Module}` connection string + `ServiceDiscovery.Services.{Module}` entry |
| `docker-compose.yml` | Module service block + gateway `ServiceDiscovery__Services__` env var |
| `BackgroundJobsConfiguration.cs` | DI registration + recurring job schedule |
| `PermissionSeeder.cs` | 4 CRUD permission entries (`View`, `Create`, `Update`, `Delete`) — tagged with `RequiredModule = "{Module}"` |

**Frontend module structure:**

```
src/modules/{kebab-name}/
├── di.ts                           # DI container (uses getModuleApiService)
├── index.ts                        # Public API barrel file
└── src/
    ├── domain/
    │   ├── entities/{Entity}.ts    # Zod schema entity
    │   └── interfaces/
    │       ├── I{Entity}Repository.ts
    │       └── I{Entity}Service.ts
    ├── data/
    │   ├── models/{Entity}Model.ts
    │   ├── mappers/{Entity}Mapper.ts
    │   └── repositories/{Entity}Repository.ts
    └── presentation/
        ├── viewmodels/use{Entity}ViewModel.ts
        └── views/{Entity}ListView.tsx
```

**Frontend auto-wiring:**

| File Modified | What's Added |
|---|---|
| `src/app/(modules)/{kebab-name}/page.tsx` | Next.js route page (server component) |
| `.env` / `.env.example` | `NEXT_PUBLIC_{MODULE}_API_URL=` env var |
| `src/core/services/api-factory.ts` | `ENV_MAP` entry for module API URL |
| `src/core/common/types/permissions.ts` | `SYSTEM_PERMISSIONS` constants + `PAGE_PERMISSIONS` route mapping |

---

### `new-feature`

Generate full CRUD files for a new entity within an existing module.

```bash
scripe new-feature <module> <entity> -p <properties> [options]
```

| Argument | Description |
|---|---|
| `<module>` | Existing module name (e.g., `Products`) |
| `<entity>` | Entity name in PascalCase (e.g., `Invoice`) |

| Option | Description |
|---|---|
| `-p, --properties <props>` | **(Required)** Property definitions string |
| `--backend-only` | Generate only backend files |
| `--frontend-only` | Generate only frontend files |
| `--no-controller` | Skip REST controller generation |
| `--no-cache` | Skip cache integration |
| `--no-cleaner-bg-service` | Skip adding entity to soft-delete cleanup job |
| `--dry-run` | Preview files without creating them |

**Examples:**

```bash
# Full CRUD feature with properties
scripe new-feature Products Invoice \
  -p "Title:string:required:max(200),Amount:decimal:required:min(0),Status:enum(Draft|Sent|Paid):required"

# Backend only with FK
scripe new-feature Products LineItem \
  -p "InvoiceId:FK:Invoice:required,Description:string:required,Quantity:int:required:min(1)" \
  --backend-only

# Preview what will happen
scripe new-feature Products Invoice -p "Title:string:required" --dry-run
```

#### Generated files per entity

| Stack | Files | Count |
|---|---|---|
| **Backend** | Entity, IRepository, SearchSpec, Commands (3), Queries (2), DTOs (4), Mapping, Repository, EF Config, Controller | **18** |
| **Frontend** | Entity, IRepository, Model, Mapper, Repository, ViewModel, ListView, Route page | **8** |

---

### `remove-module`

Remove a module and undo **all** auto-wiring (backend + frontend). **Destructive.**

```bash
scripe remove-module [name] [options]
```

| Argument | Description |
|---|---|
| `[name]` | Module name to remove (e.g., `Products`) |

| Option | Description |
|---|---|
| `--last` | Auto-detect the most recently created module |
| `--backend-only` | Only remove backend module files and wiring |
| `--frontend-only` | Only remove frontend module files and wiring |
| `--dry-run` | Preview what will be removed without making changes |
| `--confirm` | Skip interactive confirmation prompt |

**Examples:**

```bash
scripe remove-module Products                 # Remove full stack (prompts for confirmation)
scripe remove-module Products --confirm       # Remove without asking
scripe remove-module --last --confirm         # Remove last created module
scripe remove-module Products --backend-only  # Only remove backend
scripe remove-module Products --frontend-only # Only remove frontend
scripe remove-module Products --dry-run       # Preview what would be removed
```

#### What gets removed/unwired

**Backend:** Module directory, `.sln` references, `API.csproj` ProjectReferences, `Program.cs` registration, `appsettings.json` database + ServiceDiscovery config, `docker-compose.yml` service block + env vars, `BackgroundJobsConfiguration.cs` job registration, `DatabaseSeeder.cs` permissions.

**Frontend:** Module directory (`src/modules/{name}/`), route directory (`src/app/(modules)/{name}/`), `.env`/`.env.example` API URL, `api-factory.ts` ENV_MAP entry, `permissions.ts` permission constants + route mapping.

> **Protected modules:** `Identity` (backend), `_template`, `auth`, `docs`, `home`, `profile`, `system` (frontend) are protected from `--last` auto-detection and cannot be accidentally removed.

---

### `remove-feature`

Remove a CRUD entity from an existing module (backend + frontend). **Destructive.**

```bash
scripe remove-feature <module> [entity] [options]
```

| Argument | Description |
|---|---|
| `<module>` | Module name (e.g., `Products`) |
| `[entity]` | Entity name to remove (e.g., `Invoice`) |

| Option | Description |
|---|---|
| `--last` | Auto-detect the most recently created entity |
| `--backend-only` | Only remove backend entity files |
| `--frontend-only` | Only remove frontend entity files |
| `--dry-run` | Preview what will be removed |
| `--confirm` | Skip confirmation prompt |

**Examples:**

```bash
scripe remove-feature Products Invoice               # Full stack removal
scripe remove-feature Products --last --confirm       # Remove last entity
scripe remove-feature Products Invoice --backend-only # Backend only
```

#### What gets removed/unwired

**Backend:** Entity `.cs`, IRepository, Commands (3), Queries (2), DTOs (4), Mapping, Repository, EF Config, Controller, DbSet from DbContext, DI registration, Seeder permissions.

**Frontend:** Entity `.ts`, IRepository, IService, Model, Mapper, Repository, Service, ViewModel, ListView, `permissions.ts` entries.

---

### `add-bg-service`

Add a soft-delete cleanup background service to an existing module.

```bash
scripe add-bg-service <module> [options]
```

| Option | Description |
|---|---|
| `--dry-run` | Preview files without creating them |

**Example:**

```bash
scripe add-bg-service Products
```

Generates `{Module}SoftDeleteCleanupJob.cs` and wires it into `DependencyInjection.cs` and `BackgroundJobsConfiguration.cs`.

---

### `remove-bg-service`

Remove the soft-delete cleanup background service from a module. **Destructive.**

```bash
scripe remove-bg-service <module> [options]
```

| Option | Description |
|---|---|
| `--dry-run` | Preview what will be removed |
| `--confirm` | Skip confirmation prompt |

**Example:**

```bash
scripe remove-bg-service Products --confirm
```

---

### `db`

Manage multi-database EF Core migrations across SQL Server, Oracle, and PostgreSQL simultaneously.

> **Note:** These commands work identically whether `Database.Mode` is set to `"Single"` or `"Multi"` in `appsettings.json`. Each module always maintains its own `DbContext` and migration history — in Single mode, all modules simply point to the same physical database and shared connection string.

```bash
scripe db <command> [options]
```

**Commands:**

#### `add-migration`
Generate a new EF Core migration. By default generates for all three providers; use `-p` to target a specific one.

```bash
scripe db add-migration <name> -m <module> [options]
```

| Argument | Description |
|---|---|
| `<name>` | Name of the migration (e.g., `Initial`, `AddTags`) |

| Option | Description |
|---|---|
| `-m, --module <name>` | **(Required)** Target module name (e.g., `Products`, `Identity`) |
| `-p, --provider <name>` | **(Optional)** Specific provider: `SqlServer`, `Oracle`, or `PostgreSql` |

**Examples:**
```bash
scripe db add-migration Initial -m Identity                 # All 3 providers
scripe db add-migration AddTags -m Products -p SqlServer    # SqlServer only
scripe db add-migration AddTags -m Products -p Oracle       # Oracle only
```
*Without `-p`, this executes `dotnet ef migrations add` three times, outputting to `Migrations/SqlServer`, `Migrations/Oracle`, and `Migrations/PostgreSql`.*

#### `update`
Update the database schema to the latest migration or a specific target migration. The command **automatically detects** your current `DatabaseProvider` from the backend `appsettings.json`, so you don't need to specify it manually!

Use `--all` to update **every module** at once, or `-m` to target a specific module.

```bash
scripe db update --all [options]
scripe db update -m <module> [options]
```

| Option | Description |
|---|---|
| `-m, --module <name>` | Target a specific module (e.g., `Products`) |
| `--all` | Discover and update **all** modules at once |
| `-p, --provider <name>` | **(Optional)** Override auto-detected provider (`SqlServer`, `Oracle`, `PostgreSql`) |
| `[migration]` | **(Optional)** Specific migration to apply (leave empty for latest) |

> **Note:** Either `-m` or `--all` must be specified (not both).

**Examples:**
```bash
scripe db update --all                         # All modules, auto-detect provider
scripe db update --all -p SqlServer            # All modules, force SqlServer
scripe db update -m Identity                   # Single module, auto-detects provider
scripe db update -m Identity -p Oracle         # Single module, force Oracle
scripe db update -m Products 20240101_Init     # Specific migration target
```

#### `remove-migration`
Remove the latest migration. By default removes from all three providers (active provider first for safety, then force-removes others). Use `-p` to target a specific provider.

```bash
scripe db remove-migration -m <module> [options]
```

| Option | Description |
|---|---|
| `-m, --module <name>` | **(Required)** Target module name (e.g., `Identity`) |
| `-p, --provider <name>` | **(Optional)** Specific provider: `SqlServer`, `Oracle`, or `PostgreSql` |

**Examples:**
```bash
scripe db remove-migration -m Identity                    # All 3 providers
scripe db remove-migration -m Identity -p SqlServer       # SqlServer only
scripe db remove-migration -m Products -p PostgreSql      # PostgreSql only
```
*When targeting a non-active provider, `--force` is applied automatically to skip database checks.*

---

### `sync-api`

Generate frontend proxy code from a Swagger/OpenAPI JSON endpoint.

```bash
scripe sync-api <url> -m <module> [options]
```

| Argument | Description |
|---|---|
| `<url>` | Swagger JSON URL (e.g., `https://localhost:5035/swagger/v1/swagger.json`) |

| Option | Description |
|---|---|
| `-m, --module <module>` | **(Required)** Target frontend module name |
| `--dry-run` | Preview files without creating them |

**Example:**

```bash
scripe sync-api https://localhost:5035/swagger/v1/swagger.json -m products
```

**What gets generated:**

```
src/modules/{module}/src/data/generated/
├── api-types.ts      # TypeScript interfaces for all schemas
├── api-schemas.ts    # Zod validation schemas
├── products-api.ts   # Typed API client (one per controller tag)
└── orders-api.ts
```

**Using generated code:**

```typescript
// Import generated types
import type { InvoiceResponse } from "./generated/api-types";

// Import Zod schemas for validation
import { InvoiceResponseSchema } from "./generated/api-schemas";

// Use typed API client
import { InvoicesApi } from "./generated/invoices-api";

const api = new InvoicesApi(apiService);
const invoices = await api.getInvoices({ page: 1, pageSize: 20 });
```

---

### `build`

Build projects (CLI, backend, frontend, or all).

```bash
scripe build [target]       # Default: cli
```

| Target | Command Executed |
|---|---|
| `cli` | `npx tsc` in `tools/scripe-cli/` |
| `backend` | `dotnet build` in backend root |
| `frontend` | `pnpm run build` in frontend root |
| `all` | All three in sequence |

---

### `install`

Install project dependencies.

```bash
scripe install [target]     # Default: all
```

| Target | Command Executed |
|---|---|
| `cli` | `npm install` in `tools/scripe-cli/` |
| `frontend` | `pnpm install` in frontend root |
| `all` | Both CLI + frontend |

---

### `dev`

Start a development server.

```bash
scripe dev [target]         # Default: frontend
```

| Target | Command Executed |
|---|---|
| `frontend` | `pnpm dev` in frontend root |
| `backend` | `dotnet run` in backend root |

---

### `test`

Run automated tests across the platform.

```bash
scripe test [target] [options]     # Default: all
```

| Target | Description |
|---|---|
| `backend` | Run .NET backend tests |
| `frontend` | Run frontend tests |
| `e2e` | Run end-to-end tests |
| `all` | Run all test suites |

| Option | Description |
|---|---|
| `-w, --watch` | Run in watch mode (where supported) |
| `-c, --coverage` | Collect code coverage (frontend only) |

**Examples:**

```bash
scripe test                         # Run all tests
scripe test backend                 # Backend tests only
scripe test frontend --coverage     # Frontend with coverage
scripe test frontend --watch        # Watch mode
```

---

### `rebrand`

Perform a **complete platform rebrand** — find-and-replace the brand name across the entire codebase, rename files and directories, and update all configuration references. After running this command, **zero instances** of the old brand name will remain.

```bash
scripe rebrand --name <NewName> [options]
```

| Option | Description |
|---|---|
| `-n, --name <name>` | **(Required)** New brand name (e.g., `ACME`) |
| `--prefix <prefix>` | Cookie/storage prefix (default: lowercase name) |
| `--domain <domain>` | Platform domain (default: `<name>.com`) |
| `--skip-rename` | Skip directory/file renaming (content replacement only) |
| `--dry-run` | Preview all changes without applying them |
| `--confirm` | Skip interactive confirmation prompt |

**Examples:**

```bash
# Full rebrand with all options
scripe rebrand --name "ACME" --prefix "acme" --domain "acme.io"

# Preview what would change (safe — no files modified)
scripe rebrand --name "ACME" --dry-run

# Rebrand content only, keep old file/directory names
scripe rebrand --name "ACME" --skip-rename --confirm

# Non-interactive (CI/scripting)
scripe rebrand --name "MyPlatform" --confirm
```

#### How it works

The rebrand executes in **4 phases**:

| Phase | Description |
|---|---|
| **1. File scan** | Recursively collects all source files (`.cs`, `.ts`, `.tsx`, `.json`, `.csproj`, `.sln`, `.md`, `.html`, `.css`, `.yml`, etc.) — skips `node_modules`, `.git`, `dist`, `bin`, `obj` |
| **2. Content replacement** | Applies an ordered replacement map (30+ patterns) across all files. Longer/more-specific patterns are applied first to prevent partial-match corruption |
| **3. File & directory renaming** | Renames any file or directory containing "scripe" in its name (processes deepest paths first to avoid path conflicts) |
| **4. Summary & checklist** | Outputs statistics and a post-rebrand checklist |

#### What gets replaced

The replacement map covers all case variants and compound patterns:

| Category | Examples |
|---|---|
| **Database names** | `TemplateScripe` → `TemplateAcme` |
| **Project/directory names** | `SCRIPE-Backend`, `SCRIPE-Frontend` |
| **CLI tool references** | `scripe-cli`, `scripe-oauth-test` |
| **Config file references** | `scripe.config.json`, `scripe-config` |
| **Cookie/session names** | `scr_auth`, `scr_refresh_token`, `scr.oidc.session` |
| **Oracle DB usernames** | `SCRIPE_SHARED`, `SCRIPE_IDENTITY` |
| **Environment prefixes** | `SCRIPE_*` env vars |
| **Domain references** | `scripe.org`, `scripe.org` |
| **C# class names** | `ScripeDiagnostics`, `ScripeLocalizer`, `ScripeConfig` |
| **Generic brand variants** | `SCRIPE` (upper), `Scripe` (pascal), `scripe` (lower) |

> **Replacement order matters:** Longer, more-specific strings are replaced before shorter generic ones. For example, `scr_refresh_token` is replaced before the generic `scr_` prefix to prevent corrupted output like `acme_refresh_token` being double-processed.

#### Naming derivation

From the `--name` input, the CLI derives all case variants automatically:

| Input: `--name "ACME"` | Derived Value |
|---|---|
| Uppercase | `ACME` |
| Lowercase | `acme` |
| PascalCase | `Acme` |
| Prefix (from `--prefix` or lowercase) | `acme` |
| Domain (from `--domain` or `<lower>.com`) | `acme.com` |

#### Post-rebrand checklist

After a successful rebrand, the CLI outputs these manual follow-up steps:

1. **Rebuild the CLI:** `cd tools/<name>-cli && npm run build`
2. **Reinstall CLI globally:** `npm install -g .`
3. **Verify backend build:** `dotnet build`
4. **Verify frontend build:** `pnpm build`
5. **Clear browser cookies** (old cookie names won't work)
6. **Use the new CLI command name** (e.g., `acme` instead of `scripe`)

> **⚠️ This command is irreversible.** Always run with `--dry-run` first to preview changes. Use version control (git) to ensure you can revert if needed.

---

## Property Syntax

The `--properties` flag uses a compact DSL to define entity properties:

```
Name:Type[:modifier1][:modifier2]...
```

Multiple properties are comma-separated.

### Supported Types

| Type | C# Type | TypeScript | Zod Schema | Form Input |
|---|---|---|---|---|
| `string` | `string` | `string` | `z.string()` | `text` |
| `int` | `int` | `number` | `z.number().int()` | `number` |
| `long` | `long` | `number` | `z.number().int()` | `number` |
| `decimal` | `decimal` | `number` | `z.number()` | `number` |
| `double` | `double` | `number` | `z.number()` | `number` |
| `float` | `float` | `number` | `z.number()` | `number` |
| `bool` / `boolean` | `bool` | `boolean` | `z.boolean()` | `switch` |
| `datetime` | `DateTime` | `Date` | `z.coerce.date()` | `date` |
| `guid` | `Guid` | `string` | `z.string().uuid()` | `text` |

### Special Types

**Foreign Key:**

```
ClientId:FK:Client:required
```

Format: `Name:FK:TargetEntity[:modifiers]` → Generates `Guid` / `Guid?` with select input.

**Enum:**

```
Status:enum(Draft|Sent|Paid|Overdue):required:default(Draft)
```

Format: `Name:enum(Value1|Value2|...)[:modifiers]` → Generates C# enum, Zod `z.enum()`, TS union type.

### Modifiers

| Modifier | Effect | Example |
|---|---|---|
| `required` | Marks as non-optional | `Title:string:required` |
| `max(N)` | Maximum value/length | `Title:string:max(200)` |
| `min(N)` | Minimum value/length | `Amount:decimal:min(0)` |
| `maxLength(N)` | Maximum string length | `Code:string:maxLength(10)` |
| `minLength(N)` | Minimum string length | `Password:string:minLength(8)` |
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

## Templates

The CLI uses **66 Handlebars templates** to generate code:

### Backend Templates (46 files)

<details>
<summary>Module templates (24 files)</summary>

| Template | Generates |
|---|---|
| `Entity.cs.hbs` | Domain entity class |
| `IEntityRepository.cs.hbs` | Repository interface |
| `EntitySearchSpec.cs.hbs` | Search specification (Name + Description) |
| `EntityCommands.cs.hbs` | SCRIPE command records |
| `CreateEntityCommandHandler.cs.hbs` | Create handler |
| `UpdateEntityCommandHandler.cs.hbs` | Update handler |
| `DeleteEntityCommandHandler.cs.hbs` | Delete handler |
| `EntityQueries.cs.hbs` | SCRIPE query records |
| `GetEntitiesQueryHandler.cs.hbs` | List query handler |
| `GetEntityByIdQueryHandler.cs.hbs` | Detail query handler |
| `EntityResponse.cs.hbs` | Detail DTO |
| `EntityListResponse.cs.hbs` | List DTO |
| `CreateEntityRequest.cs.hbs` | Create request DTO |
| `UpdateEntityRequest.cs.hbs` | Update request DTO |
| `EntityMappingRule.cs.hbs` | SCRIPE explicit mapping rule |
| `EntityRepository.cs.hbs` | Repository implementation |
| `EntityController.cs.hbs` | REST API controller in `Controllers/{Module}/` (with `[EnableRateLimiting("per-user")]`) |
| `DbContext.cs.hbs` | Module DbContext |
| `DbContextFactory.cs.hbs` | Design-time factory for EF Core migrations |
| `Domain.csproj.hbs` | Domain project file |
| `Application.csproj.hbs` | Application project file |
| `Infrastructure.csproj.hbs` | Infrastructure project file |
| `ApplicationDI.cs.hbs` / `InfrastructureDI.cs.hbs` | DI registration |
| `GlobalUsings.cs.hbs` | Global using directives |
| `SoftDeleteCleanupJob.cs.hbs` | Background cleanup job |
| `en.json.hbs` / `ar.json.hbs` | Localization files |

</details>

<details>
<summary>Feature templates (18 files)</summary>

| Template | Generates |
|---|---|
| `FeatureEntity.cs.hbs` | Entity class |
| `FeatureIRepository.cs.hbs` | Repository interface |
| `FeatureSearchSpec.cs.hbs` | Search specification (first searchable property) |
| `FeatureCommands.cs.hbs` | Command records |
| `FeatureCreateHandler.cs.hbs` | Create handler |
| `FeatureUpdateHandler.cs.hbs` | Update handler |
| `FeatureDeleteHandler.cs.hbs` | Delete handler |
| `FeatureQueries.cs.hbs` | Query records |
| `FeatureGetAllHandler.cs.hbs` | List query handler |
| `FeatureGetByIdHandler.cs.hbs` | Detail query handler |
| `FeatureResponse.cs.hbs` | Detail DTO |
| `FeatureListResponse.cs.hbs` | List DTO |
| `FeatureCreateRequest.cs.hbs` | Create request DTO |
| `FeatureUpdateRequest.cs.hbs` | Update request DTO |
| `FeatureMappingRule.cs.hbs` | SCRIPE explicit mapping rule |
| `FeatureRepository.cs.hbs` | Repository implementation |
| `FeatureEntityConfig.cs.hbs` | EF entity configuration |
| `FeatureController.cs.hbs` | REST controller in `Controllers/{Module}/` (with `[EnableRateLimiting("per-user")]`) |

</details>

### Frontend Templates (20 files)

<details>
<summary>Module templates (12 files)</summary>

| Template | Generates |
|---|---|
| `di.ts.hbs` | DI container with `getModuleApiService()` |
| `index.ts.hbs` | Module barrel file |
| `page.tsx.hbs` | Next.js route page (server component) |
| `Entity.ts.hbs` | Zod schema entity |
| `IEntityRepository.ts.hbs` | Repository interface |
| `IEntityService.ts.hbs` | Service interface |
| `EntityModel.ts.hbs` | API DTO model |
| `EntityMapper.ts.hbs` | DTO ↔ Entity mapper |
| `EntityRepository.ts.hbs` | Repository implementation |
| `EntityService.ts.hbs` | Service implementation |
| `useEntityViewModel.ts.hbs` | TanStack Query ViewModel |
| `EntityListView.tsx.hbs` | List view component |

</details>

<details>
<summary>Feature templates (8 files)</summary>

| Template | Generates |
|---|---|
| `FeatureEntity.ts.hbs` | Entity schema |
| `FeatureIRepository.ts.hbs` | Repository interface |
| `FeatureModel.ts.hbs` | API model |
| `FeatureMapper.ts.hbs` | Entity mapper |
| `FeatureRepository.ts.hbs` | Repository implementation |
| `FeatureViewModel.ts.hbs` | TanStack Query ViewModel |
| `FeatureListView.tsx.hbs` | List view component |
| `FeaturePage.tsx.hbs` | Route page |

</details>

---

## Security Defaults

Generated controllers include these security features out of the box:

| Feature | Attribute | Description |
|---------|-----------|-------------|
| Authorization | `[Authorize]` | JWT required for all endpoints |
| Rate Limiting | `[EnableRateLimiting("per-user")]` | 100 req/min per user (sliding window) |
| Admin Guard | `[AdminOnly]` | Module controllers (feature controllers omit this) |
| Permissions | `[PermissionRequired("...")]` | Per-endpoint permission checks |
| Max Page Size | `pageSize = Math.Min(pageSize, 100)` | Prevents over-fetching |

Additional security middleware applied globally in `Program.cs`:

| Middleware | Purpose |
|-----------|--------|
| CSRF (Double-Submit Cookie) | Validates `X-CSRF-Token` header matches `csrf_token` cookie |
| Replay Protection | Validates `X-Request-Timestamp` + `X-Request-Nonce` uniqueness |
| Auth Rate Limiting | `Login` policy (10 req/5 min) on auth controllers |

See [Defense-in-Depth docs](../SCRIPE-Backend/docs/features/defense-in-depth.md) for full details.

---

## Architecture

### Project Structure

```
tools/scripe-cli/
├── bin/
│   └── scripe.ts                  # CLI entry point (Commander.js)
├── src/
│   ├── commands/                  # 17 command modules
│   │   ├── new-module.ts          # Full-stack module scaffolding
│   │   ├── new-feature.ts         # CRUD entity generation
│   │   ├── remove-module.ts       # Full module removal + unwiring
│   │   ├── remove-feature.ts      # Entity removal + unwiring
│   │   ├── add-bg-service.ts      # Add background cleanup job
│   │   ├── remove-bg-service.ts   # Remove background cleanup job
│   │   ├── db.ts                  # Multi-database EF Core migration management
│   │   ├── db-extended.ts         # Schema compare, snapshots, export/import, anonymize
│   │   ├── codegen.ts             # Granular generators (event, spec, validator, enum, etc.)
│   │   ├── codegen-extended.ts    # Extended generators (dto, mapper, repository, service, etc.)
│   │   ├── architecture.ts        # Graph, stats, diff, inspect, complexity, search, config
│   │   ├── enterprise.ts          # Cache, tenants, webhooks, features, CI, secrets scan
│   │   ├── rebrand.ts             # Full platform rebranding
│   │   ├── sync-api.ts            # Swagger → TypeScript proxy generation
│   │   ├── run-tests.ts           # Test runner
│   │   └── printer.ts             # Colored console utilities
│   ├── config/
│   │   └── scripe-config.ts       # Config loader (finds scripe.config.json)
│   ├── generators/
│   │   ├── backend/
│   │   │   ├── module-generator.ts  # Backend module scaffolding + 12 wiring functions
│   │   │   ├── feature-generator.ts # Backend CRUD file generation + wiring
│   │   │   └── sln-modifier.ts      # .sln file project injection
│   │   └── frontend/
│   │       ├── module-generator.ts  # Frontend module scaffolding + wiring
│   │       └── feature-generator.ts # Frontend CRUD file generation + wiring
│   ├── parsers/
│   │   └── property-parser.ts     # Property DSL parser (412 lines)
│   └── utils/
│       ├── file-ops.ts            # File I/O, stripJsonComments, normalize line endings
│       ├── guid.ts                # Visual Studio GUID generation for .sln files
│       ├── logger.ts              # Colored console output (chalk)
│       ├── naming.ts              # 9 naming convention converters
│       └── template-engine.ts     # Handlebars template renderer
├── templates/
│   ├── backend/                   # 45 Handlebars templates
│   └── frontend/                  # 20 Handlebars templates
├── package.json
├── tsconfig.json
└── scripe.config.json             # Project-level configuration
```

### Naming Conventions

The CLI automatically generates all naming variants from a PascalCase input:

| Variant | Example (`InvoiceItem`) | Usage |
|---|---|---|
| `name` | `InvoiceItem` | C# class names, PascalCase identifiers |
| `namePlural` | `InvoiceItems` | Collection names, Controller names |
| `camelName` | `invoiceItem` | TS variable names |
| `camelNamePlural` | `invoiceItems` | TS collection variables |
| `kebabName` | `invoice-item` | File names, URLs, CSS classes |
| `kebabNamePlural` | `invoice-items` | Route paths |
| `snakeName` | `invoice_item` | Database columns |
| `snakeNamePlural` | `invoice_items` | Database tables |
| `upperSnakeName` | `INVOICE_ITEM` | Environment variables, permission constants |

### Dependencies

| Package | Version | Purpose |
|---|---|---|
| `commander` | ^13.1.0 | CLI framework (arguments, options, help) |
| `handlebars` | ^4.7.8 | Template engine for code generation |
| `chalk` | ^5.4.1 | Colored terminal output |
| `inquirer` | ^12.4.2 | Interactive prompts (reserved for future use) |
| `ora` | ^8.2.0 | Spinner animations (reserved for future use) |
| `pluralize` | ^8.0.0 | Smart singular/plural conversion |
| `uuid` | ^11.1.0 | GUID generation for .sln project references |

### Dev Dependencies

| Package | Version | Purpose |
|---|---|---|
| `typescript` | ^5.7.3 | TypeScript compiler |
| `tsx` | ^4.19.3 | Direct TypeScript execution for dev |
| `vitest` | ^3.0.5 | Test framework |
| `@types/node` | ^22.13.4 | Node.js type definitions |
| `@types/pluralize` | ^0.0.33 | Pluralize type definitions |
| `@types/uuid` | ^10.0.0 | UUID type definitions |

---

## Extended Scaffolding Generators (v3.5)

These commands generate individual code artifacts for fine-grained control, complementing the existing `new-feature` mega-generator.

### `new-dto`

Generate Request/Response DTOs for an entity.

```bash
scripe new-dto <module> <entity> [options]
```

| Argument | Description |
|---|---|
| `<module>` | Target module (e.g., `Products`) |
| `<entity>` | Entity name (e.g., `Invoice`) |

| Option | Description |
|---|---|
| `-p, --properties <props>` | Property definitions for auto-population |
| `--dry-run` | Preview without creating files |

**Generated files:**

```
{Module}.Application/DTOs/{Entity}/
├── {Entity}Response.cs             # Full detail response DTO
├── {Entity}ListResponse.cs         # Lightweight list item DTO
├── Create{Entity}Request.cs        # Input for creation
└── Update{Entity}Request.cs        # Input for update
```

**Example:**
```bash
scripe new-dto Products Invoice -p "Title:string:required,Amount:decimal"
scripe new-dto Identity Tenant --dry-run       # Preview only
```

---

### `new-mapper`

Generate an SCRIPE explicit mapping rule that maps between entity and DTOs.

```bash
scripe new-mapper <module> <entity> [--dry-run]
```

**Generated file:** `{Module}.Application/Mapping/{Entity}MappingRule.cs`

Maps: `{Entity}` ↔ `{Entity}Response`, `{Entity}ListResponse`, `Create{Entity}Request`, `Update{Entity}Request`

---

### `new-repository`

Generate repository interface + implementation pair for an entity.

```bash
scripe new-repository <module> <entity> [--dry-run]
```

**Generated files:**

| File | Location |
|---|---|
| `I{Entity}Repository.cs` | `{Module}.Domain/Interfaces/` |
| `{Entity}Repository.cs` | `{Module}.Infrastructure/Persistence/` |

Inherits from `IRepository<{Entity}>` base interface and auto-wires into DI.

---

### `new-service`

Generate an Application-layer service class for complex cross-entity orchestration.

```bash
scripe new-service <module> <name> [--dry-run]
```

| Argument | Description |
|---|---|
| `<name>` | Service name (e.g., `InvoiceCalculation`) |

**Generated file:** `{Module}.Application/Services/{Name}Service.cs`

Includes constructor injection boilerplate for `IUnitOfWork`, `ILogger<T>`, and relevant repositories.

---

### `new-seeder`

Generate a development/UAT `IModuleDevDataSeeder` class and wire it into `{Module}.Infrastructure/DependencyInjection.cs`.

```bash
scripe new-seeder <module> <name> [--dry-run]
```

**Generated file:** `{Module}.Infrastructure/Persistence/Seeding/{Name}Seeder.cs`

**Auto-wiring:** Registers `services.AddScoped<IModuleDevDataSeeder, {Name}Seeder>();` in `{Module}.Infrastructure/DependencyInjection.cs` so `DevDataSeederRunner` discovers it during `scripe db seed --dev`.

---

### `new-test`

Generate unit or integration test boilerplate with xUnit + Moq.

```bash
scripe new-test <module> <entity> [options]
```

| Option | Description |
|---|---|
| `-t, --type <type>` | Test type: `unit` (default) or `integration` |
| `--dry-run` | Preview without creating files |

**Generated file (unit):** `tests/{Module}.Tests/{Entity}Tests.cs`
**Generated file (integration):** `tests/{Module}.IntegrationTests/{Entity}IntegrationTests.cs`

Includes test methods for Create, GetById, Update, Delete with AAA (Arrange-Act-Assert) pattern.

---

### `new-controller`

Generate a standalone REST API controller following SCRIPE conventions.

```bash
scripe new-controller <module> <entity> [--dry-run]
```

**Generated file:** `Host/API/Controllers/{Module}/{Entities}Controller.cs`

Includes: `[Authorize]`, `[AdminOnly]`, `[EnableRateLimiting("per-user")]`, `[PermissionRequired("...")]` for all 5 CRUD endpoints (GET list, GET by ID, POST, PUT, DELETE).

---

### `new-job`

Generate a background job class (supports Hangfire, Quartz.NET, or Native).

```bash
scripe new-job <module> <name> [options]
```

| Option | Description |
|---|---|
| `-s, --schedule <cron>` | Cron schedule (default: `"0 3 * * *"` = 3:00 AM daily) |
| `--dry-run` | Preview without creating files |

**Generated file:** `{Module}.Infrastructure/BackgroundJobs/{Name}Job.cs`

**Auto-wiring:** Registers in `BackgroundJobsConfiguration.cs` with the specified schedule.

---

### `new-integration-test`

Scaffold a complete integration test project for a module.

```bash
scripe new-integration-test <module> [--dry-run]
```

**Generated project:** `tests/{Module}.IntegrationTests/`

Includes:
- `.csproj` with `WebApplicationFactory` references
- `CustomWebApplicationFactory.cs` with in-memory SQLite provider
- `BaseIntegrationTest.cs` with HTTP client setup
- Sample CRUD integration test file

---

### `scaffold full`

The **mega-generator** — creates everything for an entity in one command.

```bash
scripe scaffold full <module> <entity> -p "<properties>" [--dry-run]
```

**Generates ALL of the following in one shot:**

| Layer | Files |
|---|---|
| **Domain** | Entity, Repository interface, Search specification, Enum (if any) |
| **Application** | Commands (3), Queries (2), DTOs (4), Mapper, Validator |
| **Infrastructure** | Repository implementation, EF Configuration, Background job entity |
| **Host** | REST Controller |
| **Tests** | Unit test class |
| **Frontend** | Entity, Repository, Model, Mapper, ViewModel, ListView, Route page |

Equivalent to running `new-feature` + `new-dto` + `new-mapper` + `new-test` + `new-controller` combined.

---

## Architecture Intelligence Commands (v3.5)

### `graph`

Visualize module dependency relationships as a graph.

```bash
scripe graph [options]
```

| Option | Description |
|---|---|
| `--format <type>` | Output format: `mermaid` (default), `text`, or `json` |
| `--json` | Shorthand for `--format json` |

**Output (Mermaid):**
```mermaid
graph LR
  Identity --> Core
  Entitlements --> Core
  Entitlements --> Identity
  Products --> Core
```

**Use case:** Spot circular dependencies, understand architecture at a glance, generate documentation diagrams.

---

### `stats`

Display comprehensive codebase metrics.

```bash
scripe stats [--json]
```

**Output example:**
```
📊 SCRIPE Codebase Statistics
────────────────────────────────
Modules:        5 backend, 8 frontend
Entities:       23 total
Lines of Code:  142,891 (backend: 98,234 | frontend: 44,657)
Files:          1,847
Endpoints:      67 REST API
Permissions:    45 seeded
Migrations:     12 applied
Test Coverage:  78.4% backend, 65.2% frontend
```

---

### `diff`

Show what changed in a specific module since a git reference.

```bash
scripe diff <module> [options]
```

| Option | Description |
|---|---|
| `--since <ref>` | Git ref to compare against (tag, commit, branch). Default: `HEAD~10` |

**Output:** Filtered `git diff` showing only files within the module's backend and frontend directories.

---

### `inspect`

Deep-dive analysis of a single module's internals.

```bash
scripe inspect <module>
```

**Output:**
```
🔍 Module: Identity
────────────────────────────────
Entities:       Admin, RefreshToken, Permission, Role
Enums:          AdminStatus, TokenType
Domain Events:  AdminCreatedEvent, PasswordChangedEvent
Commands:       12 (Create, Update, Delete × 4 entities)
Queries:        8 (GetAll, GetById × 4 entities)
Migrations:     5 applied, 0 pending
Validators:     4 FluentValidation
Background Jobs: AdminSoftDeleteCleanupJob
Layer Sizes:    Domain: 2.1KB | Application: 14.3KB | Infrastructure: 8.7KB
```

---

### `unused`

Detect dead code, orphaned permissions, and unused endpoints.

```bash
scripe unused [options]
```

| Option | Description |
|---|---|
| `-t, --type <type>` | What to scan: `permissions`, `endpoints`, `imports`, `css` |
| `-m, --module <module>` | Scope to a specific module |

Scans for:
- **Permissions** seeded but never referenced in `[PermissionRequired]` attributes
- **Endpoints** defined in controllers but unreachable from frontend
- **Imports** unused TypeScript imports
- **CSS** orphaned CSS classes

---

### `complexity`

Report cyclomatic complexity for all handlers and components.

```bash
scripe complexity [-m <module>]
```

**Output:** Top 20 most complex files, sorted by nesting depth and branching factor. Flags files exceeding threshold for refactoring.

---

### `coverage merge`

Merge .NET and Jest/Vitest coverage reports into a unified HTML report.

```bash
scripe coverage merge [--output <dir>]
```

**Default output:** `./coverage-report/index.html`

Combines `cobertura.xml` (dotnet) and `coverage-final.json` (Jest) into a single report showing total platform coverage.

---

### `config show`

Display the resolved CLI configuration with all defaults applied.

```bash
scripe config show [--resolved] [--json]
```

Shows: `scripe.config.json` values, resolved absolute paths, detected database provider, active modules, and environment state.

---

### `search`

Full-text search across all source files in the project.

```bash
scripe search <query> [options]
```

| Option | Description |
|---|---|
| `--scope <scope>` | Limit to `backend` or `frontend` |
| `--max-results <n>` | Maximum results (default: 25) |

Uses `grep -rnI` internally. Excludes `node_modules/`, `bin/`, `obj/`, `.next/`, `dist/`.

---

### `open`

Quick-open a target in the default browser or file explorer.

```bash
scripe open <target>
```

| Target | Opens |
|---|---|
| `studio` | Studio UI at `http://localhost:4200` |
| `swagger` | Swagger UI at `https://localhost:5035/swagger` |
| `frontend` | Frontend at `http://localhost:3000` |
| `dashboard` | Studio dashboard |
| `<module>` | Module directory in file explorer |

---

### `arch-check`

Scan the codebase for architecture compliance violations against established Clean Architecture, CQRS, and DDD rules.

```bash
scripe arch-check [options]
```

| Option | Description | Default |
|---|---|---|
| `--target <target>` | Scan target: `all`, `frontend`, `backend` | `all` |
| `--depth <depth>` | Scan depth: `quick` (structure), `standard` (+imports), `deep` (full validation) | `deep` |
| `-m, --module <modules...>` | Scan specific module(s) only | all modules |
| `--exclude <modules...>` | Exclude module(s) from the scan | `_template` |
| `--rules <rules...>` | Run only specific rule IDs (e.g., `FE-001 BE-007`) | all rules |
| `--export <format>` | Export report as `docx`, `html`, or `json` | — |
| `-o, --output <path>` | Output directory for exported report | `./reports` |
| `--json` | Output raw JSON to stdout (for CI) | — |

**Examples:**

```bash
# Full deep scan of everything
scripe arch-check

# Quick structure check for frontend only
scripe arch-check --target frontend --depth quick

# Scan specific backend module in deep mode
scripe arch-check --target backend -m Identity --depth deep

# Exclude certain modules
scripe arch-check --exclude docs home _template

# Run only specific rules
scripe arch-check --rules FE-001 FE-011 BE-007

# Export as DOCX report
scripe arch-check --export docx -o ./reports/

# JSON output for CI pipeline (exits with code 1 if critical violations found)
scripe arch-check --json
```

**Frontend Rules (16 rules, IDs: FE-001 to FE-016):**

| ID | Rule | Depth | Severity |
|---|---|---|---|
| FE-001 | Entity class exists in `domain/entities/` | quick | 🔴 Critical |
| FE-002 | IService interface exists in `domain/interfaces/` | quick | 🔴 Critical |
| FE-003 | IRepository interface exists in `domain/interfaces/` | quick | 🔴 Critical |
| FE-004 | Data models exist in `data/models/` | quick | 🔴 Critical |
| FE-005 | Mapper exists in `data/mappers/` | quick | 🟡 Warning |
| FE-006 | Service implementation exists in `data/services/` | quick | 🔴 Critical |
| FE-007 | Repository implementation exists in `data/repositories/` | quick | 🔴 Critical |
| FE-008 | ViewModel hook exists in `presentation/viewmodels/` | quick | 🔴 Critical |
| FE-009 | View component exists in `presentation/views/` | quick | 🔴 Critical |
| FE-010 | Entity has constructor + copyWith pattern | deep | 🟡 Warning |
| FE-011 | ViewModel never imports IApiService directly | standard | 🔴 Critical |
| FE-012 | View never imports data layer directly | standard | 🔴 Critical |
| FE-013 | Service takes IApiService in constructor | deep | 🟡 Warning |
| FE-014 | Feature registered in DI container | deep | 🟡 Warning |
| FE-015 | Barrel export (index.ts) exists | standard | 🔵 Info |
| FE-016 | Mapper has static toEntity() with null-coalescing | deep | 🔵 Info |

**Backend Rules (14 rules, IDs: BE-001 to BE-014):**

| ID | Rule | Depth | Severity |
|---|---|---|---|
| BE-001 | 3-project layout (Domain/Application/Infrastructure) | quick | 🔴 Critical |
| BE-002 | Entities inherit AuditableEntity | standard | 🔴 Critical |
| BE-003 | Entity uses Guid Id | deep | 🟡 Warning |
| BE-004 | Commands use ICommand\<T\> record pattern | standard | 🔴 Critical |
| BE-005 | Queries use IQuery\<T\> record pattern | standard | 🔴 Critical |
| BE-006 | DTOs exist for entities | quick | 🟡 Warning |
| BE-007 | Controller only dispatches to ISender | deep | 🔴 Critical |
| BE-008 | Application never references Infrastructure | standard | 🔴 Critical |
| BE-009 | Domain has zero module project references | standard | 🔴 Critical |
| BE-010 | Repository interface in Domain, impl in Infrastructure | standard | 🟡 Warning |
| BE-011 | Handlers return Result\<T\> (no throw for business logic) | deep | 🔴 Critical |
| BE-012 | Write handlers use IUnitOfWork | deep | 🟡 Warning |
| BE-013 | EF entity configurations exist | quick | 🔵 Info |
| BE-014 | FluentValidation validators exist | deep | 🔵 Info |

**Health Score Calculation:**

```
Score = max(0, 100 - (critical × 10) - (warning × 3) - (info × 1))
```

| Score Range | Label |
|---|---|
| 90–100 | 🟢 Excellent |
| 80–89 | 🟢 Good |
| 60–79 | 🟡 Needs Work |
| 40–59 | 🟡 Poor |
| 0–39 | 🔴 Critical |

**CI Integration:**

```yaml
# GitHub Actions
- name: Architecture Check
  run: scripe arch-check --json > arch-report.json
  # Exits with code 1 if critical violations found
```

---

## Extended Database Commands (v3.5)

### `db compare`

**Not yet implemented as a real schema diff.** `<source>`/`<target>` are accepted but not
connected to -- the command only lists local migration-file counts per module/provider from
the current checkout, the same regardless of what you pass for `<source>`/`<target>`.

```bash
scripe db compare <source> <target> [-m <module>]
```

| Argument | Description |
|---|---|
| `<source>` | Accepted, echoed to output, not otherwise used yet |
| `<target>` | Accepted, echoed to output, not otherwise used yet |

**Output:** Migration file counts per module/provider (not an actual diff of two databases).

---

### `db snapshot`

Create a point-in-time backup before destructive operations.

```bash
scripe db snapshot [-m <module>] [--output <dir>]
```

Creates a timestamped `.bak` / `.sql` dump in `./backups/`. Automatically triggered before `db reset` for safety.

---

### `db history`

Display a timeline of all applied migrations with dates and sequence.

```bash
scripe db history [-m <module>]
```

**Output:**
```
📜 Migration History — Identity
─────────────────────────────────────────────
  #1  20240101_Initial              2024-01-01 10:23:45
  #2  20240115_AddRoles             2024-01-15 14:02:13
  #3  20240201_AddRefreshTokens     2024-02-01 09:45:00
  ⏳  20240301_AddAuditLog          PENDING
```

---

### `db generate-seed`

Scaffolds a registered `IModuleDevDataSeeder` class file (`{Module}.Infrastructure/Persistence/Seeding/{Entity}DevDataSeeder.cs`) and wires it into `{Module}.Infrastructure/DependencyInjection.cs`. **Does not query the database or read current rows** -- populate `GetSeedData()` with your dev/UAT dataset.

```bash
scripe db generate-seed <module> <entity> [--dry-run]
```

---

### `db anonymize`

**Not yet implemented.** Currently prints the anonymization strategy below and points you at
`scripe db export --format sql` to generate your own scrubbing script by hand -- it does not
connect to or modify the database, with or without `--dry-run`.

```bash
scripe db anonymize [-m <module>] [--dry-run]
```

Planned column-pattern mapping (not yet applied):

| Column Pattern | Anonymization |
|---|---|
| `*Email*` | `user{n}@example.com` |
| `*Name*`, `*FirstName*`, `*LastName*` | Faker-generated names |
| `*Phone*` | `+1-555-{random}` |
| `*Address*` | `{n} Example Street` |

---

### `db export`

```bash
scripe db export [-m <module>] [--format <type>] [--output <file>]
```

| Option | Default | Description |
|---|---|---|
| `--format` | `json` | Export format: `sql` or `json` |
| `--output` | `./exports/` | Output directory |
| `-m` | `Identity` | Scope to specific module |

- `--format sql`: generates a **schema** script via `dotnet ef dbcontext script` (CREATE TABLE
  DDL) -- not a data dump of table rows.
- `--format json` (the default): **not yet implemented.** Only prints the target output
  directory and a message pointing at the application's own export endpoint; no file is written.

---

### `db import`

**Not yet implemented.** Currently only checks that `<file>` exists on disk, then tells you to
import it with your own database tool -- it does not parse or execute the file's contents.

```bash
scripe db import <file> [-m <module>]
```

---

## Enterprise & DevOps Commands (v3.5)

### `cache flush`

Manage Redis cache — flush all or scope to tenant/prefix.

```bash
scripe cache flush [options]
```

| Option | Description |
|---|---|
| `--all` | Flush the entire Redis cache |
| `--tenant <id>` | Flush only keys for a specific tenant |
| `--prefix <key>` | Flush keys matching a prefix pattern |

> ⚠️ Without options, this command prompts for confirmation.

---

### `cache stats`

Display Redis memory usage, key distribution, and hit/miss statistics.

```bash
scripe cache stats
```

**Output:**
```
🗄️  Redis Cache Statistics
─────────────────────────────────
Memory Used:    45.2 MB / 256 MB
Total Keys:     12,453
Hit Rate:       94.7%
Key Prefixes:   Admin: 2,341 | Tenant: 8,112 | Feature: 2,000
Eviction Policy: allkeys-lru
```

---

### `tenant list`

List all tenants with subscription status and metadata.

```bash
scripe tenant list [--json]
```

---

### `tenant clone`

Deep clone a tenant and its data for local debugging.

```bash
scripe tenant clone <id> [--target <name>]
```

Creates a complete copy of tenant data (users, settings, subscriptions) under a new tenant name. Useful for reproducing production issues safely.

---

### `tenant export`

Export all data scoped to a single tenant.

```bash
scripe tenant export <id> [--format json|sql]
```

Exports only rows associated with the specified tenant — useful for GDPR data export requests.

---

### `webhook test`

Dispatch a test webhook payload to verify integration.

```bash
scripe webhook test <eventType> [--url <target>]
```

| Argument | Description |
|---|---|
| `<eventType>` | Event type to simulate (e.g., `SubscriptionCreated`, `TenantDeleted`) |

Sends a properly formatted webhook payload with test data to the specified URL (or the default registered endpoint).

---

### `feature toggle`

Enable or disable feature flags from the command line.

```bash
scripe feature toggle <name> [options]
```

| Option | Description |
|---|---|
| `--enable` | Enable the feature |
| `--disable` | Disable the feature |
| `--tenant <id>` | Scope to a specific tenant (override) |

---

### `feature list`

Show all registered features with their current values.

```bash
scripe feature list [--tenant <id>] [--json]
```

Displays the feature resolution chain: `TenantOverride → EditionFeature → DefaultValue`.

---

### `benchmark`

Run HTTP load testing against any API endpoint.

```bash
scripe benchmark <url> [options]
```

| Option | Default | Description |
|---|---|---|
| `--rps <n>` | `50` | Requests per second |
| `--duration <time>` | `10s` | Test duration |

**Output:** P50, P95, P99 latency, error rate, throughput, and status code distribution.

---

### `changelog`

Auto-generate CHANGELOG.md from conventional git commits.

```bash
scripe changelog [--since <ref>] [--output <file>]
```

Groups commits by type: `feat:`, `fix:`, `docs:`, `refactor:`, `perf:`, `test:`, `chore:`.

---

### `publish`

Build and package the platform for deployment.

```bash
scripe publish [-t <target>]
```

| Target | Output |
|---|---|
| `docker` | Build Docker images and tag with current version |
| `zip` | Create deployable ZIP archive |
| `azure` | Publish to Azure App Service |

---

### `init-contributor`

One-command setup for new team members.

```bash
scripe init-contributor
```

Runs: `.env` copy from `.env.example` → `dotnet restore` → `pnpm install` → `npm run build` (CLI) → `scripe doctor` → Git hooks setup.

---

### `report`

Generate a comprehensive platform health report.

```bash
scripe report [--format text|json|html]
```

Includes: module inventory, entity count, migration status, test coverage, dependency audit, code complexity summary.

---

### `ci-pipeline`

Scaffold CI/CD pipeline configuration files.

```bash
scripe ci-pipeline [-p <provider>]
```

| Provider | Generated File |
|---|---|
| `github` | `.github/workflows/ci.yml` |
| `gitlab` | `.gitlab-ci.yml` |
| `azure` | `azure-pipelines.yml` |

Includes: lint, format, build, test, migration check, and deploy stages.

---

### `upgrade`

Self-update the CLI tools from the current source.

```bash
scripe upgrade
```

Rebuilds the CLI (`npm run build` in `tools/scripe-cli/`), re-links the global binary, and verifies the new version.

---

### `trace`

Terminal-based OpenTelemetry trace viewer.

```bash
scripe trace [--port <port>]
```

Connects to the running backend's OpenTelemetry exporter and displays request traces in the terminal. Default port: `5000`.

---

## Security & Compliance Commands (v3.5)

### `license check`

Scan all project dependencies for license compliance.

```bash
scripe license check
```

Verifies that all npm and NuGet packages use approved licenses (MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC). Flags any packages with copyleft (GPL) or unknown licenses.

---

### `secret-scan`

Detect accidentally committed secrets, API keys, and credentials.

```bash
scripe secret-scan
```

Scans for: JWT secrets, API keys, connection strings with passwords, AWS/Azure keys, private keys, and tokens in all source files. Excludes `node_modules/`, `.git/`, `bin/`, `obj/`.

---

### `cors check`

Validate CORS configuration against the running backend.

```bash
scripe cors check [--url <url>]
```

| Option | Default | Description |
|---|---|---|
| `--url` | `https://localhost:5035` | Backend URL to test |

Sends preflight requests and validates: allowed origins, methods, headers, credentials policy, and max-age configuration.

---

### `permissions audit`

Cross-reference seeded permissions against actual usage in controllers.

```bash
scripe permissions audit [-m <module>]
```

**Output:**
```
🔐 Permissions Audit
─────────────────────────────────
✅ Used:     42 permissions actively referenced
⚠️  Orphaned: 3 seeded but never used
   • products.reports.export
   • identity.admins.bulk_delete  
   • settings.notifications.manage
❌ Missing:  1 used but not seeded
   • entitlements.billing.refund
```

---

## Quick Reference (110+ Commands)

### Module & Feature Lifecycle

```bash
scripe new-module <Name>                          # Full stack (backend + frontend)
scripe new-module <Name> --backend-only           # Backend only
scripe new-module <Name> --frontend-only          # Frontend only
scripe new-module <Name> --with-no-entity         # Bare skeleton
scripe new-module <Name> --dry-run                # Preview only

scripe new-feature <Module> <Entity> -p "<props>" # Add CRUD entity
scripe new-feature <M> <E> -p "..." --backend-only

scripe remove-module <Name> --confirm             # Full removal
scripe remove-feature <Module> <Entity> --confirm # Feature removal
scripe remove-module --last --confirm             # Last created module
```

### Granular Code Generators

```bash
scripe new-event <Module> <Event> -p "UserId:Guid,Email:string"
scripe new-spec <Module> <Entity> --filter "search,status"
scripe new-validator <Module> <Command> -p "Title:required:maxLength(200)"
scripe new-enum <Module> <Name> "Draft,Sent,Paid,Cancelled"
scripe new-middleware <Name> --wire
scripe new-hook <Module> <useName>
scripe new-component <Module> <Name> --type view
scripe new-page <route> --permission "reports.view"
```

### Extended Scaffolding (v3.5)

```bash
scripe new-dto <Module> <Entity>                  # Request/Response DTOs
scripe new-mapper <Module> <Entity>               # SCRIPE explicit mapping rule
scripe new-repository <Module> <Entity>           # Repository + interface
scripe new-service <Module> <Name>                # Application service
scripe new-seeder <Module> <Name>                 # Database seeder
scripe new-test <Module> <Entity> [-t unit|int]   # Unit or integration test
scripe new-controller <Module> <Entity>           # REST API controller
scripe new-job <Module> <Name> [-s "0 3 * * *"]   # Background job (cron)
scripe new-integration-test <Module>              # Full integration test project
scripe scaffold full <Module> <Entity> -p "<props>" # All-in-one mega-generator
```

### Database Lifecycle

```bash
scripe db add-migration <Name> -m <Module>        # All 3 providers
scripe db add-migration <Name> -m <Module> -p Oracle
scripe db update -m <Module>                      # Auto-detect provider
scripe db update --all                            # All modules
scripe db remove-migration -m <Module>

# Extended (v3.5)
scripe db compare <source> <target> [-m <Module>] # NOT YET IMPLEMENTED -- lists local migration counts only
scripe db snapshot [-m <Module>]                  # Backup snapshot
scripe db history [-m <Module>]                   # Migration timeline
scripe db generate-seed <Module> <Entity>         # Scaffolds & registers IModuleDevDataSeeder template (no DB read)
scripe db anonymize [-m <Module>] [--dry-run]     # NOT YET IMPLEMENTED -- prints guidance only
scripe db export [--format sql|json] [-m <Module>] # sql = schema script; json (default) NOT YET IMPLEMENTED
scripe db import <file> [-m <Module>]             # NOT YET IMPLEMENTED -- validates file exists only

scripe db seed                                    # Production seeders
scripe db seed -m Venue                           # Module-scoped production seeder
scripe db seed --dev -m Identity                  # Module-scoped dev seeders (non-production only)
scripe db reseed -m <Module> --confirm            # Roll back/reapply module migrations, then reseed (non-production only)
scripe db status --all                            # Pending vs applied
scripe db reset -m <Module> --confirm             # Roll back/reapply selected module migrations, then reset seed data (development/local only)
scripe db backup --all                            # Backup all databases
```

`scripe db status` reports applied state only when EF Core can verify migration history. If the database is unreachable or EF cannot determine applied status, JSON reports `status: "unknown"` and `applied: null`, and the command exits nonzero.

### Build & Dev

```bash
scripe build backend          # dotnet build
scripe build frontend         # pnpm run build
scripe build all              # Build everything
scripe build cli              # Rebuild CLI

scripe dev frontend           # Next.js dev server
scripe dev backend            # .NET dev server
scripe dev all                # Both concurrently
scripe install                # All dependencies
scripe restore                # dotnet restore + pnpm install
```

### Production Servers

```bash
scripe start frontend                   # next start + open browser
scripe start backend                    # dotnet run --Release
scripe start backend --published        # From pre-built DLL
scripe start all                        # Both + open browser
scripe start all --published --no-browser
scripe start frontend -p 3001           # Custom port
```

### Code Quality & CI

```bash
scripe lint                             # Full lint
scripe lint frontend --fix              # Auto-fix
scripe format                           # Prettier + dotnet format
scripe format --check                   # CI verify-only
scripe check                            # Full gate (lint+format+build+test+locales)
scripe check --quick                    # Skip tests
scripe check --fix                      # Auto-fix then verify
scripe analyze frontend                 # Bundle size analysis
scripe validate-locales                 # EN↔AR parity
```

### Architecture Intelligence (v3.5)

| Command | Description |
|---|---|
| `scripe graph [--format mermaid\|text] [--json]` | Module dependency visualization |
| `scripe stats [--json]` | Codebase metrics (LOC, files, modules, entities) |
| `scripe diff <module> [--since <ref>]` | Git changes since tag/commit |
| `scripe inspect <module>` | Deep module analysis (entities, enums, events, commands, queries, migrations, layer sizes) |
| `scripe unused [-t permissions\|endpoints] [-m <module>]` | Dead code / orphan permission detection |
| `scripe complexity [-m <module>]` | Cyclomatic complexity report (top 20 files) |
| `scripe coverage merge [--output <dir>]` | Merge .NET + Jest coverage reports |
| `scripe config show [--resolved] [--json]` | Display resolved CLI configuration |
| `scripe search <query> [--scope backend\|frontend] [--max-results 25]` | Full-text codebase search |
| `scripe open <target>` | Quick open: `studio`, `swagger`, `frontend`, `dashboard`, or any module name |
| `scripe arch-check [--target all\|frontend\|backend] [--depth quick\|standard\|deep] [-m <modules>] [--export docx\|html]` | Architecture compliance auditor (30 rules) |

### Enterprise & DevOps (v3.5)

| Command | Description |
|---|---|
| `scripe cache flush [--tenant <id>] [--prefix <key>] [--all]` | Redis cache management |
| `scripe cache stats` | Redis memory & key statistics |
| `scripe tenant list [--json]` | List all tenants |
| `scripe tenant clone <id> [--target <name>]` | Clone tenant data |
| `scripe tenant export <id> [--format json\|sql]` | Export tenant data |
| `scripe webhook test <eventType> [--url <url>]` | Test webhook delivery |
| `scripe feature toggle <name> [--tenant <id>] [--enable\|--disable]` | Toggle feature flags |
| `scripe feature list [--json]` | List all feature flags |
| `scripe changelog [--since <ref>] [--output <file>]` | Auto-generate CHANGELOG from git |
| `scripe publish [-t docker\|zip\|azure]` | Build & package for deployment |
| `scripe init-contributor` | Setup project for new developer |
| `scripe report [--format text\|json\|html]` | Full platform health report |
| `scripe ci-pipeline [-p github\|gitlab\|azure]` | Scaffold CI/CD configuration |
| `scripe benchmark <url> [--rps 50] [--duration 10s]` | HTTP load testing |
| `scripe upgrade` | Self-upgrade CLI from source |

### Security & Compliance (v3.5)

| Command | Description |
|---|---|
| `scripe license check` | Scan all dependency licenses for compliance |
| `scripe secret-scan` | Detect leaked credentials in source code |
| `scripe cors check [--url <url>]` | Validate CORS configuration |
| `scripe permissions audit [-m <module>]` | Audit seeded vs used permissions |

### Package Management

```bash
scripe add frontend <packages...>                 # pnpm add
scripe add frontend <packages...> -D              # pnpm add --dev
scripe add backend <packages...> -m Identity      # dotnet add package
scripe remove-pkg frontend <packages...>          # pnpm remove
scripe remove-pkg backend <packages...> -m Identity
scripe outdated                                   # All targets
scripe deps frontend                              # Show dep list
scripe deps backend -m Identity --tree            # Dependency tree
```

### Docker Management

```bash
scripe docker up                    # Start compose (detached)
scripe docker up redis rabbitmq     # Specific services
scripe docker down                  # Stop all
scripe docker down -v               # Stop + remove volumes
scripe docker build                 # Build all images
scripe docker build --no-cache      # Force rebuild
scripe docker logs [-f <service>]   # Container logs
scripe docker status                # Health table
```

### Environment & Secrets

```bash
scripe env init                     # .env.example → .env
scripe env validate                 # Check completeness
scripe secrets generate             # JWT + AES + Refresh
scripe secrets generate --apply     # Write to appsettings.json
scripe audit                        # Vulnerability scan
scripe audit frontend --fix         # Auto-fix frontend
```

### Diagnostics & Info

```bash
scripe info           # Platform dashboard
scripe doctor         # Prerequisite check
scripe doctor --full  # Include connectivity
scripe list modules   # Discover modules
scripe list features Identity
scripe list routes    # Next.js routes
scripe list permissions
scripe list endpoints
scripe list events
scripe list middleware
scripe list seeders
scripe list bg-jobs
scripe clean          # Remove bin/ obj/ .next/
scripe clean --deep   # Also node_modules
```

### Localization

```bash
scripe validate-locales --fix       # Add [MISSING] placeholders
scripe locale add fr                # Scaffold new language
scripe locale sync                  # Sync missing keys
scripe locale sync -m Identity
```

### Testing & E2E

```bash
scripe test                         # All tests
scripe test backend                 # .NET tests
scripe test frontend --coverage     # Frontend with coverage
scripe test frontend --watch        # Watch mode
scripe e2e                          # Playwright E2E
scripe e2e --headed                 # Visible browser
scripe e2e auth.spec.ts             # Specific suite
scripe storybook                    # Start Storybook
```

### Release & Rebranding

```bash
scripe release patch                # Bump + changelog
scripe release minor --tag          # Bump + git tag
scripe release major --dry-run      # Preview
scripe rebrand --name "ACME" --dry-run
scripe rebrand --name "ACME" --confirm
```

### API Sync & Background Jobs

```bash
scripe sync-api <swagger-url> -m <module>         # Swagger → TypeScript
scripe add-bg-service <Module>                    # Soft-delete cleanup job
scripe remove-bg-service <Module> --confirm
```

### Monitoring & Logs

```bash
scripe health                       # Liveness
scripe health --ready               # Readiness
scripe health --watch               # Live polling
scripe logs backend                 # Serilog tail
scripe logs backend --level Error   # Filter
scripe logs docker                  # Docker logs
scripe logs docker gateway --since 1h
```

