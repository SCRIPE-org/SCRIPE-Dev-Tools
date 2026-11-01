# 🎨 SCRIPE Studio

> **v6.0.0** — Enterprise Visual Developer Dashboard for the SCRIPE Platform

The command center for your entire SCRIPE ecosystem. Manage modules, execute 176 CLI commands, monitor builds, inspect 22 visual routes, monitor builds, control dev/production servers, manage databases, and enforce security — all from a real-time, premium UI.

---

## Table of Contents

- [Architecture](#architecture)
- [Quick Start](#quick-start)
- [CLI Commands](#cli-commands)
- [Pages & Features](#pages--features)
- [Command Palette](#command-palette)
- [Engine API Reference](#engine-api-reference)
- [Engine Internals](#engine-internals)
- [WebSocket Protocol](#websocket-protocol)
- [Database Schema](#database-schema)
- [Security Model](#security-model)
- [UI Component Library](#ui-component-library)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Environment Variables](#environment-variables)
- [Technology Stack](#technology-stack)
- [Development Guide](#development-guide)
- [Troubleshooting](#troubleshooting)

---

## Architecture

```
scripe-studio/
├── engine/                    ← Express + Socket.io + SQLite (port 4201)
│   ├── src/
│   │   ├── routes/index.ts    # 122 secured API endpoints
│   │   ├── services/
│   │   │   ├── cli-executor.ts     # Process spawner with output streaming
│   │   │   ├── database.ts         # SQLite queries (history, activity, health)
│   │   │   ├── solution-scanner.ts # .sln/.csproj/.ts filesystem analyzer
│   │   │   └── config-scanner.ts   # appsettings.json + .env parser
│   │   ├── middleware/
│   │   │   ├── auth.ts             # Session token validation
│   │   │   └── rate-limit.ts       # 200 req/min sliding window
│   │   ├── utils/
│   │   │   ├── sanitize.ts         # 7 sanitization functions
│   │   │   └── port-checker.ts     # Port availability detection
│   │   └── types/index.ts          # Shared TypeScript interfaces
│   └── .studio/               # Runtime data (token, DB, logs)
│       ├── token              # Per-session auth token (auto-generated)
│       └── studio.db          # SQLite database (command history, prefs)
└── ui/                        ← Next.js 15 App Router (port 4200)
    ├── src/
    │   ├── app/               # 19 route pages
    │   │   ├── page.tsx              # Dashboard
    │   │   ├── modules/page.tsx      # Module management
    │   │   ├── generators/page.tsx   # Code generators
    │   │   ├── devserver/page.tsx    # Dev & prod servers
    │   │   ├── database/page.tsx     # Migration & data ops
    │   │   ├── docker/page.tsx       # Container management
    │   │   ├── environment/page.tsx  # Config & env vars
    │   │   ├── packages/page.tsx     # Package management
    │   │   ├── quality/page.tsx      # Lint, format, build
    │   │   ├── testing/page.tsx      # Test runner
    │   │   ├── localization/page.tsx # i18n management
    │   │   ├── monitoring/page.tsx   # Health & logs
    │   │   ├── security/page.tsx     # Security tools
    │   │   ├── explorer/page.tsx     # Code browser
    │   │   ├── terminal/page.tsx     # Embedded terminal
    │   │   ├── settings/page.tsx     # Diagnostics & prefs
    │   │   ├── architecture/page.tsx # Intelligence tools (v3.5)
    │   │   ├── enterprise/page.tsx   # Enterprise ops (v3.5)
    │   │   └── api/token/route.ts   # Token relay for client auth
    │   ├── components/
    │   │   ├── command-palette.tsx    # Ctrl+K palette (75 entries)
    │   │   ├── confirmation-dialog.tsx # 3-tier confirmation system
    │   │   ├── sidebar.tsx           # Main navigation
    │   │   ├── terminal-output.tsx   # ANSI color terminal renderer
    │   │   ├── health-chart.tsx      # Recharts health history
    │   │   ├── module-card.tsx       # Module info card
    │   │   └── ... (30+ components)
    │   └── lib/
    │       ├── engine-client.ts      # Typed API client (120+ methods)
    │       ├── socket.ts             # WebSocket connection manager
    │       └── utils.ts              # cn(), formatters, helpers
    └── public/                # Static assets
```

### Engine (Backend)

| Component | Technology | Purpose |
|---|---|---|
| HTTP API | Express 4 | 122 RESTful endpoints for all CLI operations |
| WebSocket | Socket.io | Real-time command output streaming |
| Database | better-sqlite3 | Command history, activity feed, health scores, preferences |
| Authentication | Session token | Per-startup token stored in `.studio/token` |
| Process Management | child_process | CLI command spawning with output capture |
| File Scanning | Node.js fs | .sln, .csproj, .ts, .json filesystem analysis |

### UI (Frontend)

| Component | Technology | Purpose |
|---|---|---|
| Framework | Next.js 15 | App Router with server/client components |
| Styling | Tailwind CSS 4 | Utility-first responsive design |
| State | React hooks + Context | Real-time WebSocket state management |
| Icons | Lucide React | 100+ SVG icons |
| Charts | Recharts | Health score history, metrics visualization |
| Animations | Framer Motion | Smooth transitions and micro-animations |
| Notifications | Sonner | Toast notifications for action feedback |
| Dialogs | Custom | 3-tier confirmation system (Info/Warning/Critical) |

---

## Quick Start

```bash
# From the SCRIPE root directory:

# Development mode (hot-reload for both engine + UI)
scripe studio --dev

# Production mode (pre-built, faster startup)
scripe studio

# Build only (without starting)
scripe studio build

# Custom ports
scripe studio --port 4300 --engine-port 4301

# No auto-open browser
scripe studio --no-browser
```

### First Launch Checklist

1. Run `scripe studio --dev` from the project root
2. Wait for both engine (`:4201`) and UI (`:4200`) to start
3. Browser opens automatically to `http://localhost:4200`
4. Dashboard loads with live health score and activity feed
5. Use `Ctrl+K` to open Command Palette for quick actions

---

## CLI Commands

| Command | Description |
|---|---|
| `scripe studio` | Start in production mode + auto-open browser |
| `scripe studio --dev` | Start in dev mode with hot-reload |
| `scripe studio build` | Build engine (tsc) + UI (next build) without starting |
| `scripe studio --no-browser` | Start without opening browser |
| `scripe studio --port 4300` | Custom UI port (default: 4200) |
| `scripe studio --engine-port 4301` | Custom engine port (default: 4201) |

---

## Pages & Features

### 📊 Dashboard (`/`)

The main landing page providing a comprehensive overview of the platform health.

**Components:**

| Component | Description |
|---|---|
| **Health Score Card** | Real-time 0–100 score with sparkline history chart (last 50 snapshots) |
| **Activity Feed** | Live-updating stream of all CLI actions with relative timestamps |
| **Module Overview** | Cards showing module count, entity count, migration state |
| **Quick Actions Grid** | 8 one-click buttons: Build All, Dev All, Lint, Format, Doctor, Test, Clean, Check |
| **Health Score Details** | Breakdown by category: build status, test coverage, lint score, migration health |

**Health Score Calculation:**

| Factor | Weight | Score |
|---|---|---|
| Backend builds | 25% | 0 (failing) or 25 (passing) |
| Frontend builds | 25% | 0 (failing) or 25 (passing) |
| Pending migrations | 15% | 0 (many pending) to 15 (all applied) |
| Lint warnings | 15% | 0 (many warnings) to 15 (clean) |
| Test coverage | 10% | 0 (no tests) to 10 (>80% coverage) |
| Docker health | 10% | 0 (all down) to 10 (all healthy) |

**Data refresh:** Every 30 seconds via WebSocket push + manual refresh button.

---

### 🧩 Modules (`/modules`)

Full lifecycle management for backend and frontend modules.

**Create Module Form:**
- Module name input with PascalCase validation
- Toggle: Full-stack / Backend-only / Frontend-only / Bare skeleton
- Preview of files to be generated
- Real-time output streaming during creation

**Module Cards:**
- Each module displays: name, entity count, migration count, pending migrations
- Backend presence indicator (green dot)
- Frontend presence indicator (blue dot)
- Frontend module mapping (which frontend modules are linked)

**Module Actions:**
- Delete module — uses **Critical** ConfirmationDialog (type module name to confirm)
- Add feature — opens form with property DSL editor
- Remove feature — uses **Warning** ConfirmationDialog
- Add/Remove background service
- View frontend mapping

**ConfirmationDialog Tiers:**

| Tier | Visual | Trigger |
|---|---|---|
| **Info** | Blue header, single "OK" button | Non-destructive actions |
| **Warning** | Amber header, "Cancel" + "Confirm" | Reversible destructive actions |
| **Critical** | Red header, type-to-confirm input, "Cancel" + "Delete" | Irreversible destructive actions |

---

### ⚡ Code Generators (`/generators`)

Visual interface for all 18 code generators.

**Original 8 Generators:**

| Generator | Inputs | Output |
|---|---|---|
| Event | Module, Event name, Properties | Domain event + notification handler |
| Specification | Module, Entity, Filters | Ardalis Specification class |
| Validator | Module, Command, Properties | FluentValidation validator |
| Enum | Module, Name, Values (pipe-separated) | C# enum file |
| Middleware | Name, Wire toggle | ASP.NET middleware + optional wiring |
| Hook | Module, Hook name | React custom hook (TanStack Query) |
| Component | Module, Name, Type (view/component) | React component file |
| Page | Route path, Permission | Next.js route page |

**v3.5 Extended Generators:**

| Generator | Inputs | Output |
|---|---|---|
| DTO | Module, Entity, Properties | 4 DTO files (Response, ListResponse, CreateRequest, UpdateRequest) |
| Mapper | Module, Entity | AstraFlow Mapper Convention Profile |
| Repository | Module, Entity | Interface + Implementation |
| Service | Module, Name | Application service class |
| Seeder | Module, Name | Database seeder + autowiring |
| Test | Module, Entity, Type (unit/integration) | xUnit test class |
| Controller | Module, Entity | REST API controller with all decorators |
| Job | Module, Name, Schedule (cron) | Background job + registration |
| Integration Test | Module | Complete integration test project |
| **Full Scaffold** | Module, Entity, Properties | **ALL of the above in one shot** |

**All generators support `--dry-run` preview mode.**

---

### 🖥️ Servers (`/servers`)

**Dev Mode Section:**

| Control | Action |
|---|---|
| Start Frontend | Launches Next.js dev server (`next dev`) |
| Start Backend | Launches .NET dev server (`dotnet watch run`) |
| Start Both | Launches both concurrently with labeled output |
| Stop | Kill individual or all dev processes |

**Production Mode Section (v3.5):**

| Control | Action |
|---|---|
| Start Frontend | `next start` on configured port |
| Start Backend | `dotnet run --configuration Release` |
| Start Backend (Published) | Run from pre-built DLL (`dotnet Scripe.Host.dll`) |
| Start All | Both servers + auto-open browser |
| Custom Port | Input field for frontend port override |

**Status Indicators:**
- 🟢 Running (with PID and uptime)
- 🔴 Stopped
- 🟡 Starting/Restarting
- Port availability check before starting

---

### 🗄️ Database (`/database`)

**Core Operations:**

| Action | UI Control | Confirmation |
|---|---|---|
| Add Migration | Module select + name input | None |
| Update Database | Module select (or "All") | Info dialog |
| Remove Migration | Module select + provider select | Warning dialog |
| Seed | Toggle: production/dev/reset | Warning for reset |
| Reset | Module select | **Critical** (type module name) |
| Backup | Module select + output path | None |

**v3.5 Extended Operations:**

| Action | UI Control | Description |
|---|---|---|
| Schema Compare | Source + Target connection inputs | Side-by-side diff of database schemas |
| Snapshot | Module select | Point-in-time backup before destructive ops |
| Migration History | Module select | Timeline view of all applied migrations |
| Generate Seed | Module + Entity select | Auto-generate seeder from current DB data |
| Anonymize PII | Module select + dry-run toggle | Scramble personal data for dev environments |
| Export | Format (SQL/JSON) + module select | Export data dump |
| Import | File path input + module select | Import data from SQL/JSON file |

---

### 🐳 Docker (`/docker`)

| Action | Confirmation | Description |
|---|---|---|
| Up | None | Start all or selected compose services |
| Down | Warning | Stop all containers |
| Down + Volumes | **Critical** | Stop + delete volumes (data loss) |
| Build | None | Build all images |
| Build (no-cache) | Info | Force rebuild without cache |
| Logs | None | Tail container logs (filterable by service) |
| Status | None | Health table showing all containers |

**Service Selection:** Multi-select checkboxes for individual services (redis, rabbitmq, etc.).

---

### ⚙️ Environment & Config (`/environment`)

**Environment File Viewer:**
- Tabbed interface: `.env`, `.env.local`, `.env.development`, `appsettings.json`, `appsettings.Development.json`
- Key-value table with inline editing
- Masked values for secrets (click to reveal)
- Add/Delete key actions

**Actions:**

| Action | Description |
|---|---|
| Init Env | Copy `.env.example` → `.env` (with force option) |
| Validate | Check completeness of all env files |
| Generate Secrets | Create JWT, AES, and Refresh token secrets |
| Generate .env from appsettings | Auto-generate frontend .env from backend config |

---

### 📦 Packages (`/packages`)

**Frontend (pnpm):**
- Add packages (with `--dev` toggle)
- Remove packages
- Check outdated
- View dependency list

**Backend (dotnet):**
- Add NuGet packages (with module + layer targeting)
- Remove packages
- Check outdated

**Outdated Dashboard:** Table showing current vs latest version with upgrade buttons.

---

### 🏗️ Build & Quality (`/quality`)

| Action | Description | Output |
|---|---|---|
| Build Backend | `dotnet build` | ✅/❌ with error count |
| Build Frontend | `pnpm run build` | ✅/❌ with warnings |
| Build CLI | `npm run build` in CLI dir | ✅/❌ |
| Build All | All three sequentially | Combined result |
| Lint | ESLint + dotnet format | Warning/error list |
| Lint + Fix | Auto-fix mode | Fixed count |
| Format | Prettier + dotnet format | Files changed |
| Format Check | Verify-only (CI mode) | Pass/fail |
| Full Check | `scripe check` | lint + format + build + test |

**v3.5 Extensions:**

| Action | Description |
|---|---|
| Complexity Report | Cyclomatic complexity analysis by file |
| Dead Code Scan | Unused permissions, endpoints, imports, CSS |
| Coverage Merge | Combine .NET + Jest coverage into unified report |
| Benchmark | HTTP load testing with P50/P95/P99 latency stats |

**Architecture Compliance Auditor (v3.5):**

| Feature | Description |
|---|---|
| Run Audit | Scan frontend/backend/all for architecture violations (30 rules) |
| Target Selector | Choose `all`, `frontend`, or `backend` scope |
| Depth Selector | `quick` (structure), `standard` (imports), `deep` (full validation) |
| Score Cards | Overall, Frontend, Backend health scores (0-100) |
| Module Scorecard | Expandable table with per-module and per-feature scores |
| Severity Filter | Filter violations by Critical / Warning / Info |
| Export DOCX | Download branded Word document report |
| Export HTML | Download styled HTML report |

---

### 🔒 Security (`/security`)

| Tool | Description |
|---|---|
| Secret Generation | Generate JWT secret, AES key, Refresh token secret |
| Vulnerability Audit | `pnpm audit` + `dotnet list --vulnerable` |
| License Check (v3.5) | Scan all deps for license compliance |
| Secret Scan (v3.5) | Find leaked credentials in source code |
| CORS Check (v3.5) | Validate CORS against running backend |
| Permissions Audit (v3.5) | Cross-reference seeded vs used permissions |

---

### 📐 Architecture Intelligence (`/architecture`) — v3.5

| Tool | Description |
|---|---|
| Dependency Graph | Mermaid visualization of module dependencies |
| Codebase Stats | LOC, file count, entity count, endpoint count |
| Module Inspector | Deep analysis of a single module's internals |
| Complexity Report | Cyclomatic complexity for handlers and components |
| Dead Code Scanner | Orphaned permissions, unused endpoints |
| Coverage Merge | Unified .NET + Jest coverage report |
| Config Viewer | Resolved CLI config with all defaults |
| Codebase Search | Full-text search across all source files |

---

### 🏢 Enterprise (`/enterprise`) — v3.5

**Tenant Management:**

| Action | Description |
|---|---|
| List Tenants | Table of all tenants with status |
| Clone Tenant | Deep copy for local debugging |
| Export Tenant | GDPR data export for a tenant |

**Cache Management:**

| Action | Description |
|---|---|
| Flush Cache | Clear Redis (all, by tenant, by prefix) |
| Cache Stats | Memory usage, key count, hit rate |

**Feature Flags:**

| Action | Description |
|---|---|
| List Features | All flags with resolution chain |
| Toggle Feature | Enable/disable with optional tenant scope |

**DevOps:**

| Action | Description |
|---|---|
| Webhook Test | Send test payload to webhook URLs |
| Changelog | Auto-generate from git history |
| CI Pipeline | Scaffold GitHub/GitLab/Azure CI config |
| Project Report | Full platform health report |
| Init Contributor | One-command setup for new developers |
| Upgrade CLI | Self-update from source |

---

### 📝 Terminal (`/terminal`)

The embedded terminal receives real-time output from all commands executed through the Studio.

**Features:**
- ANSI color rendering for colored CLI output
- Auto-scroll with manual scroll lock
- Command history searchable by keyword
- Multiple concurrent command output (tabbed)
- One-click kill for running processes
- Copy output to clipboard

---

### 🧪 Testing (`/testing`)

| Action | Options | Description |
|---|---|---|
| Run All Tests | — | All backend + frontend tests |
| Run Backend | Coverage toggle | .NET tests via `dotnet test` |
| Run Frontend | Coverage, Watch | Jest/Vitest via `pnpm test` |
| Run E2E | Headed, UI mode, File | Playwright E2E tests |
| Storybook | Build mode toggle | Component explorer |

---

### 🌐 Localization (`/localization`)

| Action | Description |
|---|---|
| Validate | Check EN↔AR key parity |
| Validate + Fix | Add `[MISSING]` placeholders for missing keys |
| Add Language | Scaffold new language files |
| Sync | Sync missing keys across languages or modules |

---

### 🔍 Explorer (`/explorer`)

Browse the codebase structure through the Studio:

| View | Content |
|---|---|
| Modules | Hierarchical module tree |
| Permissions | All seeded permissions with groups |
| Endpoints | API endpoint table (method, path, auth, rate limit) |
| Routes | Next.js route listing |
| Events | Domain event catalog |
| Middleware | ASP.NET middleware chain |
| Seeders | Database seeder inventory |
| Background Jobs | Scheduled job listing |

---

### ℹ️ Settings (`/settings`)

| Section | Content |
|---|---|
| Platform Info | `scripe info` dashboard (versions, paths, config) |
| Doctor | Prerequisite check (node, dotnet, pnpm, docker, redis) |
| Diagnostics Lists | Routes, permissions, endpoints, events, middleware, seeders, bg-jobs |
| Clean Project | Remove bin, obj, .next (with deep mode for node_modules) |
| Preferences | Theme, default terminal behavior, auto-refresh toggles |
| Config Viewer (v3.5) | Resolved CLI configuration display |

---

## Command Palette

Press **`Ctrl+K`** (or **`⌘+K`** on macOS) to open the Command Palette — instant access to **75 commands**.

### How It Works

1. Press `Ctrl+K` — palette opens with focus on search input
2. Type to filter — fuzzy matching on label, description, and keywords
3. Arrow keys (`↑`/`↓`) to navigate results
4. `Enter` to execute the selected command
5. `Escape` to close

### Category Breakdown

| Category | Count | Examples |
|---|---|---|
| **Navigation** | 15 | Dashboard, Modules, Generators, Servers, Database, Docker, Testing, Localization, Monitoring, etc. |
| **Build** | 4 | Build All, Build Backend, Build Frontend, Build CLI |
| **Dev/Prod Servers** | 7 | Dev All, Dev Frontend, Dev Backend, Start All (Prod), Start Frontend (Prod), Start Backend, Start Backend (Published) |
| **Quality & Lint** | 15 | Lint, Lint+Fix, Format, Full Check, Doctor, Complexity, Dead Code, License Check, Secret Scan, CORS Check, Perms Audit, Bundle Analyze, Coverage Merge, Report |
| **Database** | 6 | Seed Database, Update Database, DB Snapshot, Migration History, DB Export, Anonymize PII |
| **Enterprise** | 3 | Flush Cache, Cache Statistics, List Features |
| **DevOps** | 5 | Generate Changelog, Generate CI Pipeline, Project Report, Upgrade CLI, Init Contributor |
| **Docker/Infra** | 4 | Docker Up, Docker Down, Docker Status, Generate Secrets |
| **General Actions** | 16 | Install, Restore, Clean, Deep Clean, Test, Validate Locales, Security Audit, Storybook, Health Check, View Logs, Outdated Packages, Platform Info, Release, Rebrand, Show Config, Search |

All palette commands execute immediately, show a toast notification, and navigate to the Terminal page for real-time output.

---

## Engine API Reference

The Studio Engine exposes **122 RESTful API endpoints** across 14 categories. All endpoints (except `/api/health`) require a valid session token in the `Authorization: Bearer <token>` header.

### Health & Config

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Engine liveness (public, no auth) |
| `GET` | `/api/config` | Resolved SCRIPE configuration |
| `GET` | `/api/config/env` | All environment files parsed |
| `GET` | `/api/config/show` | Full CLI config (v3.5) |

### Commands

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/commands/execute` | Execute any CLI command |
| `POST` | `/api/commands/:id/kill` | Kill a running command |
| `GET` | `/api/commands/running` | List running commands |
| `GET` | `/api/commands/history` | Command execution history |
| `GET` | `/api/commands/:id/output` | Get command output |

### Activity & Preferences

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/activity` | Recent activity feed |
| `GET` | `/api/preferences/:key` | Get a preference value |
| `PUT` | `/api/preferences/:key` | Set a preference value |

### Health Score

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health-score/current` | Current health score + breakdown |
| `GET` | `/api/health-score/history` | Historical health scores |

### Module Management

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/modules` | List all discovered modules |
| `POST` | `/api/modules/create` | Create a new module |
| `DELETE` | `/api/modules/:name` | Delete a module |
| `POST` | `/api/modules/:name/add-feature` | Add a CRUD feature |
| `DELETE` | `/api/modules/:name/features/:entity` | Remove a feature |
| `POST` | `/api/modules/:name/add-bg-service` | Add background service |
| `DELETE` | `/api/modules/:name/bg-service` | Remove background service |
| `GET` | `/api/modules/:name/frontend-mapping` | Get frontend module mapping |
| `PUT` | `/api/modules/:name/frontend-mapping` | Add/remove/clear frontend mapping |

### Frontend Modules

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/frontend-modules` | List all frontend modules |

### Solution Analysis

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/permissions` | All seeded permissions |
| `GET` | `/api/endpoints` | All API endpoints |

### Build & Dev Actions

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/actions/build-backend` | Build .NET solution |
| `POST` | `/api/actions/build-frontend` | Build Next.js app |
| `POST` | `/api/actions/build-all` | Build everything |
| `POST` | `/api/actions/build-cli` | Rebuild CLI |
| `POST` | `/api/actions/dev-frontend` | Start Next.js dev |
| `POST` | `/api/actions/dev-backend` | Start .NET dev |
| `POST` | `/api/actions/dev-all` | Start both dev servers |
| `POST` | `/api/actions/start-frontend` | Start production frontend |
| `POST` | `/api/actions/start-backend` | Start production backend |
| `POST` | `/api/actions/start-all` | Start all production servers |

### Quality & Code Actions

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/actions/lint` | Lint with optional auto-fix |
| `POST` | `/api/actions/format` | Format code |
| `POST` | `/api/actions/format-check` | Format verification (CI mode) |
| `POST` | `/api/actions/check` | Full quality gate |
| `POST` | `/api/actions/doctor` | Prerequisite check |
| `POST` | `/api/actions/install` | Install all dependencies |
| `POST` | `/api/actions/restore` | Restore dependencies |
| `POST` | `/api/actions/clean` | Clean build artifacts |
| `POST` | `/api/actions/audit` | Security audit |
| `POST` | `/api/actions/analyze` | Bundle size analysis |
| `POST` | `/api/actions/test` | Run tests |
| `POST` | `/api/actions/e2e` | Run E2E tests |
| `POST` | `/api/actions/storybook` | Start Storybook |
| `POST` | `/api/actions/health-check` | Check API health endpoint |
| `POST` | `/api/actions/validate-locales` | Validate locale key parity |
| `POST` | `/api/actions/release` | Version bump + changelog |
| `POST` | `/api/actions/rebrand` | Platform rebranding |
| `POST` | `/api/actions/sync-api` | Swagger → TypeScript sync |
| `POST` | `/api/actions/logs` | View backend/docker logs |

### Docker

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/actions/docker/:action` | Docker compose action (up/down/build/status/logs) |

### Database

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/database/add-migration` | Add EF Core migration |
| `POST` | `/api/database/update` | Apply migrations |
| `POST` | `/api/database/remove-migration` | Remove last migration |
| `GET` | `/api/database/status` | Migration status |
| `POST` | `/api/database/backup` | Create backup |
| `POST` | `/api/database/reset` | Reset database (destructive) |
| `POST` | `/api/actions/seed` | Seed data |
| `POST` | `/api/database/compare` | Schema comparison (v3.5) |
| `POST` | `/api/database/snapshot` | Create snapshot (v3.5) |
| `GET` | `/api/database/history` | Migration history (v3.5) |
| `POST` | `/api/database/generate-seed` | Generate seeder from data (v3.5) |
| `POST` | `/api/database/anonymize` | PII anonymization (v3.5) |
| `POST` | `/api/database/export` | Export data (v3.5) |
| `POST` | `/api/database/import` | Import data (v3.5) |

### Generators

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/generators/event` | Generate domain event |
| `POST` | `/api/generators/spec` | Generate specification |
| `POST` | `/api/generators/validator` | Generate validator |
| `POST` | `/api/generators/enum` | Generate enum |
| `POST` | `/api/generators/middleware` | Generate middleware |
| `POST` | `/api/generators/hook` | Generate React hook |
| `POST` | `/api/generators/component` | Generate React component |
| `POST` | `/api/generators/page` | Generate Next.js page |
| `POST` | `/api/generators/dto` | Generate DTOs (v3.5) |
| `POST` | `/api/generators/mapper` | Generate mapper (v3.5) |
| `POST` | `/api/generators/repository` | Generate repository (v3.5) |
| `POST` | `/api/generators/service` | Generate service (v3.5) |
| `POST` | `/api/generators/seeder` | Generate seeder (v3.5) |
| `POST` | `/api/generators/test` | Generate test (v3.5) |
| `POST` | `/api/generators/controller` | Generate controller (v3.5) |
| `POST` | `/api/generators/job` | Generate background job (v3.5) |
| `POST` | `/api/generators/integration-test` | Generate integration test project (v3.5) |
| `POST` | `/api/generators/full-scaffold` | Full entity scaffold (v3.5) |

### Package Management

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/packages/add` | Add packages |
| `POST` | `/api/packages/remove` | Remove packages |
| `GET` | `/api/packages/outdated` | Check outdated |
| `GET` | `/api/packages/deps` | Dependency tree |

### Localization

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/locale/add` | Add new language |
| `POST` | `/api/locale/sync` | Sync locale keys |

### Environment

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/config/env/write` | Write env key |
| `POST` | `/api/config/env/delete` | Delete env key |
| `POST` | `/api/config/env/generate` | Generate .env from appsettings |
| `POST` | `/api/config/env/validate` | Validate env completeness |
| `POST` | `/api/config/env/init` | Init .env from .env.example |
| `POST` | `/api/config/secrets/generate` | Generate JWT/AES secrets |

### Diagnostics

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/diagnostics/info` | Platform info dashboard |
| `GET` | `/api/diagnostics/list/:type` | List resources by type |
| `GET` | `/api/diagnostics/graph` | Module dependency graph (v3.5) |
| `GET` | `/api/diagnostics/stats` | Codebase statistics (v3.5) |
| `POST` | `/api/diagnostics/diff` | Module diff (v3.5) |
| `GET` | `/api/diagnostics/inspect/:module` | Module deep analysis (v3.5) |
| `POST` | `/api/diagnostics/unused` | Dead code detection (v3.5) |
| `POST` | `/api/diagnostics/complexity` | Complexity report (v3.5) |
| `POST` | `/api/diagnostics/coverage-merge` | Merge coverage (v3.5) |
| `POST` | `/api/diagnostics/arch-check` | Architecture compliance audit — returns structured JSON report with scores and violations (v3.5) |
| `POST` | `/api/diagnostics/arch-check/export` | Architecture compliance audit — returns DOCX or HTML file blob (v3.5) |

### Enterprise (v3.5)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/tenants` | List tenants |
| `POST` | `/api/tenants/:id/clone` | Clone tenant |
| `POST` | `/api/tenants/:id/export` | Export tenant data |
| `POST` | `/api/cache/flush` | Flush Redis cache |
| `GET` | `/api/cache/stats` | Cache statistics |
| `POST` | `/api/webhooks/test` | Test webhook |
| `POST` | `/api/features/toggle` | Toggle feature flag |
| `GET` | `/api/features` | List feature flags |

### Security (v3.5)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/security/license-check` | License compliance scan |
| `POST` | `/api/security/secret-scan` | Credential leak detection |
| `POST` | `/api/security/cors-check` | CORS validation |
| `POST` | `/api/security/permissions-audit` | Permissions audit |

### DevOps (v3.5)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/actions/benchmark` | HTTP load testing |
| `POST` | `/api/actions/changelog` | Generate changelog |
| `POST` | `/api/actions/publish` | Build & package |
| `POST` | `/api/actions/init-contributor` | Setup contributor env |
| `POST` | `/api/actions/report` | Platform health report |
| `POST` | `/api/actions/ci-pipeline` | Scaffold CI config |
| `POST` | `/api/actions/upgrade` | Self-upgrade CLI |
| `POST` | `/api/actions/search` | Full-text codebase search |
| `POST` | `/api/actions/trace` | OpenTelemetry trace viewer |

---

## Engine Internals

### CLI Executor (`services/cli-executor.ts`)

The process manager responsible for running CLI commands:

```
UI Button Click → engineApi.method() → POST /api/route → executeCommand()
      ↓                                                        ↓
  Terminal Page  ←───────── Socket.io ←───── child_process.spawn()
```

**Features:**
- Commands run as child processes with `stdout` + `stderr` capture
- Output streamed line-by-line via WebSocket
- Process tracking with kill capability
- Execution recorded in SQLite for history

### Solution Scanner (`services/solution-scanner.ts`)

Filesystem analyzer that discovers the project structure:

| Scan | Source | Discovers |
|---|---|---|
| Backend modules | `.sln` + `.csproj` files | Module names, entity count, migration count |
| Frontend modules | `src/modules/*/` directories | Pages, hooks, views, services, components |
| Permissions | C# `PermissionSeeder.cs` | All seeded permission constants |
| Endpoints | C# controller files | HTTP method, route, auth attributes |

### Config Scanner (`services/config-scanner.ts`)

Parses `appsettings.json` and `.env` files:

| File | Extracted Data |
|---|---|
| `appsettings.json` | Database provider, mode, JWT config, Redis, background jobs, blob storage |
| `.env` | API URLs per module |
| `.env.local` | Developer overrides |
| `scripe.config.json` | CLI root directory, module paths |

### Input Sanitization (`utils/sanitize.ts`)

Seven validation/sanitization functions protect against injection:

| Function | Purpose |
|---|---|
| `sanitizeArg(val)` | Strip shell metacharacters (``; & | ` $ >``) |
| `sanitizeArgs(arr)` | Sanitize an array of arguments |
| `sanitizeOptional(val)` | Sanitize nullable values |
| `validateIdentifier(val)` | Verify PascalCase/camelCase identifiers |
| `validateEnvKey(val)` | Verify `KEY_NAME` format |
| `validateDockerAction(val)` | Whitelist docker actions |
| `validateUrl(val)` | Validate URL protocol and format |
| `validateTarget(val)` | Whitelist target values (frontend/backend/all) |

---

## WebSocket Protocol

The engine uses Socket.io for real-time communication:

### Connection

```typescript
// Client connects to engine WebSocket
const socket = io("http://127.0.0.1:4201", {
  auth: { token: "<session-token>" }
});
```

### Server → Client Events

| Event | Payload | Description |
|---|---|---|
| `command:output` | `{ id: string, line: string }` | New output line from a running command |
| `command:complete` | `{ id: string, exitCode: number }` | Command finished execution |
| `command:error` | `{ id: string, error: string }` | Command error/failure |
| `health:update` | `{ score: number, details: {...} }` | Health score changed |

### Client → Server Events

| Event | Payload | Description |
|---|---|---|
| `subscribe` | `{ commandId: string }` | Subscribe to command output |
| `unsubscribe` | `{ commandId: string }` | Stop receiving output |

---

## Database Schema

The Studio engine uses SQLite (`better-sqlite3`) for persistent state:

### Tables

**`commands`** — Command execution history

| Column | Type | Description |
|---|---|---|
| `id` | TEXT PRIMARY KEY | UUID |
| `command` | TEXT | Full command string |
| `args` | TEXT | JSON array of arguments |
| `status` | TEXT | running, completed, failed, killed |
| `exit_code` | INTEGER | Process exit code |
| `started_at` | TEXT | ISO timestamp |
| `completed_at` | TEXT | ISO timestamp |
| `output` | TEXT | Full captured output |

**`activity`** — Activity feed

| Column | Type | Description |
|---|---|---|
| `id` | INTEGER PRIMARY KEY | Auto-increment |
| `type` | TEXT | Action type (build, test, migrate, etc.) |
| `message` | TEXT | Human-readable description |
| `timestamp` | TEXT | ISO timestamp |
| `metadata` | TEXT | JSON extra data |

**`health_snapshots`** — Health score history

| Column | Type | Description |
|---|---|---|
| `id` | INTEGER PRIMARY KEY | Auto-increment |
| `score` | INTEGER | 0–100 health score |
| `details` | TEXT | JSON breakdown by category |
| `timestamp` | TEXT | ISO timestamp |

**`preferences`** — User preferences

| Column | Type | Description |
|---|---|---|
| `key` | TEXT PRIMARY KEY | Preference key |
| `value` | TEXT | JSON value |

---

## Security Model

The Studio engine implements **defense-in-depth** security:

| Layer | Implementation | Description |
|---|---|---|
| **Authentication** | Session token | Generated per startup, required for all HTTP + WebSocket requests |
| **Command Whitelist** | `ALLOWED_COMMANDS` set | Only `scripe`, `dotnet`, `pnpm`, `npm`, `npx`, `node`, `docker`, `git` can be executed |
| **Input Sanitization** | 7 sanitization functions | Shell injection, path traversal, SSRF, and metacharacter protection |
| **Rate Limiting** | 200 req/min | Automatic per-IP rate limiting with sliding window |
| **CORS Whitelist** | localhost only | Only `localhost:4200` and `localhost:4201` origins |
| **URL Validation** | Protocol + pattern | Browser-open URLs validated against protocol and injection attacks |
| **Confirmation Dialogs** | 3-tier system | Critical (type-to-confirm), Warning, Info — no native `confirm()` calls |
| **Process Isolation** | child_process.spawn | Commands run in separate processes with resource limits |

### Authentication Flow

```
1. Engine starts on `127.0.0.1` → generates random token → writes to `.studio/token`
2. UI loads → reads token via `/api/token` endpoint (filesystem read)
3. UI caches token → attaches to all API requests as Bearer header
4. Engine validates token on every request (middleware)
5. Invalid token → 401 Unauthorized → UI prompts restart

The CLI's optional docs-index sync reads the same local token file and sends it to the engine. `/api/health` is the only HTTP route that does not require the token. The engine binds to IPv4 loopback so other machines cannot reach it by default.
```

---

## UI Component Library

### Core Components

| Component | File | Description |
|---|---|---|
| `CommandPalette` | `command-palette.tsx` | Ctrl+K searchable command launcher (75 entries) |
| `ConfirmationDialog` | `confirmation-dialog.tsx` | 3-tier modal (Info/Warning/Critical) |
| `Sidebar` | `sidebar.tsx` | Collapsible navigation with active route highlight |
| `TerminalOutput` | `terminal-output.tsx` | ANSI-aware terminal renderer with scroll control |
| `HealthChart` | `health-chart.tsx` | Recharts sparkline for health score history |
| `ModuleCard` | `module-card.tsx` | Module info card with status indicators |
| `StatusBadge` | `status-badge.tsx` | Color-coded status pill (running/stopped/error) |
| `PageHeader` | `page-header.tsx` | Consistent page title + breadcrumb |

### ConfirmationDialog API

```tsx
<ConfirmationDialog
  open={isOpen}
  onClose={() => setIsOpen(false)}
  onConfirm={() => handleAction()}
  title="Delete Module"
  description="This will permanently delete the module and all its files."
  severity="critical"              // "info" | "warning" | "critical"
  confirmText="Products"           // For critical: user must type this to confirm
  confirmLabel="Delete Module"     // Button text
/>
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` / `⌘+K` | Open Command Palette |
| `Escape` | Close palette / dialog |
| `↑` / `↓` | Navigate palette results |
| `Enter` | Execute selected palette command |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SCRIPE_ROOT` | Auto-detected | Path to the SCRIPE monorepo root |
| `STUDIO_UI_PORT` | `4200` | Next.js UI port |
| `STUDIO_ENGINE_PORT` | `4201` | Engine API/WebSocket port |
| `NEXT_PUBLIC_ENGINE_URL` | `http://127.0.0.1:4201` | Engine URL for UI client |

---

## Technology Stack

| Component | Technology | Version |
|---|---|---|
| Engine Runtime | Node.js | ≥ 20.0.0 |
| Engine Framework | Express | 4.x |
| WebSocket | Socket.io | 4.x |
| Database | better-sqlite3 | 11.x |
| UI Framework | Next.js | 15.x |
| UI Styling | Tailwind CSS | 4.x |
| Animations | Framer Motion | latest |
| Icons | Lucide React | latest |
| Charts | Recharts | 2.x |
| Notifications | Sonner | latest |
| Type Safety | TypeScript | 5.x |

---

## Development Guide

### Prerequisites

| Tool | Version |
|---|---|
| Node.js | ≥ 20.0.0 |
| pnpm | ≥ 9.0.0 |
| TypeScript | ≥ 5.7.0 |

### Building from Source

```bash
# Build engine (TypeScript → JavaScript)
cd tools/scripe-studio/engine
npm run build              # Runs tsc

# Build UI (Next.js production)
cd tools/scripe-studio/ui
pnpm run build             # Runs next build

# Or build both via CLI
scripe studio build
```

### Adding a New Engine Route

1. Open `engine/src/routes/index.ts`
2. Add route handler following the pattern:
```typescript
router.post("/api/your-route", requireAuth, (req: Request, res: Response) => {
  const param = sanitizeArg(String(req.body.param ?? ""));
  const id = executeCommand(`scripe your-command ${param}`, io);
  res.json({ id });
});
```
3. Add client method in `ui/src/lib/engine-client.ts`:
```typescript
yourAction: (param: string) =>
  request<{ id: string }>("/your-route", {
    method: "POST",
    body: JSON.stringify({ param }),
  }),
```
4. Optionally add to Command Palette in `command-palette.tsx`
5. Build both: `scripe studio build`

### Adding a New UI Page

1. Create `ui/src/app/(modules)/your-page/page.tsx`
2. Add navigation entry in `ui/src/components/sidebar.tsx`
3. Import components from the shared library
4. Use `engineApi` methods for backend communication
5. Add palette entry in `command-palette.tsx`

### Type Checking

```bash
# Engine type check
cd tools/scripe-studio/engine
npx tsc --noEmit

# UI type check
cd tools/scripe-studio/ui
npx tsc --noEmit
```

---

## Troubleshooting

### Engine won't start

**Symptom:** `Error: Could not locate the bindings file` for better-sqlite3

**Fix:**
```bash
cd tools/scripe-studio/engine
npm rebuild better-sqlite3
```

### Port already in use

**Symptom:** `EADDRINUSE: address already in use :::4201`

**Fix:** Use custom ports or kill the existing process:
```bash
scripe studio --port 4300 --engine-port 4301
# Or:
npx kill-port 4201
```

### Token authentication failures

**Symptom:** `Engine authentication failed — restart the engine`

**Fix:** The token is generated per engine startup. Restart the engine to get a new token:
```bash
# Stop the current studio
Ctrl+C

# Restart
scripe studio --dev
```

### UI not connecting to engine

**Symptom:** Dashboard shows "Engine Offline" or empty data

**Fix:**
1. Check engine is running on port 4201 (`curl http://127.0.0.1:4201/api/health`)
2. Verify `NEXT_PUBLIC_ENGINE_URL` in `.env` points to correct engine port
3. Check browser console for CORS errors

### WebSocket disconnections

**Symptom:** Terminal output stops mid-command

**Fix:** Socket.io auto-reconnects. If persistent, check for:
- Proxy/firewall blocking WebSocket upgrades
- Engine crash (check engine terminal for error output)
- Memory exhaustion from large output (use `Ctrl+C` to kill large commands)

### SQLite database corruption

**Symptom:** Engine errors referencing database queries

**Fix:** Delete and recreate the database:
```bash
rm tools/scripe-studio/engine/.studio/studio.db
scripe studio --dev  # Auto-recreates schema
```
