# 🛠️ SCRIPE Developer Tools

> **v6.0.0** — Unified Engineering CLI (176 Commands), Tactical DDD Code Generation Engine, and Visual Studio Dashboard for the SCRIPE Platform.

[![Dev Tools CI](https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/actions/workflows/dev-tools-ci.yml/badge.svg)](https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/actions/workflows/dev-tools-ci.yml)
[![PR Lint](https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/actions/workflows/pr-lint.yml/badge.svg)](https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/actions/workflows/pr-lint.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-blue.svg)](https://www.typescriptlang.org/)
[![pnpm](https://img.shields.io/badge/pnpm-9.15.4-orange.svg)](https://pnpm.io/)
[![License: Proprietary](https://img.shields.io/badge/License-Proprietary-red.svg)](./LICENSE)

---

## 📋 Table of Contents

- [Overview & Packages](#overview--packages)
- [How the Ecosystem Works Together](#how-the-ecosystem-works-together)
- [Quick Start](#quick-start)
- [Package 1: SCRIPE CLI (`scripe-cli`)](#package-1-scripe-cli-scripe-cli)
  - [Command Catalog by Domain (176 Commands)](#command-catalog-by-domain-176-commands)
  - [Command Safety Classification Tiers](#command-safety-classification-tiers)
  - [Property DSL Syntax Reference](#property-dsl-syntax-reference)
- [Package 2: Codegen Engine (`@scripe/codegen`)](#package-2-codegen-engine-scripecodegen)
- [Package 3: SCRIPE Studio (`scripe-studio`)](#package-3-scripe-studio-scripe-studio)
  - [Defense-in-Depth Security Model](#defense-in-depth-security-model)
  - [Visual Route Matrix (22 Routes)](#visual-route-matrix-22-routes)
- [Configuration Hierarchy](#configuration-hierarchy)
- [Testing & Quality Gates](#testing--quality-gates)
- [Governance & Community Health](#governance--community-health)

---

## Overview & Packages

This repository contains the developer toolchain powering the SCRIPE sports operations platform. It is structured into three packages:

| Package | Directory | Role & Capabilities | Documentation |
|---|---|---|---|
| **`scripe-cli`** | [`scripe-cli/`](./scripe-cli) | Enterprise CLI with **176 commands** across 15 domains. Provides scaffolding, multi-DB migrations (SQL Server, Oracle, PostgreSQL), Outbox supervisor, AES-256-GCM cryptography, AI skill discovery, and Clean Architecture verification gates. | [CLI Manual](./scripe-cli/README.md) |
| **`@scripe/codegen`** | [`scripe-codegen/`](./scripe-codegen) | Zero Node I/O, browser-safe tactical DDD code generation engine. Bundles **110+ templates** for AstraFlow CQRS, Ardalis specifications, FluentValidation rules, and `@core/ui/*` UI primitives with Zod schema validation. | [Codegen Guide](./scripe-codegen/README.md) |
| **`scripe-studio`** | [`scripe-studio/`](./scripe-studio) | Full-stack visual developer command center featuring an Express WebSocket engine (**port 4201**, token-authenticated, loopback-bound) and Next.js 16 App Router UI (**port 4200**, 22 interactive routes). | [Studio Manual](./scripe-studio/README.md) |

---

## How the Ecosystem Works Together

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Developer & AI Interaction                      │
│                                                                        │
│     Terminal (CLI)                       Browser (Studio UI)           │
│     $ scripe new-feature Venue Court     http://127.0.0.1:4200         │
│             │                                     │                    │
│             ▼                                     ▼                    │
│     SCRIPE CLI (Commander.js)             Next.js 16 App Router        │
│             │                                     │                    │
│             ├─────────────┐                       │ Bearer Token       │
│             ▼             ▼                       ▼                    │
│     @scripe/codegen  Filesystem           Studio Engine (port 4201)    │
│     (110+ Templates) Operations                   │                    │
│                           ▲                       ▼                    │
│                           └────────────── Socket.io Stream             │
│                                                                        │
│     Shared Config: scripe.config.json, appsettings.json, .env          │
└────────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### Prerequisites
- **Node.js:** `>= 20.0.0` (LTS recommended)
- **pnpm:** `>= 9.15.0`
- **.NET SDK:** `10.0+` (for backend compilation and migrations)

### 1. Build and Link the CLI
```bash
git clone https://github.com/SCRIPE-org/SCRIPE-Dev-Tools.git
cd SCRIPE-Dev-Tools

# 1. Build shared codegen engine
cd scripe-codegen
pnpm install
node scripts/bundle-templates.mjs
pnpm run build

# 2. Build and link CLI
cd ../scripe-cli
pnpm install
pnpm run build
pnpm link --global

# Verify installation
scripe --help
```

### 2. Launch SCRIPE Studio
```bash
cd ../scripe-studio
pnpm install
pnpm --filter @scripe/codegen build
pnpm run build
pnpm run dev
```
Open **[http://127.0.0.1:4200](http://127.0.0.1:4200)** in your browser. The backend engine automatically launches on `127.0.0.1:4201`.

---

## Package 1: SCRIPE CLI (`scripe-cli`)

The SCRIPE CLI is the primary automation harness for engineering teams and AI agents.

### Command Safety Classification Tiers

Every command adheres to strict safety boundaries:

1. **`Tier 1: READ_ONLY`** (`list`, `info`, `doctor`, `db status`, `arch-check`, `test`, `audit`): Safe to run unconditionally.
2. **`Tier 2: GENERATIVE_MUTATING`** (`new-module`, `new-feature`, `evolve-entity`, `new-event`): Creates new code assets tracked by the automatic Undo Journal (`.scripe/undo-journal.json`).
3. **`Tier 3: OPERATIONAL_MUTATING`** (`build`, `dev`, `db update`, `db seed`, `crypto rotate`): Modifies operational state.
4. **`Tier 4: DESTRUCTIVE`** (`db reset`, `remove-module`, `remove-feature`, `crypto revoke`, `db outbox purge`): **Requires explicit user authorization and `--confirm`.** Automated AI agents are strictly prohibited from bypassing prompts without explicit authorization in the prompt.

### Command Catalog by Domain (176 Commands)

#### 1. Architecture & Scaffolding (7 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe new-module <Name>` | GENERATIVE | Scaffold 3-project Clean Architecture backend + frontend sub-module with DI auto-wiring |
| `scripe new-feature <Mod> <Entity> -p "<props>"` | GENERATIVE | Generate end-to-end CRUD slice across backend and frontend |
| `scripe evolve-entity <Mod> <Entity> -p "<props>"` | GENERATIVE | Safely append properties to entity, updating EF configs, DTOs, and UI |
| `scripe remove-module <Mod>` | DESTRUCTIVE | Unwire and remove a module completely (`--confirm` required) |
| `scripe remove-feature <Mod> <Entity>` | DESTRUCTIVE | Remove entity and associated handlers/views (`--confirm` required) |
| `scripe rebrand <NewPlatformName>` | OPERATIONAL | Safely rebrand platform naming across monorepo |
| `scripe undo` | OPERATIONAL | Atomic rollback of generator operations tracked in Undo Journal |

#### 2. Tactical DDD Code Generation (26 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe new-cqrs <Mod> <Name> [--type cmd\|query]` | GENERATIVE | Generate AstraFlow CQRS command/query + handler returning `Result<T>` |
| `scripe new-event <Mod> <Event> -p "<props>"` | GENERATIVE | Domain event definition + AstraFlow notification handler |
| `scripe new-spec <Mod> <Entity> --filter "<fields>"` | GENERATIVE | Ardalis specification filter query |
| `scripe new-validator <Mod> <Cmd> -p "<rules>"` | GENERATIVE | FluentValidation rules class with safe naming |
| `scripe new-dto <Mod> <Name> -p "<props>"` | GENERATIVE | Application request/response DTOs |
| `scripe new-state-machine <Mod> <Entity>` | GENERATIVE | Stateless workflow engine for domain lifecycle stages |
| `scripe new-job <Mod> <Name> [--cron "<cron>"]` | GENERATIVE | `IAutoRegisteredJob` worker with DI auto-wiring |
| `scripe new-contract <Mod> <Interface>` | GENERATIVE | Synchronous cross-module contract interface |
| `scripe new-hook <Mod> <useName>` | GENERATIVE | TanStack Query hook with React 19 safety |
| `scripe new-component <Mod> <Name>` | GENERATIVE | UI component using mandatory `@core/ui/*` primitives |
| `scripe new-page <route> [--permission <perm>]` | GENERATIVE | Protected Next.js route with PBAC gate |

#### 3. Database Lifecycle & Multi-DB Management (21 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe db add-migration <Name> -m <Mod>` | GENERATIVE | Multi-DB EF Core migration (SQL Server, Oracle, PostgreSQL) |
| `scripe db update [-m <Mod> \| --all]` | OPERATIONAL | Apply pending EF migrations across module schemas |
| `scripe db status [--all \| -m <Mod>]` | READ_ONLY | Show applied vs pending migrations per schema |
| `scripe db seed [--dev -m <Mod> \| --reset]` | OPERATIONAL | Execute module seeders |
| `scripe db reset -m <Mod> --confirm` | DESTRUCTIVE | Revert, reapply, and reseed module schema (`--confirm` required) |
| `scripe db outbox status [-m <Mod>]` | READ_ONLY | Inspect pending, processed, and dead-letter outbox events |
| `scripe db outbox replay [-m <Mod>]` | OPERATIONAL | Replay failed or poisoned outbox messages |
| `scripe db outbox purge [-m <Mod>]` | DESTRUCTIVE | Purge processed outbox messages past retention threshold |

#### 4. Cryptographic Lifecycle & Security (6 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe crypto status` | READ_ONLY | Display current active key versions, algorithms, and validity |
| `scripe crypto rotate [--key-type <type>]` | OPERATIONAL | Generate next-generation encryption keys |
| `scripe crypto rewrap -m <Mod> <Entity>` | OPERATIONAL | Re-encrypt existing database records under new key |
| `scripe crypto verify` | READ_ONLY | Test encryption/decryption roundtrip and HMAC integrity |
| `scripe crypto revoke <KeyId> --confirm` | DESTRUCTIVE | Revoke compromised encryption key (`--confirm` required) |

#### 5. Build, Dev & Quality Verification (21 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe build <backend\|frontend\|docs\|all>` | OPERATIONAL | Compile projects with 0 errors |
| `scripe dev <backend\|frontend\|docs\|all>` | OPERATIONAL | Launch hot-reload dev servers |
| `scripe test [--all\|backend\|frontend]` | READ_ONLY | Run unit and integration test suites |
| `scripe check [--quick\|--fix]` | READ_ONLY | **Universal Gate:** Lint + format + build + test + locales |
| `scripe arch-check` | READ_ONLY | Validate Clean Architecture rules and module boundaries |
| `scripe lint [frontend\|backend]` | READ_ONLY | Run static analysis rules |

#### 6. Capability & Skill Discovery (2 commands)
| Command | Safety | Purpose |
|---|---|---|
| `scripe skill find "<query>"` | READ_ONLY | Instant deterministic search of skills, CLI commands, and rules |
| `scripe skill list` | READ_ONLY | Catalog of all 18 SCRIPE agent skills across 6 architectural domains |

---

## Property DSL Syntax Reference

Commands accepting the `-p` or `--properties` flag use SCRIPE's concise Domain Property DSL:

```
Syntax: <Name>:<Type>[:<modifier1>[:<modifier2>...]]
```

### Supported Types
- Primitive: `string`, `int`, `decimal`, `bool`, `datetime`, `guid`
- Enums: `enum(Val1,Val2,Val3)`
- Collections: `<Type>[]` (e.g. `string[]`)
- Nullable: `<Type>?` (e.g. `decimal?`, `datetime?`)

### Supported Modifiers
- `required` / `optional`
- `max(N)` / `min(N)` (e.g. `max(100)`)
- `email`, `phone`, `url`
- `default(V)` (e.g. `default(true)`, `default(0)`)
- `searchable` (generates Ardalis specification predicate)
- `index` / `unique` (generates EF database index constraint)

### Example
```bash
scripe new-feature Venue Court -p "Name:string:required:max(100):searchable SurfaceType:enum(Hard,Clay,Grass):required HourlyRate:decimal:required IsIndoor:bool:default(false) Capacity:int?"
```

---

## Package 2: Codegen Engine (`@scripe/codegen`)

`@scripe/codegen` is a zero-dependency, browser-safe TypeScript code generator. It powers template generation across both CLI and Studio with Zod schema validation:

```typescript
import { generateCodeFromBlueprint, validateBlueprint } from "@scripe/codegen";

const files = generateCodeFromBlueprint({
  version: "1.0",
  module: "Venue",
  entity: "Court",
  properties: [
    { name: "Name", type: "string", required: true, searchable: true }
  ]
});
```

See the [`scripe-codegen/README.md`](./scripe-codegen/README.md) for full API details.

---

## Package 3: SCRIPE Studio (`scripe-studio`)

### Defense-in-Depth Security Model
1. **IPv4 Loopback Binding:** The Express engine binds strictly to `127.0.0.1`.
2. **Cryptographic Session Token:** On launch, a random secure token is generated into `.studio/token`.
3. **Bearer Authentication:** All engine endpoints and WebSocket handshakes require the Bearer token.
4. **CORS Restrictions:** Only requests from `http://127.0.0.1:4200` are permitted.

### Visual Route Matrix (22 Routes)

| Category | Routes |
|---|---|
| **Overview** | `/` (System Overview), `/dashboard` (Executive KPI Dashboard) |
| **Architecture** | `/modules` (Module Topology), `/features` (Feature Explorer), `/contracts` (Contracts & Integrations) |
| **Database** | `/database/migrations` (Multi-DB Migrations), `/database/outbox` (Outbox/Inbox Event Bus), `/database/tenants` (PBAC Tenants) |
| **Generation** | `/generators/feature` (Full-Stack Feature Wizard), `/generators/cqrs` (CQRS Generator), `/generators/blueprint` (Visual Blueprint Editor) |
| **Security** | `/security/crypto` (Key Lifecycle & Rewrap), `/security/audit` (Audit Logs & PBAC Gates) |
| **Quality** | `/quality/arch-check` (Clean Architecture Gate), `/quality/tests` (Test Runner & Scorecards) |
| **Operations** | `/operations/build` (Compile & Dev Servers), `/operations/logs` (Unified Telemetry Stream) |

---

## Configuration Hierarchy

The CLI and Studio resolve runtime settings through an automatic cascading priority chain:

```
CLI Arguments (--env, --connection-string)
  └── Environment Variables (process.env)
        └── .env / .env.{environment}
              └── Host/API/appsettings.{environment}.json
                    └── Host/API/appsettings.json
                          └── scripe.config.json (Root Defaults)
```

Sensitive credentials (passwords, JWT secrets, connection strings) are automatically redacted in console outputs.

---

## Testing & Quality Gates

The repository includes a comprehensive automated test suite (43 suites, 444 tests) covering command parsing, generator outputs, database lifecycle, and safety boundaries:

```bash
# Run CLI test suite
pnpm --filter scripe-cli test

# Run Codegen tests
pnpm --filter @scripe/codegen test

# Build all packages
pnpm --filter @scripe/codegen build
pnpm --filter scripe-cli build
pnpm --filter scripe-studio build
```

---

## Governance & Community Health

- **[LICENSE](./LICENSE):** SCRIPE Proprietary Software License Agreement.
- **[SECURITY.md](./SECURITY.md):** Security policies, safety tiers, and private vulnerability disclosure.
- **[CONTRIBUTING.md](./CONTRIBUTING.md):** Contributor and AI agent engineering standards.
- **[CHANGELOG.md](./CHANGELOG.md):** Full version history from v1.0 through v6.0.
- **[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md):** Contributor Covenant v2.1.
- **[.github/](./.github):** CI workflows, Dependabot configuration, and issue/PR templates.
